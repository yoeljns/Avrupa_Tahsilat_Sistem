import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GunlukIsler } from '../kart'
import { isaret, kaydedilmemisVar, yaziDuruyor, yazilaniIzle } from '../mesgul'
import { SEKME_UYARISI, SES_ARALIGI_MS, SES_TEKRARI, sekmeBasligi, sonrakiSoru, uyariTakibi } from '../pencere'
import { uyariYaniti, type UyariYaniti } from '../uyari'

// İrsaliye uyarısı: sunucunun yanıtı (uyari.ts), pencerenin soru düzeni ve sekme başlığı (pencere.ts),
// sayfadaki işi bozmama kuralları (mesgul.ts). Tarayıcıdaki davranış ayrıca yerel uçtan uca denenir.

const veri = (yama: Partial<GunlukIsler> = {}): GunlukIsler => ({
  ayar: {
    dilimler: [
      { saat: '12:00', baslangic: '2026-01-01T00:00:00Z' },
      { saat: '18:30', baslangic: '2026-01-01T00:00:00Z' },
    ],
    gunler: [1, 2, 3, 4, 5, 6, 7],
    gun_baslangic: {},
    bekleme_dk: 15,
    ses: false,
    uyari_rolleri: ['tahsilat_yoneticisi'],
    hatirlatma_eposta: false,
    alici_sayisi: 0,
  },
  yedekler: [],
  irsaliyeler: [],
  son_irsaliye: { at: '2026-12-20T09:00:00Z', kim: 'a@x' },
  yanitlar: [],
  ...yama,
})
const an = (saat: string) => new Date(`2026-12-26T${saat}:00+03:00`)
const yanit = (eposta: string, saat: string, ben = false) => ({ eposta, secim: 'yapiliyor' as const, at: an(saat).toISOString(), ben })

describe('uyariYaniti (sunucu)', () => {
  it('uyarı alan rol değilse hiçbir ayrıntı dönmez', () => {
    expect(uyariYaniti(veri(), 'yonetici', an('12:05'))).toEqual({ durum: 'ilgisiz' })
    expect(uyariYaniti({ ...veri(), ayar: { ...veri().ayar, uyari_rolleri: [] } }, 'tahsilat_yoneticisi', an('12:05'))).toEqual({ durum: 'ilgisiz' })
  })

  it('bekleyen dilim: pencerede yazacaklar ayardan ve kayıttan gelir', () => {
    expect(uyariYaniti(veri(), 'tahsilat_yoneticisi', an('12:05'))).toEqual({
      durum: 'acik',
      dilimZamani: '2026-12-26T09:00:00.000Z',
      dilim: 'bugün 12:00',
      sonYukleme: { at: '2026-12-20T09:00:00Z', kim: 'a@x' },
      beklemeDk: 15,
      ses: false,
      digerleri: [],
    })
    expect(uyariYaniti(veri({ irsaliyeler: [{ at: an('12:01').toISOString(), kim: null }] }), 'tahsilat_yoneticisi', an('12:05'))).toEqual({ durum: 'yok' })
  })

  it('kendi yanıtı 15 dakika susturur, başkasının yanıtı yalnız adını yazdırır', () => {
    const v = veri({ yanitlar: [yanit('ben@x', '12:02', true), yanit('sabah@x', '10:00'), yanit('o@x', '12:03'), yanit('bu@x', '12:04')] })
    expect(uyariYaniti(v, 'tahsilat_yoneticisi', an('12:05'))).toEqual({ durum: 'susuyor', kalanMs: 12 * 60_000 })
    const sonra = uyariYaniti(v, 'tahsilat_yoneticisi', an('12:17'))
    expect(sonra.durum === 'acik' && sonra.digerleri).toEqual([
      { eposta: 'bu@x', at: an('12:04').toISOString() },
      { eposta: 'o@x', at: an('12:03').toISOString() },
    ])
  })
})

describe('soru aralığı', () => {
  it.each<[string, UyariYaniti | null, number]>([
    ['yanıt alınamadı', null, 60_000],
    ['bekleyen yok', { durum: 'yok' }, 60_000],
    ['açık (başkası yükleyince kapansın)', { durum: 'acik' } as UyariYaniti, 15_000],
    ['susuyor, süre uzak', { durum: 'susuyor', kalanMs: 12 * 60_000 }, 60_000],
    ['susuyor, 20 sn kaldı', { durum: 'susuyor', kalanMs: 20_000 }, 21_000],
    ['susuyor, bitmek üzere', { durum: 'susuyor', kalanMs: 1 }, 1_001],
    ['ilgisiz', { durum: 'ilgisiz' }, 600_000],
    ['kapalı', { durum: 'kapali' }, 600_000],
  ])('%s', (_ad, durum, ms) => expect(sonrakiSoru(durum)).toBe(ms))
})

describe('uyariTakibi', () => {
  beforeEach(() => vi.useFakeTimers({ now: an('12:05') }))
  afterEach(() => vi.useRealTimers())
  const YOK: UyariYaniti = { durum: 'yok' }
  const susuyor: UyariYaniti = { durum: 'susuyor', kalanMs: 15 * 60_000 }

  it('dakikada bir sorar; ağ kesilirse ekrandaki durum kalır ve sormayı sürdürür', async () => {
    const sor = vi.fn(async (): Promise<UyariYaniti | null> => YOK)
    const bildir = vi.fn()
    const t = uyariTakibi(sor, bildir)
    await t.hemen()
    sor.mockRejectedValueOnce(new Error('ağ yok'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect([sor.mock.calls.length, bildir.mock.calls.length]).toEqual([2, 1])
    await vi.advanceTimersByTimeAsync(60_000)
    expect([sor.mock.calls.length, bildir.mock.calls.length]).toEqual([3, 2])
    t.dur()
    await vi.advanceTimersByTimeAsync(600_000)
    expect(sor).toHaveBeenCalledTimes(3)
  })

  it('kullanıcı yanıtlarken yolda olan eski soru pencereyi yeniden açamaz', async () => {
    let bitir!: (d: UyariYaniti) => void
    const bildir = vi.fn()
    const t = uyariTakibi(() => new Promise((r) => (bitir = r)), bildir)
    const soru = t.hemen()
    t.ayarla(susuyor)
    bitir({ durum: 'acik' } as UyariYaniti)
    await soru
    expect(bildir.mock.calls).toEqual([[susuyor]])
    t.dur()
  })

  it('yanıttan sonra tek döngü sürer: sıradaki soru yanıttan bir dakika sonradır', async () => {
    const sor = vi.fn(async () => YOK)
    const t = uyariTakibi(sor, () => {})
    await t.hemen()
    await vi.advanceTimersByTimeAsync(30_000)
    t.ayarla(susuyor)
    await vi.advanceTimersByTimeAsync(59_000)
    expect(sor).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sor).toHaveBeenCalledTimes(2)
    t.dur()
  })

  it.each([['bir saat ileri', '13:05'], ['bir saat geri', '11:05']])('bilgisayarın saati yanlışsa (%s) bekleme yine sunucunun söylediği kadardır', async (_ad, saat) => {
    vi.setSystemTime(an(saat))
    const sor = vi.fn(async (): Promise<UyariYaniti> => ({ durum: 'susuyor', kalanMs: 30_000 }))
    const t = uyariTakibi(sor, () => {})
    await t.hemen()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(sor).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(sor).toHaveBeenCalledTimes(2)
    t.dur()
  })

  it('sekmeye dönünce yalnız 5 saniyeden eski durum yeniden sorulur', async () => {
    const sor = vi.fn(async () => YOK)
    const t = uyariTakibi(sor, () => {})
    await t.hemen()
    await vi.advanceTimersByTimeAsync(4_000)
    await t.gerekirse()
    expect(sor).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_000)
    await t.gerekirse()
    expect(sor).toHaveBeenCalledTimes(2)
    t.dur()
  })

  it('durdurulduktan sonra gelen yanıt bildirilmez', async () => {
    let bitir!: (d: UyariYaniti) => void
    const bildir = vi.fn()
    const t = uyariTakibi(() => new Promise((r) => (bitir = r)), bildir)
    const soru = t.hemen()
    t.dur()
    bitir(YOK)
    await soru
    await vi.advanceTimersByTimeAsync(600_000)
    expect(bildir).not.toHaveBeenCalled()
  })
})

it('ses yarım dakikada bir, en çok 10 kez (5 dakika) çalar', () => {
  expect([SES_ARALIGI_MS, SES_TEKRARI]).toEqual([30_000, 10])
})

it('sekme başlığı: sayfanın kendi başlığı saklanır; gezinmeyle değişen başlık geri konur', () => {
  const a = sekmeBasligi('Pano', 'Pano', true)
  expect(a).toEqual({ yaz: SEKME_UYARISI, sakli: 'Pano' })
  expect(sekmeBasligi(SEKME_UYARISI, a.sakli, false)).toEqual({ yaz: 'Pano', sakli: 'Pano' })
  expect(sekmeBasligi('Borçlar', a.sakli, true)).toEqual({ yaz: SEKME_UYARISI, sakli: 'Borçlar' })
})

describe('sayfadaki iş', () => {
  it('işaret: birden çok yer koyabilir; dinleyen yalnız var ↔ yok değişince çağrılır', () => {
    const i = isaret()
    const dinleyen = vi.fn()
    const birak = i.dinle(dinleyen)
    const kaldir1 = i.koy()
    const kaldir2 = i.koy()
    expect([i.var(), dinleyen.mock.calls.length]).toEqual([true, 1])
    kaldir1()
    expect([i.var(), dinleyen.mock.calls.length]).toEqual([true, 1])
    kaldir2()
    expect([i.var(), dinleyen.mock.calls.length]).toEqual([false, 2])
    birak()
    i.koy()
    expect(dinleyen).toHaveBeenCalledTimes(2)
  })

  it('yazılmış metin: arama kutusu, işaret kutusu, boş alan ve ekrandan kalkmış alan sayılmaz', () => {
    const alan = (yama: object) => yaziDuruyor({ type: 'text', value: 'x', isConnected: true, ...yama })
    expect([alan({}), alan({ type: 'textarea' }), alan({ type: 'date', value: '2026-12-26' })]).toEqual([true, true, true])
    expect([alan({ type: 'search' }), alan({ type: 'checkbox', value: 'on' }), alan({ type: 'file' }), alan({ value: '  ' }), alan({ isConnected: false })]).toEqual([false, false, false, false, false])
  })

  it('yazılan alanlar izlenir: biri doluysa kaydedilmemiş bilgi vardır; boşalınca, kapanınca ya da izleme bitince yoktur', () => {
    class Girdi {
      isConnected = true
      value = ''
      /** İçinde durduğu formun kökündeki işaret */
      kendiBildiren = false
      constructor(readonly type = 'text') {}
      closest = (secici: string) => (this.kendiBildiren && secici === '[data-kendi-bildirir]' ? {} : null)
    }
    class Metin extends Girdi {}
    vi.stubGlobal('HTMLInputElement', Girdi)
    vi.stubGlobal('HTMLTextAreaElement', Metin)
    try {
      const dinleyen = new Map<string, (e: { target: object }) => void>()
      const belge = {
        addEventListener: (ad: string, is: (e: { target: object }) => void, yakala: boolean) => dinleyen.set(`${ad} ${yakala}`, is),
        removeEventListener: (ad: string, _is: unknown, yakala: boolean) => dinleyen.delete(`${ad} ${yakala}`),
      } as unknown as Document
      const birak = yazilaniIzle(belge)
      // Yakalama aşamasında dinler: olayı durduran bir bileşen izlemeyi engelleyemez
      const yaz = (alan: Girdi, deger: string) => {
        alan.value = deger
        dinleyen.get('input true')!({ target: alan })
      }
      expect(kaydedilmemisVar()).toBe(false)
      const [ad, not] = [new Girdi(), new Metin('textarea')]
      dinleyen.get('input true')!({ target: { type: 'text', value: 'düzenlenebilir bölüm', isConnected: true } })
      expect(kaydedilmemisVar()).toBe(false)
      yaz(ad, 'a')
      yaz(ad, '')
      expect(kaydedilmemisVar()).toBe(false)
      yaz(not, 'yarım kalan not')
      expect(kaydedilmemisVar()).toBe(true)
      not.isConnected = false
      expect(kaydedilmemisVar()).toBe(false)
      // Kaydedilmemişini kendi bildiren form: yazısı, kaydedildikten sonra da ekranda durur
      const kayitli = new Metin('textarea')
      kayitli.kendiBildiren = true
      yaz(kayitli, 'kaydedilmiş adres')
      expect(kaydedilmemisVar()).toBe(false)
      yaz(ad, 'b')
      expect(kaydedilmemisVar()).toBe(true)
      birak()
      expect([kaydedilmemisVar(), dinleyen.size]).toEqual([false, 0])
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
