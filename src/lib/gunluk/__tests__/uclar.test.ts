import { beforeEach, describe, expect, it, vi } from 'vitest'

// Paket J'nin uçları, sahte oturum ve sahte veritabanı ile: yetki, anahtar, önizleme kilidi, girdi
// denetimi, "göç uygulanmamış" ve hata yanıtları. İşin kendisi gerçek PostgreSQL'de sınanır
// (gunluk.int.test.ts, yedekCalistir.int.test.ts).

const sahte = vi.hoisted(() => ({
  apiSession: vi.fn(),
  oturumDurumu: vi.fn(),
  rpc: vi.fn(),
  ayar: vi.fn(),
  yedekSatiri: vi.fn(),
  ekle: vi.fn(),
  gunlukIsler: vi.fn(),
  yazma: 'acik' as 'acik' | 'kilitli',
  yedekAl: vi.fn(),
  hatirlat: vi.fn(),
  dosyaAkisi: vi.fn(),
  writeAudit: vi.fn(),
}))
vi.mock('@/lib/auth', () => ({
  apiSession: sahte.apiSession,
  oturumDurumu: sahte.oturumDurumu,
  isStaffRole: (rol: string) => rol === 'yonetici' || rol === 'tahsilat_yoneticisi',
}))
vi.mock('@/lib/db', () => ({ writeAudit: sahte.writeAudit }))
vi.mock('@/lib/ortamDogrula', () => ({ ortamDurumu: async () => ({ yazma: sahte.yazma }) }))
vi.mock('@/lib/queries', () => ({ gunlukIsler: sahte.gunlukIsler }))
vi.mock('@/lib/supabase/server', () => ({ createServerSupabase: async () => ({}) }))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminSupabase: () => ({
    rpc: sahte.rpc,
    from: (tablo: string) => ({
      select: () => ({ single: () => sahte.ayar(tablo), eq: (_k: string, id: string) => ({ maybeSingle: () => sahte.yedekSatiri(tablo, id) }) }),
      insert: (satir: object) => sahte.ekle(tablo, satir),
    }),
  }),
}))
vi.mock('@/lib/yedek/calistir', () => ({ yedekAl: sahte.yedekAl, elleYedek: (baslatan: string) => ({ gun: '2026-12-26', dilim: null, baslatan }) }))
vi.mock('@/lib/gunluk/hatirlat', () => ({ hatirlat: sahte.hatirlat }))
vi.mock('@/lib/yedek/depo', () => ({ dosyaAkisi: sahte.dosyaAkisi }))

import { GET as zamanlayici } from '@/app/api/cron/gunluk-isler/route'
import { GET as durum } from '@/app/api/uyari/durum/route'
import { POST as yanitla } from '@/app/api/uyari/yanit/route'
import { POST as ayarYaz } from '@/app/api/admin/gunluk-ayar/route'
import { POST as yedekGonder } from '@/app/api/admin/yedek/route'
import { GET as dosya } from '@/app/api/admin/yedek/dosya/route'

const YONETIM = ['yonetici', 'tahsilat_yoneticisi']
const istek = (govde?: unknown) => new Request('https://x.test/tahsilat/api/u', { method: 'POST', body: typeof govde === 'string' ? govde : JSON.stringify(govde) })
const oku = async (r: Response) => [r.status, await r.json()] as const
const GOC_YOK = { message: 'Could not find the function', code: 'PGRST202' }
const ISLER = {
  ayar: { dilimler: [{ saat: '12:00', baslangic: '2020-01-01T00:00:00Z' }], gunler: [1, 2, 3, 4, 5, 6, 7], gun_baslangic: {}, bekleme_dk: 15, ses: true, uyari_rolleri: ['tahsilat_yoneticisi'], hatirlatma_eposta: false, alici_sayisi: 0 },
  yedekler: [],
  irsaliyeler: [],
  son_irsaliye: null,
  yanitlar: [],
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.unstubAllEnvs()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  sahte.yazma = 'acik'
  sahte.apiSession.mockResolvedValue({ userId: '00000000-0000-0000-0000-00000000aa01', email: 'y@x.test', role: 'yonetici' })
  sahte.oturumDurumu.mockResolvedValue({ durum: 'yok' })
  sahte.ayar.mockResolvedValue({ data: ISLER.ayar, error: null })
  sahte.ekle.mockResolvedValue({ error: null })
})

describe('zamanlayıcı ucu (cron/gunluk-isler)', () => {
  const cagir = async (yetki?: string) => oku(await zamanlayici(new Request('https://x.test/tahsilat/api/cron/gunluk-isler', { headers: yetki ? { authorization: yetki } : {} })))
  const isYok = () => expect([sahte.yedekAl, sahte.hatirlat, sahte.ayar].map((f) => f.mock.calls.length)).toEqual([0, 0, 0])

  it('anahtar tanımlı değilse kapalıdır; yanlış ya da eksik anahtarla hiçbir iş yapılmaz', async () => {
    expect((await cagir('Bearer '))[0]).toBe(401)
    expect((await cagir('Bearer undefined'))[0]).toBe(401)
    vi.stubEnv('CRON_SECRET', 'dogru-anahtar')
    for (const y of [undefined, 'Bearer yanlis', 'dogru-anahtar', 'Bearer dogru-anahtar2']) expect((await cagir(y))[0], y).toBe(401)
    isYok()
  })

  describe('doğru anahtarla', () => {
    const dogru = () => cagir('Bearer dogru-anahtar')
    beforeEach(() => vi.stubEnv('CRON_SECRET', 'dogru-anahtar'))

    it('canlı veriye bağlı önizlemede çalışmaz', async () => {
      sahte.yazma = 'kilitli'
      expect((await dogru())[0]).toBe(403)
      isYok()
    })

    it('son geçen dilimin yedeği ve hatırlatması', async () => {
      sahte.yedekAl.mockResolvedValue({ durum: 'gonderildi' })
      sahte.hatirlat.mockResolvedValue('gerekmedi')
      const [d, g] = await dogru()
      expect([d, g.ok, g.yedek, g.hatirlatma]).toEqual([200, true, 'gonderildi', 'gerekmedi'])
      expect(sahte.yedekAl).toHaveBeenCalledWith(expect.anything(), { gun: expect.stringMatching(/^\d{4}-\d\d-\d\d$/), dilim: '12:00', baslatan: 'sistem' })
    })

    it('yapılmış iş yeniden yapılmaz; saati gelmiş dilim yoksa hiçbir şey çağrılmaz', async () => {
      sahte.yedekAl.mockResolvedValue(null)
      sahte.hatirlat.mockResolvedValue('gerekmedi')
      expect((await dogru())[1]).toMatchObject({ ok: true, yedek: 'yapılacak iş yok' })
      sahte.yedekAl.mockClear()
      sahte.ayar.mockResolvedValue({ data: { ...ISLER.ayar, dilimler: [{ saat: '12:00', baslangic: '2999-01-01T00:00:00Z' }] }, error: null })
      expect(await dogru()).toMatchObject([200, { ok: true, atlandi: 'Saati gelmiş dilim yok.' }])
      expect(sahte.yedekAl).not.toHaveBeenCalled()
    })

    it('hatalı yedek ya da hatırlatma 500 döner (zamanlayıcının günlüğünde görünsün); yedeğin nedeni yanıtta yazmaz', async () => {
      sahte.yedekAl.mockResolvedValue({ durum: 'hata', hata: 'neden' })
      sahte.hatirlat.mockResolvedValue('gerekmedi')
      const [d, g] = await dogru()
      expect([d, g.ok, JSON.stringify(g).includes('neden')]).toEqual([500, false, false])
      sahte.yedekAl.mockResolvedValue(null)
      sahte.hatirlat.mockResolvedValue('hata')
      expect((await dogru())[0]).toBe(500)
    })

    it('göç uygulanmamışsa 503, beklenmeyen hatada 500; iç ayrıntı yanıta girmez', async () => {
      sahte.ayar.mockResolvedValue({ data: null, error: { message: "Could not find the table 'public.gunluk_ayar'", code: 'PGRST205' } })
      expect((await dogru())[0]).toBe(503)
      sahte.ayar.mockResolvedValue({ data: null, error: { message: 'iç ayrıntı', code: 'XX000' } })
      const [d, g] = await dogru()
      expect([d, g]).toEqual([500, { error: 'Günlük işler tamamlanamadı.' }])
    })
  })
})

describe('uyarı durumu', () => {
  it('yalnız yönetim rolleri; yanıt o rolün uyarı alıp almadığına göredir', async () => {
    sahte.apiSession.mockResolvedValue(null)
    expect((await durum()).status).toBe(403)
    expect(sahte.apiSession).toHaveBeenCalledWith(YONETIM)
    expect(sahte.gunlukIsler).not.toHaveBeenCalled()
    sahte.gunlukIsler.mockResolvedValue(ISLER)
    sahte.apiSession.mockResolvedValue({ role: 'yonetici' })
    expect(await oku(await durum())).toEqual([200, { durum: 'ilgisiz' }])
    sahte.apiSession.mockResolvedValue({ role: 'tahsilat_yoneticisi' })
    expect((await oku(await durum()))[1]).toMatchObject({ durum: 'acik' })
  })

  // 403 pencereyi 10 dakika susturur: bir anlık okuma hatası bunu yapmamalı
  it.each<[string, object, number]>([
    ['oturum kapalı', { durum: 'yok' }, 403],
    ['rol yetmiyor', { durum: 'var', profil: { role: 'pazarlamaci', mustChangePassword: false } }, 403],
    ['şifresini değiştirmesi gerekiyor', { durum: 'var', profil: { role: 'yonetici', mustChangePassword: true } }, 403],
    ['oturum okunamadı', { durum: 'hata' }, 503],
    ['ikinci soruda okundu', { durum: 'var', profil: { role: 'tahsilat_yoneticisi', mustChangePassword: false } }, 503],
  ])('oturum yokken: %s', async (_ad, oturum, beklenen) => {
    sahte.apiSession.mockResolvedValue(null)
    sahte.oturumDurumu.mockResolvedValue(oturum)
    expect((await durum()).status).toBe(beklenen)
    expect(sahte.gunlukIsler).not.toHaveBeenCalled()
  })

  it('önizlemede, göç uygulanmamışken ve rolü değişen kullanıcıda pencere kapalıdır', async () => {
    sahte.yazma = 'kilitli'
    expect(await oku(await durum())).toEqual([200, { durum: 'kapali' }])
    expect(sahte.gunlukIsler).not.toHaveBeenCalled()
    sahte.yazma = 'acik'
    sahte.gunlukIsler.mockRejectedValue(new Error('Could not find the function public.rpc_gunluk_isler (PGRST202)'))
    expect(await oku(await durum())).toEqual([200, { durum: 'kapali' }])
    sahte.gunlukIsler.mockResolvedValue(null)
    expect(await oku(await durum())).toEqual([200, { durum: 'kapali' }])
    sahte.gunlukIsler.mockRejectedValue(new Error('iç ayrıntı'))
    expect(await oku(await durum())).toEqual([500, { error: 'Uyarı durumu okunamadı.' }])
  })
})

describe('uyarıya yanıt', () => {
  it('yanıtı oturumdaki kişinin adına yazar; istekteki kişi bilgisi yok sayılır', async () => {
    const r = await yanitla(istek({ dilimZamani: '2026-12-26T09:00:00.000Z', secim: 'yapiliyor', kullanici: 'baskasi', eposta: 'baskasi@x' }))
    expect(r.status).toBe(200)
    expect(sahte.apiSession).toHaveBeenCalledWith(YONETIM)
    expect(sahte.ekle).toHaveBeenCalledWith('uyari_yanitlari', {
      dilim_zamani: '2026-12-26T09:00:00.000Z',
      kullanici: '00000000-0000-0000-0000-00000000aa01',
      eposta: 'y@x.test',
      secim: 'yapiliyor',
    })
  })
  it('yetkisiz, bozuk istek ve yazılamayan yanıt', async () => {
    for (const g of ['{', {}, { dilimZamani: 'dün', secim: 'yapiliyor' }, { dilimZamani: '2026-12-26T09:00:00Z', secim: 'sil' }]) expect((await yanitla(istek(g))).status).toBe(400)
    sahte.apiSession.mockResolvedValue(null)
    expect((await yanitla(istek({ dilimZamani: '2026-12-26T09:00:00Z', secim: 'yapiliyor' }))).status).toBe(403)
    expect(sahte.ekle).not.toHaveBeenCalled()
    sahte.apiSession.mockResolvedValue({ userId: 'u', email: 'e' })
    sahte.ekle.mockResolvedValue({ error: { message: 'iç ayrıntı' } })
    expect(await oku(await yanitla(istek({ dilimZamani: '2026-12-26T09:00:00Z', secim: 'yapiliyor' })))).toEqual([500, { error: 'Yanıtınız kaydedilemedi. Tekrar deneyin.' }])
  })
})

describe('ayarları kaydetme', () => {
  /** updated_at'in veritabanından geldiği biçim: mikrosaniye ve +00:00 */
  const AYAR = {
    saatler: ['12:00', '18:30'],
    gunler: [1, 2],
    bekleme_dk: 15,
    ses: true,
    uyari_rolleri: ['tahsilat_yoneticisi'],
    hatirlatma_eposta: false,
    alicilar: [' A@X.test '],
    beklenen: '2026-12-26T09:00:00.123456+00:00',
  }
  it('yalnız yönetici; ekranın gördüğü an olduğu gibi, adresler küçük harfle iletilir', async () => {
    sahte.rpc.mockResolvedValue({ data: { ok: true, degisen: ['alicilar'] }, error: null })
    expect(await oku(await ayarYaz(istek(AYAR)))).toEqual([200, { ok: true, degisen: ['alicilar'] }])
    expect(sahte.apiSession).toHaveBeenCalledWith(['yonetici'])
    const { beklenen, ...ayar } = AYAR
    expect(sahte.rpc).toHaveBeenCalledWith('rpc_gunluk_ayar_yaz', {
      p_ayar: { ...ayar, alicilar: ['a@x.test'] },
      p_beklenen: beklenen,
      p_actor_id: '00000000-0000-0000-0000-00000000aa01',
      p_actor_email: 'y@x.test',
    })
  })
  it.each<[string, object]>([
    ['saat biçimi', { saatler: ['25:00'] }],
    ['saat yok', { saatler: [] }],
    ['beş saat', { saatler: ['01:00', '02:00', '03:00', '04:00', '05:00'] }],
    ['gün 0', { gunler: [0] }],
    ['gün 8', { gunler: [8] }],
    ['gün yok', { gunler: [] }],
    ['bekleme 0', { bekleme_dk: 0 }],
    ['bekleme 241', { bekleme_dk: 241 }],
    ['tanınmayan rol', { uyari_rolleri: ['pazarlamaci'] }],
    ['bozuk adres', { alicilar: ['ali'] }],
    ['21 alıcı', { alicilar: Array.from({ length: 21 }, (_, i) => `a${i}@x.test`) }],
    ['an yok', { beklenen: undefined }],
  ])('%s → 400, veritabanına gidilmez', async (_ad, yama) => {
    expect((await ayarYaz(istek({ ...AYAR, ...yama }))).status).toBe(400)
    expect(sahte.rpc).not.toHaveBeenCalled()
  })
  it.each<[string, object]>([
    ['tek saat, tek gün, 1 dakika, alıcısız', { saatler: ['00:00'], gunler: [7], bekleme_dk: 1, uyari_rolleri: [], alicilar: [] }],
    ['dört saat, 240 dakika, 20 alıcı', { saatler: ['01:00', '02:00', '03:00', '23:59'], bekleme_dk: 240, alicilar: Array.from({ length: 20 }, (_, i) => `a${i}@x.test`) }],
  ])('sınırdaki değerler kabul edilir: %s', async (_ad, yama) => {
    sahte.rpc.mockResolvedValue({ data: { ok: true, degisen: [] }, error: null })
    expect(await oku(await ayarYaz(istek({ ...AYAR, ...yama })))).toEqual([200, { ok: true, degisen: [] }])
  })
  it('yedek alamayacak hesap (kapalı ya da pazarlamacı) adıyla söylenir, hiçbir şey kaydedilmez', async () => {
    sahte.rpc.mockResolvedValue({ data: { ok: false, neden: 'alamayan_alici', adresler: ['a@x.test', 'b@x.test'] }, error: null })
    const [d, g] = await oku(await ayarYaz(istek(AYAR)))
    expect([d, g.kod]).toEqual([400, undefined])
    expect(g.error).toContain('a@x.test, b@x.test')
    expect(g.error).toContain('Hiçbir şey kaydedilmedi')
  })
  it('yetkisiz 403, arada değişen 409, göç yok 503, hata 500', async () => {
    sahte.rpc.mockResolvedValue({ data: { ok: false, neden: 'degisti' }, error: null })
    expect(await oku(await ayarYaz(istek(AYAR)))).toEqual([409, { error: expect.stringContaining('hiçbir şey kaydedilmedi'), kod: 'degisti' }])
    sahte.rpc.mockResolvedValue({ data: null, error: GOC_YOK })
    expect((await ayarYaz(istek(AYAR))).status).toBe(503)
    sahte.rpc.mockResolvedValue({ data: null, error: { message: 'iç ayrıntı' } })
    expect(await oku(await ayarYaz(istek(AYAR)))).toEqual([500, { error: 'Ayarlar kaydedilemedi. Tekrar deneyin.' }])
    sahte.rpc.mockClear()
    sahte.apiSession.mockResolvedValue(null)
    expect((await ayarYaz(istek(AYAR))).status).toBe(403)
    expect(sahte.rpc).not.toHaveBeenCalled()
  })
})

describe('"Şimdi yedek gönder"', () => {
  it('yalnız yönetici; sonuç ve denetim kaydı', async () => {
    sahte.yedekAl.mockResolvedValue({ id: 'y1', durum: 'gonderildi', aliciSayisi: 2, dosyalar: [{ yol: 'gizli/yol' }], hata: null })
    expect(await oku(await yedekGonder())).toEqual([200, { ok: true, durum: 'gonderildi', aliciSayisi: 2, hata: null }])
    expect(sahte.apiSession).toHaveBeenCalledWith(['yonetici'])
    expect(sahte.writeAudit).toHaveBeenCalledWith(expect.anything(), [expect.objectContaining({ actorEmail: 'y@x.test', entityId: 'y1', action: 'YEDEK_ELLE', newValue: { sonuc: 'gonderildi', alici_sayisi: 2 } })])
  })
  it('yetkisiz 403, süren yedek 409, göç yok 503, hata 500', async () => {
    sahte.yedekAl.mockResolvedValue(null)
    expect(await oku(await yedekGonder())).toEqual([409, { error: 'Şu anda bir yedek alınıyor. Bitmesini bekleyin.' }])
    sahte.yedekAl.mockRejectedValue(new Error('rpc_yedek_al: Could not find the function public.rpc_yedek_al in the schema cache (PGRST202)'))
    expect((await yedekGonder()).status).toBe(503)
    sahte.yedekAl.mockRejectedValue(new Error('iç ayrıntı'))
    expect(await oku(await yedekGonder())).toEqual([500, { error: 'Yedek alınamadı. Tekrar deneyin.' }])
    expect(sahte.writeAudit).not.toHaveBeenCalled()
    sahte.yedekAl.mockClear()
    sahte.apiSession.mockResolvedValue(null)
    expect((await yedekGonder()).status).toBe(403)
    expect(sahte.yedekAl).not.toHaveBeenCalled()
  })
})

describe('yedek dosyasını indirme', () => {
  const ID = '00000000-0000-0000-0000-0000000000f1'
  const indir = (sorgu: string) => dosya(new Request(`https://x.test/tahsilat/api/admin/yedek/dosya?${sorgu}`))
  const KAYIT = { dosyalar: [{ ad: 'tam-veri_x.xlsx', yol: 'g/tam-veri_x.xlsx', boyut: 3 }], dosyalar_silindi: null }

  it('yalnız yöneticiye, yalnız o yedeğin kayıtlı dosyası verilir', async () => {
    sahte.yedekSatiri.mockResolvedValue({ data: KAYIT, error: null })
    sahte.dosyaAkisi.mockResolvedValue(new Response('abc').body)
    const r = await indir(`id=${ID}&ad=tam-veri_x.xlsx`)
    expect([r.status, await r.text(), r.headers.get('content-disposition'), r.headers.get('cache-control')]).toEqual([200, 'abc', 'attachment; filename="tam-veri_x.xlsx"', 'no-store'])
    expect(sahte.apiSession).toHaveBeenCalledWith(['yonetici'])
    expect(sahte.dosyaAkisi).toHaveBeenCalledWith(expect.anything(), KAYIT.dosyalar[0])
  })
  it('kayıtta olmayan ad 404, silinmiş 410, okunamayan 502, bozuk istek 400, yetkisiz 403', async () => {
    sahte.yedekSatiri.mockResolvedValue({ data: KAYIT, error: null })
    expect((await indir(`id=${ID}&ad=../baska.xlsx`)).status).toBe(404)
    sahte.yedekSatiri.mockResolvedValue({ data: null, error: null })
    expect((await indir(`id=${ID}&ad=tam-veri_x.xlsx`)).status).toBe(404)
    sahte.yedekSatiri.mockResolvedValue({ data: { ...KAYIT, dosyalar_silindi: '2026-12-26' }, error: null })
    expect((await indir(`id=${ID}&ad=tam-veri_x.xlsx`)).status).toBe(410)
    expect(sahte.dosyaAkisi).not.toHaveBeenCalled()
    sahte.yedekSatiri.mockResolvedValue({ data: KAYIT, error: null })
    sahte.dosyaAkisi.mockResolvedValue(null)
    expect((await indir(`id=${ID}&ad=tam-veri_x.xlsx`)).status).toBe(502)
    sahte.yedekSatiri.mockClear()
    for (const s of ['', 'id=1&ad=a', `id=${ID}`]) expect((await indir(s)).status).toBe(400)
    sahte.apiSession.mockResolvedValue(null)
    expect((await indir(`id=${ID}&ad=tam-veri_x.xlsx`)).status).toBe(403)
    expect(sahte.yedekSatiri).not.toHaveBeenCalled()
  })
})
