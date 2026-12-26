import { describe, expect, it } from 'vitest'
import { alicilariAyir, adresGecerli, ayariForma, boyutYazisi, dosyaKisaAdi, duzenYazisi, eksikler, formDegisti, formuAyara, yabanciAdresler, yedekRozeti, type AyarFormu, type YedekAyari } from '../yonetim'

// "Yedek ve hatırlatmalar" ekranının kuralları: form ↔ kayıtlı ayar, alıcı adresleri, eksikler.

const AYAR: YedekAyari = {
  saatler: ['12:00', '18:30'],
  gunler: [1, 2, 3, 4, 5, 6, 7],
  bekleme_dk: 15,
  ses: true,
  uyari_rolleri: ['tahsilat_yoneticisi'],
  hatirlatma_eposta: false,
  alicilar: ['dis@baska.test', 'y@t.local'],
  updated_at: '2026-12-26T09:00:00.123456+00:00',
  updated_by: null,
}
const KISILER = [
  { ad: 'Yönetici', eposta: 'y@t.local', rol: 'yonetici' as const },
  { ad: 'Tahsilat', eposta: 't@t.local', rol: 'tahsilat_yoneticisi' as const },
]
const FORM = ayariForma(AYAR, KISILER)
const form = (yama: Partial<AyarFormu>) => formuAyara({ ...FORM, ...yama })

describe('ayar formu', () => {
  it('kayıtlı alıcılar hesap kutularına ve "Başka adresler"e dağılır; kaydedince aynı ayar çıkar', () => {
    expect([FORM.secilenHesaplar, FORM.digerAdresler]).toEqual([['y@t.local'], 'dis@baska.test'])
    const { ayar, hatalar } = formuAyara(FORM)
    expect(hatalar).toEqual({})
    expect({ ...ayar, updated_at: AYAR.updated_at, updated_by: AYAR.updated_by }).toEqual(AYAR)
    expect(formDegisti(FORM, FORM)).toBe(false)
  })

  it('hesabı kapatılan alıcı kaybolmaz: "Başka adresler"de görünür', () => {
    const f = ayariForma(AYAR, KISILER.slice(1))
    expect([f.secilenHesaplar, f.digerAdresler]).toEqual([[], 'dis@baska.test\ny@t.local'])
    expect(formuAyara(f).ayar.alicilar).toEqual(AYAR.alicilar)
  })

  it('yazım farkı değişiklik sayılmaz: sıra, yineleme, büyük harf, boşluk', () => {
    expect(formDegisti({ ...FORM, saatler: ['18:30', '12:00'], gunler: [7, 6, 5, 4, 3, 2, 1], digerAdresler: ' DIS@baska.test, dis@baska.test;\n' }, FORM)).toBe(false)
    expect(formDegisti({ ...FORM, ses: false }, FORM)).toBe(true)
    expect(formDegisti({ ...FORM, digerAdresler: '' }, FORM)).toBe(true)
  })

  it('aynı kişi iki yerden seçilse de bir kez yazılır', () => {
    expect(form({ digerAdresler: 'Y@T.local' }).ayar.alicilar).toEqual(['y@t.local'])
  })

  it.each<[string, Partial<AyarFormu>, string, RegExp]>([
    ['saat yok', { saatler: [] }, 'saatler', /En az bir saat/],
    ['boş saat', { saatler: ['12:00', ''] }, 'saatler', /Boş bırakılan/],
    ['aynı saat iki kez', { saatler: ['12:00', '12:00'] }, 'saatler', /iki kez/],
    ['gün yok', { gunler: [] }, 'gunler', /En az bir gün/],
    ['bekleme boş', { beklemeDk: '' }, 'bekleme', /1 ile 240/],
    ['bekleme sıfır', { beklemeDk: '0' }, 'bekleme', /1 ile 240/],
    ['bekleme sınırın üstünde', { beklemeDk: '241' }, 'bekleme', /1 ile 240/],
    ['bekleme kesirli', { beklemeDk: '1.5' }, 'bekleme', /1 ile 240/],
    ['bozuk adres', { digerAdresler: 'ali@x.test veli' }, 'alicilar', /okunamadı: veli$/],
    ['21 alıcı', { digerAdresler: Array.from({ length: 20 }, (_, i) => `a${i}@x.test`).join(' ') }, 'alicilar', /En çok 20 alıcı olabilir \(şu an 21\)/],
  ])('%s kaydedilmez', (_ad, yama, alan, ileti) => {
    const { hatalar } = form(yama)
    expect(Object.keys(hatalar)).toEqual([alan])
    expect(hatalar[alan as keyof typeof hatalar]).toMatch(ileti)
  })

  it('sınırdaki değerler geçer', () => {
    for (const beklemeDk of ['1', '240', ' 15 ']) expect(form({ beklemeDk }).hatalar).toEqual({})
    expect(form({ digerAdresler: Array.from({ length: 19 }, (_, i) => `a${i}@x.test`).join(' ') }).hatalar).toEqual({})
  })
})

describe('adresler', () => {
  it('ayraç: satır, virgül, noktalı virgül, boşluk', () => {
    expect(alicilariAyir(' a@x.test,b@x.test ;\n\tC@X.test  a@x.test')).toEqual(['a@x.test', 'b@x.test', 'c@x.test'])
    expect(alicilariAyir(' \n ')).toEqual([])
  })
  it('geçerli adres', () => {
    expect(['a@x.test', 'ad.soyad+yedek@alt.x.test'].every(adresGecerli)).toBe(true)
    expect(['', 'a', 'a@x', '@x.test', 'a@b@x.test', 'Ad <a@x.test>', 'a@x.test.', 'a'.repeat(200) + '@x.test'].filter(adresGecerli)).toEqual([])
  })
  it('şirket dışı: alan adı hiçbir hesapta geçmeyen; benzer ad aldatmaz', () => {
    expect(yabanciAdresler(['a@t.local', 'b@baska.test', 'c@alt.t.local', 'd@xt.local'], ['t.local'])).toEqual(['b@baska.test', 'c@alt.t.local', 'd@xt.local'])
  })
})

it('düzen yazısı 24 saatliktir ve günleri kısaltır', () => {
  const y = (gunler: number[], ...saatler: string[]) => duzenYazisi({ gunler, saatler })
  expect(y([1, 2, 3, 4, 5, 6, 7], '12:00', '18:30')).toBe('her gün 12:00 ve 18:30')
  expect(y([1, 2, 3, 4, 5], '09:00', '12:00', '18:30')).toBe('hafta içi 09:00, 12:00 ve 18:30')
  expect(y([6, 7], '12:00')).toBe('hafta sonu 12:00')
  expect(y([1, 3, 5], '12:00')).toBe('Pazartesi, Çarşamba ve Cuma 12:00')
  expect(y([7], '12:00')).toBe('Pazar 12:00')
})

describe('son yedekler ve eksikler', () => {
  it('rozet: 10 dakikadan uzun süren yedek yarıda kalmıştır', () => {
    const simdi = Date.parse('2026-12-26T09:20:00Z')
    const r = (durum: 'calisiyor' | 'gonderildi' | 'saklandi' | 'hata', basladi = '2026-12-26T09:15:00Z') => yedekRozeti({ durum, basladi }, simdi).ad
    expect([r('gonderildi'), r('saklandi'), r('hata'), r('calisiyor'), r('calisiyor', '2026-12-26T09:09:59Z')]).toEqual(['Gönderildi', 'Yalnız saklandı', 'Tamamlanamadı', 'Alınıyor', 'Yarıda kaldı'])
  })
  it('dosya adı ve boyut', () => {
    expect(['gelen-odemeler_2026-12-26_1830.xlsx', 'vadeli-bakiyeler_x', 'tam-veri_x', 'baska.xlsx'].map(dosyaKisaAdi)).toEqual(['Gelen ödemeler', 'Vadeli bakiyeler', 'Tam veri', 'baska.xlsx'])
    expect([10, 2048, 1024 * 1024 * 2.55].map(boyutYazisi)).toEqual(['1 KB', '2 KB', '2,6 MB'])
  })
  it('eksikler: yalnız gerçekten eksik olanı adıyla söyler; değer yazmaz', () => {
    const tam = { zamanlayici: true, epostaAnahtari: true, gonderen: 'Yedek <y@x.test>' }
    expect(eksikler(tam, 1)).toEqual([])
    expect(eksikler({ ...tam, zamanlayici: false }, 1).join()).toContain('CRON_SECRET')
    expect(eksikler({ ...tam, gonderen: null }, 1)).toEqual([expect.stringContaining('(YEDEK_GONDEREN tanımlı değil)')])
    expect(eksikler({ zamanlayici: false, epostaAnahtari: false, gonderen: null }, 0)).toHaveLength(3)
  })
})
