/**
 * POST /api/admin/tohum — ret koşulları. Uç yalnız şu dördü birlikte sağlanınca yazar:
 * yönetici oturumu + üretim yayını değil + veritabanının KENDİ etiketi "test" (taze okunmuş).
 * (Dördüncü engel ara katmandaki yazma kilididir: bkz. ortam.test.ts.)
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { yazmaKilitli } from '@/lib/ortam'

const sahte = vi.hoisted(() => ({
  apiSession: vi.fn(),
  veriEtiketiOku: vi.fn(),
  tohumYukle: vi.fn(),
  admin: { sahteIstemci: true },
}))

vi.mock('@/lib/auth', () => ({ apiSession: sahte.apiSession }))
vi.mock('@/lib/ortamDogrula', () => ({ veriEtiketiOku: sahte.veriEtiketiOku }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminSupabase: () => sahte.admin }))
vi.mock('@/lib/tohum/yukle', () => ({ tohumYukle: sahte.tohumYukle }))

import { POST } from '@/app/api/admin/tohum/route'

const YONETICI = { userId: '00000000-0000-0000-0000-000000000001', email: 'y@t.local', fullName: null, role: 'yonetici', mustChangePassword: false }
const SONUC = { firma: 36, irsaliye: { yeni: 326, guncellenen: 0, degismeyen: 0 } }

async function cagir() {
  const yanit = await POST()
  return { durum: yanit.status, govde: (await yanit.json()) as { ok?: boolean; error?: string; sonuc?: unknown }, onbellek: yanit.headers.get('cache-control') }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('VERCEL_ENV', '')
  vi.stubEnv('VERCEL', '')
  vi.stubEnv('VERI_ORTAMI', '')
  sahte.apiSession.mockResolvedValue(YONETICI)
  sahte.veriEtiketiOku.mockResolvedValue('test')
  sahte.tohumYukle.mockResolvedValue(SONUC)
})
afterEach(() => vi.unstubAllEnvs())

describe('uydurma veri ucu', () => {
  it('yalnız yöneticiye: oturum yoksa ya da rol tutmuyorsa 403, veritabanına hiç gidilmez', async () => {
    sahte.apiSession.mockResolvedValue(null)
    const y = await cagir()
    expect(y.durum).toBe(403)
    expect(y.onbellek).toBe('no-store')
    expect(sahte.apiSession).toHaveBeenCalledWith(['yonetici'])
    expect(sahte.veriEtiketiOku).not.toHaveBeenCalled()
    expect(sahte.tohumYukle).not.toHaveBeenCalled()
  })

  it('üretim yayınında uç yoktur (404) — veritabanı "test" etiketli olsa, yayın "test" beyan etse bile', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
    vi.stubEnv('VERI_ORTAMI', 'test')
    const y = await cagir()
    expect(y.durum).toBe(404)
    expect(sahte.veriEtiketiOku).not.toHaveBeenCalled()
    expect(sahte.tohumYukle).not.toHaveBeenCalled()
  })

  it('veritabanı test etiketi taşımıyorsa 409: beyan tek başına yetmez', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview')
    vi.stubEnv('VERI_ORTAMI', 'test')
    sahte.veriEtiketiOku.mockResolvedValue('canli')
    const y = await cagir()
    expect(y.durum).toBe(409)
    expect(y.govde.error).toContain('test veritabanı olarak işaretli değil')
    expect(sahte.tohumYukle).not.toHaveBeenCalled()
  })

  it('etiket okunamazsa 503: kapalıya düşer', async () => {
    sahte.veriEtiketiOku.mockRejectedValue(new Error('bağlantı yok'))
    const y = await cagir()
    expect(y.durum).toBe(503)
    expect(y.govde.error).not.toContain('bağlantı yok') // iç ayrıntı kullanıcıya gitmez
    expect(sahte.tohumYukle).not.toHaveBeenCalled()
  })

  it('etiket her çağrıda veritabanından okunur (bellekteki eski değere güvenilmez)', async () => {
    await cagir()
    sahte.veriEtiketiOku.mockResolvedValue('canli')
    const ikinci = await cagir()
    expect(sahte.veriEtiketiOku).toHaveBeenCalledTimes(2)
    expect(sahte.veriEtiketiOku).toHaveBeenCalledWith(sahte.admin)
    expect(ikinci.durum).toBe(409)
    expect(sahte.tohumYukle).toHaveBeenCalledTimes(1)
  })

  it('koşullar sağlanınca yükler: işlemi yapan kişi ve bugünün tarihi yükleyiciye gider', async () => {
    const y = await cagir()
    expect(y.durum).toBe(200)
    expect(y.govde).toEqual({ ok: true, sonuc: SONUC })
    expect(sahte.tohumYukle).toHaveBeenCalledTimes(1)
    const [istemci, secenek] = sahte.tohumYukle.mock.calls[0] as [unknown, { bugun: string; actorId: string; actorEmail: string }]
    expect(istemci).toBe(sahte.admin)
    expect(secenek.actorId).toBe(YONETICI.userId)
    expect(secenek.actorEmail).toBe(YONETICI.email)
    expect(secenek.bugun).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('yükleme hata verirse 500 döner', async () => {
    sahte.tohumYukle.mockRejectedValue(new Error('irsaliye onayı başarısız'))
    const y = await cagir()
    expect(y.durum).toBe(500)
    expect(y.govde.ok).toBeUndefined()
  })

  it('canlı veriye bağlı önizlemede istek uca hiç ulaşmaz (ara katman kilidi)', () => {
    expect(yazmaKilitli({ method: 'POST', yol: '/api/admin/tohum', yayin: 'onizleme', beyan: 'canli' })).toBe(true)
    expect(yazmaKilitli({ method: 'POST', yol: '/api/admin/tohum', yayin: 'onizleme', beyan: 'test' })).toBe(false)
  })
})
