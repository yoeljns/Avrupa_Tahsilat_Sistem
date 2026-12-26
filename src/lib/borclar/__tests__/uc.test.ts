/**
 * GET /api/borclar/gecikme ve GET /api/borclar/kalemler — istek üzerine okunan iki uç.
 * Kurallar: oturum şart; girdi doğrulanmadan veritabanına gidilmez; veri KULLANICININ
 * oturumuyla (RLS) okunur, servis anahtarıyla değil; yanıt önbelleğe alınmaz; iç hata
 * ayrıntısı kullanıcıya gitmez, sunucu günlüğüne yazılır; "göç eksik" (503) yalnız fonksiyon
 * gerçekten yokken denir. (Veritabanı tarafı ve RLS: takvim.int.test.ts)
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sahte = vi.hoisted(() => ({
  apiSession: vi.fn(),
  rpc: vi.fn(),
  istemciSayisi: 0,
}))

vi.mock('@/lib/auth', () => ({ apiSession: sahte.apiSession }))
vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: async () => {
    sahte.istemciSayisi++
    return { rpc: sahte.rpc }
  },
}))

import { GET as gecikmeGET } from '@/app/api/borclar/gecikme/route'
import { GET as kalemlerGET } from '@/app/api/borclar/kalemler/route'

const PAZ = { userId: '00000000-0000-0000-0000-00000000aa03', email: 'paz@t.local', fullName: null, role: 'pazarlamaci', mustChangePassword: false }
const FIRMA = '00000000-0000-0000-0000-000000000001'
const UCLAR = [
  { ad: 'gecikme', GET: gecikmeGET, fn: 'rpc_gecikme_dokumu', gecerli: 'bugun=2026-06-15' },
  { ad: 'kalemler', GET: kalemlerGET, fn: 'rpc_taksit_kalemleri', gecerli: `bugun=2026-06-15&firma=${FIRMA}` },
] as const

async function cagir(GET: (req: Request) => Promise<Response>, sorgu: string) {
  const yanit = await GET(new Request(`https://x.test/tahsilat/api/borclar/u?${sorgu}`))
  return { durum: yanit.status, govde: (await yanit.json()) as Record<string, unknown>, onbellek: yanit.headers.get('cache-control') }
}

/** Sunucu günlüğüne (console.error) yazılanlar: her çağrı tek satır */
const gunluk = () => vi.mocked(console.error).mock.calls.map((c) => c.map(String).join(' '))

beforeEach(() => {
  vi.resetAllMocks()
  sahte.istemciSayisi = 0
  sahte.apiSession.mockResolvedValue(PAZ)
  sahte.rpc.mockResolvedValue({ data: { run_id: 'r1' }, error: null })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe.each(UCLAR)('borçlar ucu: $ad', ({ ad, GET, fn, gecerli }) => {
  it('oturum yoksa 401; veritabanına hiç gidilmez', async () => {
    sahte.apiSession.mockResolvedValue(null)
    const y = await cagir(GET, gecerli)
    expect(y.durum).toBe(401)
    expect(sahte.istemciSayisi).toBe(0)
    expect(sahte.rpc).not.toHaveBeenCalled()
  })

  it('bütün rollere açıktır (rol süzgeci yok; firma kapsamını RLS belirler)', async () => {
    await cagir(GET, gecerli)
    expect(sahte.apiSession).toHaveBeenCalledTimes(1)
    expect(sahte.apiSession).toHaveBeenCalledWith()
  })

  it('geçersiz istek 400; veritabanına hiç gidilmez', async () => {
    for (const sorgu of [
      '',
      'bugun=15.06.2026',
      `${gecerli}&taraf=HEPSI`,
      `${gecerli}&kategori=konsinye`,
      `${gecerli}&vadeBas=2026-06-10&vadeSon=2026-06-01`,
      `${gecerli}&gecikmis=evet`,
      `${gecerli}&p_sinir=100000`,
      `bugun=2026-06-15&firma=${FIRMA}%27%20or%201%3D1--`,
      'bugun=2026-06-15&firma=1',
    ]) {
      const y = await cagir(GET, sorgu)
      expect(y.durum, sorgu).toBe(400)
      expect(y.govde).toEqual({ error: 'Geçersiz istek.' })
    }
    expect(sahte.istemciSayisi).toBe(0)
    expect(sahte.rpc).not.toHaveBeenCalled()
  })

  it('geçerli istek: tek RPC, kullanıcının oturumuyla; yanıt önbelleğe alınmaz', async () => {
    const y = await cagir(GET, gecerli)
    expect(y.durum).toBe(200)
    expect(y.govde).toEqual({ run_id: 'r1' })
    expect(y.onbellek).toBe('private, no-store')
    expect(sahte.istemciSayisi).toBe(1)
    expect(sahte.rpc).toHaveBeenCalledTimes(1)
    expect(sahte.rpc.mock.calls[0][0]).toBe(fn)
  })

  it('göç uygulanmamışsa 503 ve açık kod (önizleme, 0012 canlıya uygulanmadan önce); asıl hata günlüğe yazılır', async () => {
    sahte.rpc.mockResolvedValue({ data: null, error: { message: `Could not find the function public.${fn} in the schema cache`, code: 'PGRST202' } })
    const y = await cagir(GET, gecerli)
    expect(y.durum).toBe(503)
    expect(y.govde.kod).toBe('goc_gerekli')
    expect(JSON.stringify(y.govde)).not.toMatch(/schema cache|PGRST|rpc_/)
    expect(gunluk()).toHaveLength(1)
    expect(gunluk()[0]).toContain(`borclar/${ad}`)
    expect(gunluk()[0]).toContain(`${fn}: Could not find the function public.${fn} in the schema cache (PGRST202)`)
  })

  it('geçici PostgREST hatası (şema önbelleği yüklenemedi, PGRST002) göç eksik sayılmaz: 500 ve günlük', async () => {
    sahte.rpc.mockResolvedValue({
      data: null,
      error: { message: 'Could not query the database for the schema cache. Retrying.', code: 'PGRST002', details: null, hint: null },
    })
    const y = await cagir(GET, gecerli)
    expect(y.durum).toBe(500)
    expect(y.govde.kod).toBeUndefined()
    expect(JSON.stringify(y.govde)).not.toMatch(/schema cache|PGRST|rpc_|güncellemesi/)
    expect(gunluk()).toHaveLength(1)
    expect(gunluk()[0]).toContain(`borclar/${ad}`)
    expect(gunluk()[0]).toContain('(PGRST002)')
  })

  it('başka hata 500; iç ayrıntı kullanıcıya gitmez, günlüğe yazılır', async () => {
    sahte.rpc.mockResolvedValue({ data: null, error: { message: 'canceling statement due to statement timeout', code: '57014' } })
    const y = await cagir(GET, gecerli)
    expect(y.durum).toBe(500)
    expect(JSON.stringify(y.govde)).not.toContain('statement')
    expect(JSON.stringify(y.govde)).not.toContain('57014')
    expect(y.govde.kod).toBeUndefined()
    expect(gunluk()).toHaveLength(1)
    expect(gunluk()[0]).toContain('(57014)')
  })

  it('kaynak: servis anahtarlı istemciyi içe almaz', () => {
    const kaynak = readFileSync(path.join(process.cwd(), 'src/app/api/borclar', fn === 'rpc_gecikme_dokumu' ? 'gecikme' : 'kalemler', 'route.ts'), 'utf8')
    expect(kaynak).not.toMatch(/supabase\/admin|createAdminSupabase|SERVICE_ROLE/)
    expect(kaynak).toContain('createServerSupabase')
  })
})

describe('borçlar uçları: parametrelerin RPC\'ye aktarımı', () => {
  it('gecikme: süzgeçlerin hepsi adıyla gider; verilmeyen null', async () => {
    await cagir(gecikmeGET, `bugun=2026-06-15&taraf=VADELI&kategori=KONSINYE&kategori=KONSINYE_PESIN&firma=${FIRMA}&vadeBas=2026-05-01&vadeSon=2026-05-31`)
    expect(sahte.rpc).toHaveBeenLastCalledWith('rpc_gecikme_dokumu', {
      p_bugun: '2026-06-15',
      p_side: 'VADELI',
      p_kategoriler: ['KONSINYE', 'KONSINYE_PESIN'],
      p_firm_id: FIRMA,
      p_vade_bas: '2026-05-01',
      p_vade_son: '2026-05-31',
    })
    await cagir(gecikmeGET, 'bugun=2026-06-15')
    expect(sahte.rpc).toHaveBeenLastCalledWith('rpc_gecikme_dokumu', {
      p_bugun: '2026-06-15',
      p_side: null,
      p_kategoriler: null,
      p_firm_id: null,
      p_vade_bas: null,
      p_vade_son: null,
    })
  })

  it('kalemler: firma zorunlu; "yalnız gecikmiş" açıkça gider; satır sınırı istekten alınmaz', async () => {
    const y = await cagir(kalemlerGET, 'bugun=2026-06-15')
    expect(y.durum).toBe(400)
    expect(sahte.rpc).not.toHaveBeenCalled()

    await cagir(kalemlerGET, `bugun=2026-06-15&firma=${FIRMA}&taraf=PESIN&vadeBas=2026-06-01&vadeSon=2026-06-07&gecikmis=1`)
    expect(sahte.rpc).toHaveBeenLastCalledWith('rpc_taksit_kalemleri', {
      p_bugun: '2026-06-15',
      p_firm_id: FIRMA,
      p_vade_bas: '2026-06-01',
      p_vade_son: '2026-06-07',
      p_side: 'PESIN',
      p_kategoriler: null,
      p_yalniz_gecikmis: true,
    })
    await cagir(kalemlerGET, `bugun=2026-06-15&firma=${FIRMA}`)
    expect(sahte.rpc.mock.calls.at(-1)?.[1]).toMatchObject({ p_yalniz_gecikmis: false, p_side: null, p_vade_bas: null, p_vade_son: null })
    expect(Object.keys(sahte.rpc.mock.calls.at(-1)?.[1] as object)).not.toContain('p_sinir')
  })
})
