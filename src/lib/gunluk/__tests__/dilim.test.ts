import { describe, expect, it } from 'vitest'
import { SAAT_BICIMI, dilimAdi, dilimZamani, gunEkle, gununDilimleri, haftaninGunu, sonDilim, uyariDurumu, type GunlukAyar } from '../dilim'
import { gunlukKart, type GunlukIsler, type GunlukYedek } from '../kart'

const HER_GUN = [1, 2, 3, 4, 5, 6, 7]
const ESKIDEN = '2026-01-01T00:00:00Z'

const ayar = (saatler: (string | [string, string])[] = ['12:00', '18:30'], gunler = HER_GUN, bekleme_dk = 15): GunlukAyar => ({
  dilimler: saatler.map((s) => (typeof s === 'string' ? { saat: s, baslangic: ESKIDEN } : { saat: s[0], baslangic: s[1] })),
  gunler,
  gun_baslangic: {},
  bekleme_dk,
  ses: true,
  uyari_rolleri: ['tahsilat_yoneticisi'],
  hatirlatma_eposta: false,
  alici_sayisi: 0,
})
/** Türkiye saatiyle an */
const tr = (s: string) => new Date(`${s.replace(' ', 'T')}:00+03:00`)
const iso = (s: string) => tr(s).toISOString()
const kisa = (d: { gun: string; saat: string } | null) => d && `${d.gun} ${d.saat}`

describe('dilimler', () => {
  it('saat biçimi: 00:00 – 23:59, iki haneli', () => {
    for (const s of ['00:00', '09:05', '12:59', '19:30', '20:00', '23:59']) expect(SAAT_BICIMI.test(s), s).toBe(true)
    for (const s of ['24:00', '30:00', '12:60', '9:00', '12:5', ' 12:00', '12:00:00', '12.00', '']) expect(SAAT_BICIMI.test(s), s).toBe(false)
  })

  it('saat Türkiye saatidir (UTC+3)', () => {
    expect(new Date(dilimZamani('2026-12-26', '12:00')).toISOString()).toBe('2026-12-26T09:00:00.000Z')
    expect(new Date(dilimZamani('2026-07-01', '18:30')).toISOString()).toBe('2026-07-01T15:30:00.000Z')
    expect(new Date(dilimZamani('2026-12-26', '01:00')).toISOString()).toBe('2026-12-25T22:00:00.000Z')
  })

  it('haftanın günü 1 = Pazartesi … 7 = Pazar', () => {
    expect(['2026-12-21', '2026-12-26', '2026-12-27'].map(haftaninGunu)).toEqual([1, 6, 7])
    expect(gunEkle('2026-12-31', 1)).toBe('2027-01-01')
    expect(gunEkle('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('son geçen dilim: saatinde geçmiş sayılır, saatinden önce bir öncekidir', () => {
    expect(kisa(sonDilim(ayar(), tr('2026-12-26 12:00')))).toBe('2026-12-26 12:00')
    expect(kisa(sonDilim(ayar(), tr('2026-12-26 11:59')))).toBe('2026-12-25 18:30')
    expect(kisa(sonDilim(ayar(), tr('2026-12-26 23:59')))).toBe('2026-12-26 18:30')
    expect(kisa(sonDilim(ayar(), tr('2026-12-27 00:01')))).toBe('2026-12-26 18:30') // UTC'de hâlâ 26'sı
  })

  it('ayardaki sıra önemsizdir', () => {
    expect(kisa(sonDilim(ayar(['18:30', '09:15']), tr('2026-12-26 13:00')))).toBe('2026-12-26 09:15')
    expect(gununDilimleri(ayar(['18:30', '09:15']), '2026-12-26').map((d) => d.saat)).toEqual(['09:15', '18:30'])
  })

  it('seçili olmayan gün atlanır; haftada tek gün seçiliyse son dilim 7 gün geridedir', () => {
    const haftaIci = ayar(['12:00'], [1, 2, 3, 4, 5])
    expect(kisa(sonDilim(haftaIci, tr('2026-12-27 15:00')))).toBe('2026-12-25 12:00')
    expect(gununDilimleri(haftaIci, '2026-12-26')).toEqual([])
    expect(kisa(sonDilim(ayar(['12:00'], [6]), tr('2026-12-26 11:00')))).toBe('2026-12-19 12:00')
  })

  it('saat ayara eklendiği andan önce geçtiyse o gün sayılmaz', () => {
    const a = ayar([['09:00', iso('2026-12-26 17:00')], ['12:00', ESKIDEN]])
    expect(kisa(sonDilim(a, tr('2026-12-26 17:05')))).toBe('2026-12-26 12:00')
    expect(gununDilimleri(a, '2026-12-26').map((d) => d.saat)).toEqual(['12:00'])
    expect(gununDilimleri(a, '2026-12-27').map((d) => d.saat)).toEqual(['09:00', '12:00'])
    expect(sonDilim(ayar([['12:00', iso('2026-12-26 13:00')]]), tr('2026-12-26 14:00'))).toBeNull() // kurulum günü
  })

  // 26.12.2026 Cumartesi (6), 27.12.2026 Pazar (7)
  it('sonradan açılan gün, açıldığı andan önceki dilimini istemez', () => {
    const a = { ...ayar(), gun_baslangic: { '6': iso('2026-12-26 15:00') } }
    expect(gununDilimleri(a, '2026-12-26').map((d) => d.saat)).toEqual(['18:30'])
    expect(kisa(sonDilim(a, tr('2026-12-26 15:05')))).toBe('2026-12-25 18:30') // cuma akşamının bekleyen işi durur
    expect(kisa(sonDilim(a, tr('2026-12-26 18:30')))).toBe('2026-12-26 18:30')
    expect(gununDilimleri(a, '2027-01-02').map((d) => d.saat)).toEqual(['12:00', '18:30'])
  })

  it('gün pazar günü açıldıysa dünün dilimi değil, açık olan son günün dilimi geçerlidir', () => {
    const a = { ...ayar(), gun_baslangic: { '6': iso('2026-12-27 10:00') } }
    expect(gununDilimleri(a, '2026-12-26')).toEqual([])
    expect(kisa(sonDilim(a, tr('2026-12-27 10:05')))).toBe('2026-12-25 18:30')
    expect(kisa(sonDilim(a, tr('2026-12-27 12:00')))).toBe('2026-12-27 12:00') // öteki günler etkilenmez
  })

  it('saatin ve günün başlangıcından geç olanı geçerlidir', () => {
    const a = { ...ayar([['09:00', iso('2026-12-26 08:00')], ['12:00', iso('2026-12-26 13:00')]]), gun_baslangic: { '6': iso('2026-12-26 10:00') } }
    expect(gununDilimleri(a, '2026-12-26')).toEqual([])
  })

  it('adı: bugün / dün / tarih', () => {
    expect(dilimAdi({ gun: '2026-12-26', saat: '12:00' }, '2026-12-26')).toBe('bugün 12:00')
    expect(dilimAdi({ gun: '2026-12-31', saat: '18:30' }, '2027-01-01')).toBe('dün 18:30')
    expect(dilimAdi({ gun: '2026-12-24', saat: '18:30' }, '2026-12-26')).toBe('24.12.2026 18:30')
  })
})

describe('irsaliye uyarısı', () => {
  const sor = (simdi: string, irsaliyeler: string[] = [], sonYanit: string | null = null, a = ayar()) => {
    const u = uyariDurumu({ ayar: a, simdi: tr(simdi), irsaliyeler: irsaliyeler.map((at) => ({ at: iso(at) })), sonYanit: sonYanit && iso(sonYanit) })
    if (u.durum === 'yok') return 'yok'
    return `${u.durum} ${kisa(u.dilim)}` + (u.durum === 'susuyor' ? ` → ${new Date(u.yenidenAt).toISOString()}` : '')
  }

  it('dilim saatinden sonra onaylanan içe aktarım kapatır; öncesi kapatmaz', () => {
    expect(sor('2026-12-26 12:01')).toBe('acik 2026-12-26 12:00')
    expect(sor('2026-12-26 12:01', ['2026-12-26 11:59'])).toBe('acik 2026-12-26 12:00')
    expect(sor('2026-12-26 12:01', ['2026-12-26 12:00'])).toBe('yok')
    expect(sor('2026-12-26 18:31', ['2026-12-26 12:20'])).toBe('acik 2026-12-26 18:30')
  })

  it('kaçırılan dilimler tek uyarıdır; tek yükleme hepsini kapatır', () => {
    expect(sor('2026-12-28 09:00', ['2026-12-24 12:10'])).toBe('acik 2026-12-27 18:30')
    expect(sor('2026-12-28 09:05', ['2026-12-24 12:10', '2026-12-28 09:04'])).toBe('yok')
  })

  it('yanıt bekleme süresi kadar susturur, sonra uyarı yeniden gelir', () => {
    expect(sor('2026-12-26 12:19', [], '2026-12-26 12:05')).toBe('susuyor 2026-12-26 12:00 → 2026-12-26T09:20:00.000Z')
    expect(sor('2026-12-26 12:20', [], '2026-12-26 12:05')).toBe('acik 2026-12-26 12:00')
    expect(sor('2026-12-26 12:06', [], '2026-12-26 12:05', ayar(undefined, undefined, 1))).toBe('acik 2026-12-26 12:00')
  })

  it('önceki dilime verilen yanıt yeni dilimi susturmaz', () => {
    expect(sor('2026-12-26 18:31', [], '2026-12-26 18:25')).toBe('acik 2026-12-26 18:30')
  })

  it('dilim yokken (kurulum günü, geçmemiş saat) uyarı yoktur', () => {
    expect(sor('2026-12-26 14:00', [], null, ayar([['12:00', iso('2026-12-26 13:00')]]))).toBe('yok')
  })
})

describe('Pano "Günlük işler" kartı', () => {
  const yedek = (gun: string, dilim: string, ek: Partial<GunlukYedek> = {}): GunlukYedek => ({
    gun, dilim, durum: 'gonderildi', deneme: 1, basladi: iso(`${gun} ${dilim}`), bitti: iso(`${gun} ${dilim}`), alici_sayisi: 2, hata: null, hatirlatma_hatasi: null, ...ek,
  })
  const veri = (ek: Partial<GunlukIsler> = {}): GunlukIsler => ({ ayar: ayar(), yedekler: [], irsaliyeler: [], son_irsaliye: null, yanitlar: [], ...ek })
  const kart = (simdi: string, ek: Partial<GunlukIsler> = {}) => gunlukKart(veri(ek), tr(simdi))
  const ozet = (simdi: string, ek: Partial<GunlukIsler> = {}) => kart(simdi, ek).satirlar.map((s) => `${s.ad}: ${s.yedek.hal} / ${s.irsaliye.hal}`)

  it('bugünün iki dilimi ayrı ayrı', () => {
    const ek = {
      yedekler: [yedek('2026-12-25', '18:30'), yedek('2026-12-26', '12:00')],
      irsaliyeler: [{ at: iso('2026-12-25 18:40'), kim: 'a@t.local' }, { at: iso('2026-12-26 12:20'), kim: 'b@t.local' }],
    }
    expect(ozet('2026-12-26 09:00', ek)).toEqual(['bugün 12:00: saati_gelmedi / saati_gelmedi', 'bugün 18:30: saati_gelmedi / saati_gelmedi'])
    expect(ozet('2026-12-26 13:00', ek)).toEqual(['bugün 12:00: gonderildi / yuklendi', 'bugün 18:30: saati_gelmedi / saati_gelmedi'])
    const s = kart('2026-12-26 13:00', ek).satirlar[0]
    expect([s.yedek.aliciSayisi, s.irsaliye.kim, s.irsaliye.an]).toEqual([2, 'b@t.local', iso('2026-12-26 12:20')])
    expect(kart('2026-12-26 13:00', ek).yedekSorunu).toBeNull()
  })

  it('geç yapılan tek yükleme iki dilimi de kapatır', () => {
    const ek = { yedekler: [yedek('2026-12-26', '12:00'), yedek('2026-12-26', '18:30')], irsaliyeler: [{ at: iso('2026-12-26 19:00'), kim: 'b@t.local' }] }
    expect(ozet('2026-12-26 19:10', ek)).toEqual(['bugün 12:00: gonderildi / yuklendi', 'bugün 18:30: gonderildi / yuklendi'])
  })

  it('dünden kalan dilim ancak bir şey bekliyorsa görünür', () => {
    const y = [yedek('2026-12-25', '18:30')]
    const i = [{ at: iso('2026-12-25 18:40'), kim: 'a@t.local' }]
    expect(ozet('2026-12-26 09:00', { yedekler: y, irsaliyeler: i })).toHaveLength(2)
    expect(ozet('2026-12-26 09:00', { yedekler: y })[0]).toBe('dün 18:30: gonderildi / bekleniyor')
    expect(ozet('2026-12-26 09:00', { yedekler: [yedek('2026-12-25', '18:30', { durum: 'hata', deneme: 4 })], irsaliyeler: i })[0]).toBe('dün 18:30: hata / yuklendi')
    expect(ozet('2026-12-26 12:01', { yedekler: y })).toHaveLength(2) // yeni dilim geçti: eskisi artık beklenmez
  })

  it('yedek: birazdan → alınmadı; alınıyor → yarıda kaldı', () => {
    expect(ozet('2026-12-26 12:19')[0]).toContain('birazdan')
    expect(ozet('2026-12-26 12:20')[0]).toContain('alinmadi')
    expect(kart('2026-12-26 12:20').yedekSorunu?.ad).toBe('bugün 12:00')
    const suruyor = { yedekler: [yedek('2026-12-26', '12:00', { durum: 'calisiyor', bitti: null })] }
    expect(ozet('2026-12-26 12:10', suruyor)[0]).toContain('aliniyor')
    expect(ozet('2026-12-26 12:11', suruyor)[0]).toContain('hata')
  })

  it('hata: deneme hakkı varken yeniden denenir; son dilim değilse denenmez, uyarı da verilmez', () => {
    const bozuk = (deneme: number) => ({ yedekler: [yedek('2026-12-26', '12:00', { durum: 'hata', deneme, hata: 'x' })] })
    expect(kart('2026-12-26 12:30', bozuk(3)).satirlar[0].yedek).toMatchObject({ hal: 'hata', yenidenDenenecek: true, hata: 'x' })
    expect(kart('2026-12-26 12:30', bozuk(4)).satirlar[0].yedek.yenidenDenenecek).toBe(false)
    expect(kart('2026-12-26 12:30', bozuk(4)).yedekSorunu?.yedek.hata).toBe('x')
    const aksam = { yedekler: [...bozuk(1).yedekler, yedek('2026-12-26', '18:30')] }
    expect(kart('2026-12-26 18:40', aksam).satirlar[0].yedek).toMatchObject({ hal: 'hata', yenidenDenenecek: false })
    expect(kart('2026-12-26 18:40', aksam).yedekSorunu).toBeNull()
  })

  it('uyarıya yanıt verenler yalnız irsaliye beklenirken, son dilimden sonrakiler', () => {
    const y = (eposta: string, at: string) => ({ eposta, secim: 'yapiliyor' as const, at: iso(at), ben: false })
    const yanitlar = [y('a@t.local', '2026-12-26 12:05'), y('b@t.local', '2026-12-26 12:07'), y('c@t.local', '2026-12-25 19:00')]
    expect(kart('2026-12-26 12:10', { yanitlar }).yanitlayanlar.map((x) => x.eposta)).toEqual(['b@t.local', 'a@t.local'])
    expect(kart('2026-12-26 12:10', { yanitlar, irsaliyeler: [{ at: iso('2026-12-26 12:08'), kim: null }] }).yanitlayanlar).toEqual([])
  })

  it('o gün dilim yoksa satır da yoktur', () => {
    const a = ayar(['12:00'], [1])
    expect(gunlukKart(veri({ ayar: a, yedekler: [yedek('2026-12-21', '12:00')], irsaliyeler: [{ at: iso('2026-12-21 13:00'), kim: null }] }), tr('2026-12-26 12:30')).satirlar).toEqual([])
  })
})
