import { describe, expect, it } from 'vitest'
import { EN_COK_DENEME, gunlukKart, type GunlukIsler, type GunlukYedek } from '../kart'
import { irsaliyeYazisi, sorunYazilari, yanitlayanlarYazisi, yedekYazisi } from '../yazilar'

// Pano "Günlük işler" kartı. Saatler Türkiye saatidir (UTC+3); 25.12.2026 Cuma, 26.12.2026 Cumartesi.

const ESKI = '2026-01-01T00:00:00Z'
const veri = (yama: Partial<GunlukIsler> = {}, gunler = [1, 2, 3, 4, 5, 6, 7]): GunlukIsler => ({
  ayar: {
    dilimler: [
      { saat: '12:00', baslangic: ESKI },
      { saat: '18:30', baslangic: ESKI },
    ],
    gunler,
    gun_baslangic: {},
    bekleme_dk: 15,
    ses: true,
    uyari_rolleri: ['tahsilat_yoneticisi'],
    hatirlatma_eposta: false,
    alici_sayisi: 2,
  },
  yedekler: [],
  irsaliyeler: [],
  son_irsaliye: null,
  yanitlar: [],
  ...yama,
})
const yedek = (yama: Partial<GunlukYedek> = {}): GunlukYedek => ({
  gun: '2026-12-26',
  dilim: '12:00',
  durum: 'gonderildi',
  deneme: 1,
  basladi: '2026-12-26T09:00:20Z',
  bitti: '2026-12-26T09:01:05Z',
  alici_sayisi: 2,
  hata: null,
  hatirlatma_hatasi: null,
  ...yama,
})
/** Türkiye saatiyle an */
const an = (saat: string, gun = '2026-12-26') => new Date(`${gun}T${saat}:00+03:00`)
/** Önceki günün son dilimi tamam: kart yalnız bugünü gösterir */
const DUN_TAMAM = { yedekler: [yedek({ gun: '2026-12-25', dilim: '18:30' })], irsaliyeler: [{ at: '2026-12-25T15:45:00Z', kim: 'a@x' }] }
const hal = (v: GunlukIsler, simdi: Date) => gunlukKart(v, simdi).satirlar.map((s) => [s.ad, s.yedek.hal, s.irsaliye.hal])

describe('Günlük işler kartı', () => {
  it('sabah: bugünün iki dilimi de saatini bekler; dünden kalan iş yoksa yalnız bugün görünür', () => {
    expect(hal(veri(DUN_TAMAM), an('09:00'))).toEqual([
      ['bugün 12:00', 'saati_gelmedi', 'saati_gelmedi'],
      ['bugün 18:30', 'saati_gelmedi', 'saati_gelmedi'],
    ])
    expect(gunlukKart(veri(DUN_TAMAM), an('09:00')).yedekSorunu).toBeNull()
  })

  it('dünün son dilimi bir şey bekliyorsa en üstte görünür: yedek alınmamış ya da irsaliye yüklenmemiş', () => {
    expect(hal(veri(), an('09:00'))[0]).toEqual(['dün 18:30', 'alinmadi', 'bekleniyor'])
    expect(hal(veri({ yedekler: DUN_TAMAM.yedekler }), an('09:00'))[0]).toEqual(['dün 18:30', 'gonderildi', 'bekleniyor'])
    expect(hal(veri({ irsaliyeler: DUN_TAMAM.irsaliyeler }), an('09:00'))[0]).toEqual(['dün 18:30', 'alinmadi', 'yuklendi'])
    // Bugün bir dilim geçtiyse artık dünküne bakılmaz: yükleme bekleyen bütün dilimleri kapatır
    expect(hal(veri(), an('12:05')).map((x) => x[0])).toEqual(['bugün 12:00', 'bugün 18:30'])
  })

  it('alınan yedeğin anı bittiği, sürenin başladığı andır; saati gelmeyenin bilgisi boştur', () => {
    const y = (yama: Partial<GunlukYedek>) => gunlukKart(veri({ yedekler: [yedek(yama)] }), an('12:05')).satirlar[0].yedek
    expect(y({})).toEqual({ hal: 'gonderildi', an: '2026-12-26T09:01:05Z', aliciSayisi: 2, deneme: 1, yenidenDenenecek: false, hata: null })
    expect(y({ durum: 'calisiyor', bitti: null })).toMatchObject({ hal: 'aliniyor', an: '2026-12-26T09:00:20Z' })
    expect(gunlukKart(veri(), an('12:05')).satirlar[1].yedek).toEqual({ hal: 'saati_gelmedi', an: null, aliciSayisi: 0, deneme: 0, yenidenDenenecek: false, hata: null })
  })

  it('yedek: saati geçince 20 dakika "birazdan", sonra "alınmadı"', () => {
    const v = veri(DUN_TAMAM)
    expect(hal(v, an('12:00'))[0][1]).toBe('birazdan')
    expect(hal(v, an('12:19'))[0][1]).toBe('birazdan')
    expect(gunlukKart(v, an('12:19')).yedekSorunu).toBeNull()
    expect(hal(v, an('12:20'))[0][1]).toBe('alinmadi')
    expect(gunlukKart(v, an('12:20')).yedekSorunu?.ad).toBe('bugün 12:00')
  })

  it('kaçırılan eski dilim "alınmadı" kalır ama sonraki dilimin yedeği alındıysa sorun sayılmaz', () => {
    const v = veri({ yedekler: [yedek({ dilim: '18:30' })] })
    expect(hal(v, an('19:00')).map((x) => x[1])).toEqual(['alinmadi', 'gonderildi'])
    expect(gunlukKart(v, an('19:00')).yedekSorunu).toBeNull()
  })

  it('hatalı yedek: deneme hakkı varken "yeniden denenecek"; hak bitince ya da dilim eskiyince denenmez', () => {
    const v = (deneme: number) => veri({ yedekler: [yedek({ durum: 'hata', deneme, hata: 'neden' })] })
    expect(gunlukKart(v(1), an('12:10')).satirlar[0].yedek).toMatchObject({ hal: 'hata', yenidenDenenecek: true, hata: 'neden' })
    expect(gunlukKart(v(EN_COK_DENEME), an('12:10')).satirlar[0].yedek.yenidenDenenecek).toBe(false)
    expect(gunlukKart(v(1), an('18:31')).satirlar[0].yedek.yenidenDenenecek).toBe(false)
    expect(gunlukKart(v(1), an('12:10')).yedekSorunu?.yedek.hata).toBe('neden')
  })

  it('10 dakikadan uzun "alınıyor" kalan yedek yarıda kalmıştır', () => {
    const v = veri({ yedekler: [yedek({ durum: 'calisiyor', bitti: null })] })
    expect(hal(v, an('12:09'))[0][1]).toBe('aliniyor')
    expect(hal(v, an('12:11'))[0][1]).toBe('hata')
  })

  it('irsaliye: dilimden sonraki ilk yükleme sayılır, önceki sayılmaz', () => {
    const v = veri({
      irsaliyeler: [
        { at: '2026-12-26T10:30:00Z', kim: 'ikinci@x' },
        { at: '2026-12-26T09:20:00Z', kim: 'ilk@x' },
        { at: '2026-12-26T08:59:00Z', kim: 'erken@x' },
      ],
    })
    expect(gunlukKart(v, an('14:00')).satirlar[0].irsaliye).toEqual({ hal: 'yuklendi', an: '2026-12-26T09:20:00Z', kim: 'ilk@x' })
    expect(hal(veri({ irsaliyeler: [{ at: '2026-12-26T08:59:00Z', kim: null }] }), an('14:00'))[0][2]).toBe('bekleniyor')
  })

  it('yanıt verenler yalnız irsaliye beklenirken ve son dilimden sonrası için', () => {
    const yanitlar = [
      { eposta: 'eski@x', secim: 'yapiliyor' as const, at: '2026-12-26T08:00:00Z', ben: false },
      { eposta: 'once@x', secim: 'yapiliyor' as const, at: '2026-12-26T09:05:00Z', ben: false },
      { eposta: 'sonra@x', secim: 'simdi_yukle' as const, at: '2026-12-26T09:10:00Z', ben: true },
    ]
    expect(gunlukKart(veri({ yanitlar }), an('12:30')).yanitlayanlar.map((y) => y.eposta)).toEqual(['sonra@x', 'once@x'])
    expect(gunlukKart(veri({ yanitlar, irsaliyeler: [{ at: '2026-12-26T09:15:00Z', kim: null }] }), an('12:30')).yanitlayanlar).toEqual([])
  })

  it('bugün seçili gün değilse ve bekleyen iş yoksa kart boştur', () => {
    // yalnız cuma seçili; cumartesi bakılıyor
    const v = veri(DUN_TAMAM, [5])
    expect(gunlukKart(v, an('13:00'))).toEqual({ satirlar: [], yedekSorunu: null, hatirlatmaSorunu: null, yanitlayanlar: [] })
  })

  it('göçten sonraki ilk gün: dilim, ayar yazılmadan önceyse istenmez', () => {
    const v = veri()
    v.ayar.dilimler = v.ayar.dilimler.map((d) => ({ ...d, baslangic: '2026-12-26T14:00:00Z' })) // 17:00
    expect(hal(v, an('17:30'))).toEqual([['bugün 18:30', 'saati_gelmedi', 'saati_gelmedi']])
  })
})

describe('kartın yazıları', () => {
  const y = (yama: object) => yedekYazisi({ hal: 'gonderildi', an: '2026-12-26T09:01:05Z', aliciSayisi: 3, deneme: 1, yenidenDenenecek: false, hata: null, ...yama })
  it('her halin yazısı ve tonu', () => {
    expect(y({})).toEqual({ ton: 'iyi', yazi: 'Yedek gönderildi: 12:01, 3 alıcı' })
    expect(y({ hal: 'saklandi' })).toEqual({ ton: 'iyi', yazi: 'Yedek alındı: 12:01, e-posta gönderilmedi' })
    expect(y({ hal: 'hata', yenidenDenenecek: true }).yazi).toBe('Yedek tamamlanamadı, yeniden denenecek')
    expect(y({ hal: 'hata' })).toEqual({ ton: 'kotu', yazi: 'Yedek tamamlanamadı' })
    expect(y({ hal: 'alinmadi' }).ton).toBe('kotu')
    expect(['saati_gelmedi', 'birazdan', 'aliniyor'].map((hal) => y({ hal }).ton)).toEqual(['notr', 'notr', 'notr'])
    expect(irsaliyeYazisi({ hal: 'yuklendi', an: '2026-12-26T09:20:00Z', kim: 'a@x' })).toEqual({ ton: 'iyi', yazi: 'İrsaliye yüklendi: 12:20, a@x' })
    expect(irsaliyeYazisi({ hal: 'yuklendi', an: '2026-12-26T09:20:00Z', kim: null }).yazi).toBe('İrsaliye yüklendi: 12:20')
    expect(irsaliyeYazisi({ hal: 'bekleniyor', an: null, kim: null }).ton).toBe('bekliyor')
    expect(yanitlayanlarYazisi([])).toBeNull()
    expect(yanitlayanlarYazisi([{ eposta: 'a@x', secim: 'yapiliyor', at: '2026-12-26T09:05:00Z', ben: false }])).toBe('Uyarıya yanıt verenler: a@x (12:05)')
  })

  it('kırmızı şerit: neden ve bundan sonra ne olacağı yazar', () => {
    const satir = (v: GunlukIsler, simdi: Date) => sorunYazilari(gunlukKart(v, simdi)).join(' | ')
    expect(satir(veri({ yedekler: [yedek()] }), an('13:00'))).toBe('')
    expect(satir(veri(), an('13:00'))).toBe('Yedek (bugün 12:00) alınmadı: zamanlayıcı çalışmadı.')
    expect(satir(veri({ yedekler: [yedek({ durum: 'hata', hata: 'Kota doldu.' })] }), an('12:10'))).toBe('Yedek (bugün 12:00) tamamlanamadı. Kota doldu. Birkaç dakika içinde yeniden denenecek.')
    expect(satir(veri({ yedekler: [yedek({ durum: 'hata', deneme: 4 })] }), an('12:30'))).toBe('Yedek (bugün 12:00) tamamlanamadı. 4 kez denendi, artık denenmeyecek.')
    // Hatırlatma: yalnız son geçen dilimin; yedeğin sorunuyla birlikte de yazılır
    const kotaDoldu = { hatirlatma_hatasi: 'Kota doldu.' }
    expect(satir(veri({ yedekler: [yedek(kotaDoldu)] }), an('12:10'))).toBe('İrsaliye hatırlatması (bugün 12:00) e-postayla gönderilemedi. Kota doldu.')
    expect(satir(veri({ yedekler: [yedek({ ...kotaDoldu, durum: 'hata', hata: 'Kota doldu.' })] }), an('12:10'))).toBe(
      'Yedek (bugün 12:00) tamamlanamadı. Kota doldu. Birkaç dakika içinde yeniden denenecek. | İrsaliye hatırlatması (bugün 12:00) e-postayla gönderilemedi. Kota doldu.',
    )
    expect(satir(veri({ yedekler: [yedek(kotaDoldu), yedek({ dilim: '18:30' })] }), an('18:40'))).toBe('')
  })
})
