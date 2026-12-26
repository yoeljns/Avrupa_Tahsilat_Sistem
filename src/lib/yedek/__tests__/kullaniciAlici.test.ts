import { beforeEach, describe, expect, it, vi } from 'vitest'

// Yedek bütün firmaların verisini taşır: hesabı kapatılan ya da pazarlamacı olan kişi alıcı listesinden
// çıkar ve yönetici bunu görür. Kural ve kayıt veritabanındadır (gunluk.int.test.ts); burada kullanıcı
// ucunun onu ne zaman çağırdığı ve sonucu nasıl bildirdiği sınanır.

const sahte = vi.hoisted(() => ({
  apiSession: vi.fn(),
  hedef: vi.fn(),
  profilYaz: vi.fn(),
  rpc: vi.fn(),
  kimlik: vi.fn(),
}))
vi.mock('@/lib/auth', () => ({ apiSession: sahte.apiSession, isSahip: () => false }))
vi.mock('@/lib/db', () => ({ writeAudit: vi.fn() }))
vi.mock('@/lib/guvenlik/denemeSiniri', () => ({ denemeleriSil: async () => true }))
vi.mock('@/lib/guvenlik/oturumKapat', () => ({ oturumlariKapat: async () => true }))
vi.mock('@/lib/guvenlik/sifirlamaIsareti', () => ({ isaretle: async () => 'isaret', isaretiGeriAl: vi.fn() }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminSupabase: () => ({
    rpc: sahte.rpc,
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: sahte.hedef }) }),
      upsert: async (satir: object) => sahte.profilYaz(satir) ?? { error: null },
      update: (satir: object) => ({ eq: async () => sahte.profilYaz(satir) ?? { error: null } }),
    }),
    auth: { admin: { createUser: sahte.kimlik, updateUserById: sahte.kimlik } },
  }),
}))

import { POST } from '@/app/api/admin/users/route'
import { yedekAlicilari } from '@/lib/yedek/alicilar'

const KIM = '00000000-0000-0000-0000-00000000aa01'
const HEDEF = '6f1c2b1e-0d3a-4c5b-8e7f-00000000aa02'
const yolla = async (govde: object) => {
  const r = await POST(new Request('https://x.test/tahsilat/api/admin/users', { method: 'POST', body: JSON.stringify(govde) }))
  return [r.status, await r.json()] as const
}
const guncelle = (yama: object) => yolla({ action: 'update', userId: HEDEF, ...yama })

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  sahte.apiSession.mockResolvedValue({ userId: KIM, email: 'y@x.test', role: 'yonetici' })
  sahte.hedef.mockResolvedValue({ data: { id: HEDEF, email: 'kisi@x.test', role: 'tahsilat_yoneticisi', is_active: true }, error: null })
  sahte.kimlik.mockResolvedValue({ data: { user: { id: HEDEF } }, error: null })
  sahte.rpc.mockResolvedValue({ data: true, error: null })
})

describe('kullanıcı ucu ve yedek alıcıları', () => {
  it.each([
    [{ role: 'pazarlamaci' }, 'Hesap Pazarlamacı yapıldı'],
    [{ isActive: false }, 'Hesap kapatıldı'],
    [{ isActive: false, role: 'pazarlamaci' }, 'Hesap kapatıldı'],
  ])('%j: listeden çıkarılır, yöneticiye söylenir', async (yama, sebep) => {
    const [durum, govde] = await guncelle(yama)
    expect([durum, govde.bilgi, govde.uyari]).toEqual([200, 'kisi@x.test yedek e-postasının alıcılarından da çıkarıldı.', undefined])
    expect(sahte.rpc.mock.calls).toEqual([['rpc_yedek_alicisi_cikar', { p_eposta: 'kisi@x.test', p_actor_id: KIM, p_actor_email: 'y@x.test', p_sebep: sebep }]])
    // Önce hesap değişir: tersi olsaydı bu arada yeniden eklenebilirdi
    expect(sahte.profilYaz.mock.invocationCallOrder[0]).toBeLessThan(sahte.rpc.mock.invocationCallOrder[0])
  })

  it('listede olmayan hesap ya da 0015 göçü uygulanmamış veritabanı: fazladan söz yok', async () => {
    sahte.rpc.mockResolvedValue({ data: false, error: null })
    expect(await guncelle({ isActive: false })).toEqual([200, { ok: true }])
    sahte.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } })
    expect(await guncelle({ isActive: false })).toEqual([200, { ok: true }])
  })

  it('çıkarılamazsa hesabın işlemi yine tamamdır, yönetici uyarılır', async () => {
    sahte.rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'iç ayrıntı' } })
    const [durum, govde] = await guncelle({ isActive: false })
    expect([durum, govde.ok]).toEqual([200, true])
    expect(govde.uyari).toMatch(/listeden çıkarılamadı/)
    expect(JSON.stringify(govde)).not.toContain('iç ayrıntı')
    expect(sahte.profilYaz).toHaveBeenCalledWith({ is_active: false })
  })

  it('yedek alabilecek hesaba dokunulmaz: yükseltme, açma, şifre sıfırlama', async () => {
    await guncelle({ role: 'yonetici' })
    await guncelle({ resetPassword: true })
    sahte.hedef.mockResolvedValue({ data: { id: HEDEF, email: 'kisi@x.test', role: 'pazarlamaci', is_active: false }, error: null })
    await guncelle({ isActive: true })
    expect(sahte.profilYaz).toHaveBeenCalledTimes(2)
    expect(sahte.rpc).not.toHaveBeenCalled()
  })

  it('hesap değiştirilemezse alıcı listesine de dokunulmaz', async () => {
    sahte.profilYaz.mockReturnValue({ error: { message: 'x' } })
    expect((await guncelle({ role: 'pazarlamaci' }))[0]).toBe(500)
    expect(sahte.rpc).not.toHaveBeenCalled()
  })

  it('yeni hesap: elle yazılmış alıcı adresi pazarlamacı olarak açılırsa listeden çıkar', async () => {
    sahte.hedef.mockResolvedValue({ data: null, error: null })
    const [, govde] = await yolla({ action: 'create', email: 'Yeni@X.test', role: 'pazarlamaci' })
    expect(govde).toMatchObject({ ok: true, bilgi: 'yeni@x.test yedek e-postasının alıcılarından da çıkarıldı.' })
    expect(sahte.rpc.mock.calls[0][1]).toMatchObject({ p_eposta: 'yeni@x.test', p_sebep: 'Pazarlamacı hesabı açıldı' })
    await yolla({ action: 'create', email: 'baska@x.test', role: 'tahsilat_yoneticisi' })
    expect(sahte.rpc).toHaveBeenCalledTimes(1)
  })
})

describe('yedek alıcıları', () => {
  const istemci = (ayar: object, engel: object) =>
    ({ from: () => ({ select: () => ({ single: async () => ayar }) }), rpc: async () => engel }) as unknown as Parameters<typeof yedekAlicilari>[0]
  const AYAR = { data: { alicilar: ['a@x.test', 'b@x.test'] }, error: null }

  it('alamayan adres elenir', async () => {
    expect(await yedekAlicilari(istemci(AYAR, { data: ['a@x.test'], error: null }))).toEqual(['b@x.test'])
  })

  it('liste ya da kural okunamazsa hata verir: "alıcı yok" sayılmaz, kimseye de gitmez', async () => {
    await expect(yedekAlicilari(istemci({ data: null, error: { message: 'bağlantı koptu' } }, { data: [], error: null }))).rejects.toThrow('Yedek alıcıları okunamadı: bağlantı koptu')
    await expect(yedekAlicilari(istemci(AYAR, { data: null, error: { message: 'zaman aşımı' } }))).rejects.toThrow('Yedek alıcıları denetlenemedi: zaman aşımı')
  })
})
