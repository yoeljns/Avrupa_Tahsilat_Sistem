import { beforeEach, describe, expect, it, vi } from 'vitest'

// POST /api/admin/sorumlu/toplu — sahte oturum ve sahte veritabanı ile: rol, girdi denetimi,
// veritabanına giden biçim, ret nedenlerinin ve "göç uygulanmamış" durumunun yanıtı.
// Yazma kuralı gerçek PostgreSQL'de sınanır (sorumluToplu.int.test.ts).

const sahte = vi.hoisted(() => ({ apiSession: vi.fn(), rpc: vi.fn() }))
vi.mock('@/lib/auth', () => ({ apiSession: sahte.apiSession }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminSupabase: () => ({ rpc: sahte.rpc }) }))

import { POST } from '@/app/api/admin/sorumlu/toplu/route'

const F1 = '00000000-0000-0000-0000-000000000001'
const F2 = '00000000-0000-0000-0000-000000000002'
const gonder = (govde: unknown) =>
  POST(new Request('https://x.test/tahsilat/api/admin/sorumlu/toplu', { method: 'POST', body: typeof govde === 'string' ? govde : JSON.stringify(govde) }))
const atama = (firmId: string, email = 'ali@x.test', eski: string | null = null) => ({ firmId, email, eski })

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  sahte.apiSession.mockResolvedValue({ userId: 'u1', email: 'y@x.test', role: 'yonetici' })
  sahte.rpc.mockResolvedValue({ data: { ok: true, degisen: 1, ayni: 0 }, error: null })
})

describe('toplu sorumlu atama ucu', () => {
  it('yalnız yönetici ve tahsilat yöneticisi; oturum yoksa veritabanına gidilmez', async () => {
    sahte.apiSession.mockResolvedValue(null)
    const r = await gonder({ atamalar: [atama(F1)] })
    expect(r.status).toBe(403)
    expect(sahte.apiSession).toHaveBeenCalledWith(['yonetici', 'tahsilat_yoneticisi'])
    expect(sahte.rpc).not.toHaveBeenCalled()
  })

  it('e-postaları düzeltir, "eski"yi (boşsa null) gönderir, kişiyi oturumdan alır', async () => {
    const r = await gonder({ atamalar: [atama(F1, '  Ali@X.test ', ' Veli@X.test'), atama(F2, 'ali@x.test', '')] })
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true, degisen: 1, ayni: 0 })
    expect(sahte.rpc).toHaveBeenCalledWith('rpc_sorumlu_toplu_ata', {
      p_atamalar: [
        { firm_id: F1, email: 'ali@x.test', eski: 'veli@x.test' },
        { firm_id: F2, email: 'ali@x.test', eski: null },
      ],
      p_actor_id: 'u1',
      p_actor_email: 'y@x.test',
    })
  })

  it.each([
    ['gövde JSON değil', '{'],
    ['liste yok', {}],
    ['boş liste', { atamalar: [] }],
    ['kimlik değil', { atamalar: [atama('x')] }],
    ['e-posta değil', { atamalar: [atama(F1, 'ali')] }],
    ['e-posta boş (toplu boşaltma yok)', { atamalar: [atama(F1, '')] }],
    ['aynı firma iki kez', { atamalar: [atama(F1), atama(F1.toUpperCase())] }],
    ['1000 satırdan çok', { atamalar: Array.from({ length: 1001 }, (_, i) => atama('00000000-0000-0000-0001-' + String(i).padStart(12, '0'))) }],
  ])('%s → 400, veritabanına gidilmez', async (_ad, govde) => {
    expect((await gonder(govde)).status).toBe(400)
    expect(sahte.rpc).not.toHaveBeenCalled()
  })

  it.each([
    ['veri_degisti', 'sorumlusu değişti'],
    ['firma_yok', 'artık yok'],
    ['hedef_gecersiz', 'etkin bir pazarlamacı hesabı değil'],
  ])('veritabanı "%s" derse 409 ve "hiçbir atama yapılmadı"', async (neden, metin) => {
    sahte.rpc.mockResolvedValue({ data: { ok: false, neden, firmalar: [F1] }, error: null })
    const r = await gonder({ atamalar: [atama(F1)] })
    const g = (await r.json()) as { error: string; kod: string }
    expect(r.status).toBe(409)
    expect(g.kod).toBe(neden)
    expect(g.error).toContain(metin)
    expect(g.error).toContain('hiçbir atama yapılmadı')
  })

  it('0014 uygulanmamışsa 503 ve güncellemenin adı; başka hatada 500, ayrıntı yalnız günlükte', async () => {
    sahte.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.rpc_sorumlu_toplu_ata in the schema cache' } })
    const goc = await gonder({ atamalar: [atama(F1)] })
    expect(goc.status).toBe(503)
    expect(await goc.json()).toEqual({ error: 'Toplu atama için veritabanı güncellemesi gerekli (0014).', kod: 'goc_gerekli' })

    sahte.rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'gizli ayrıntı' } })
    const hata = await gonder({ atamalar: [atama(F1)] })
    expect(hata.status).toBe(500)
    expect(((await hata.json()) as { error: string }).error).toBe('Sorumlular atanamadı; hiçbir firma değişmedi. Tekrar deneyin.')
  })
})
