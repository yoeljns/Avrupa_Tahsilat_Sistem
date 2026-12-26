// Pano "Acil takip" (src/lib/pano/acilTakip.ts): üyelik, sıra, rozet, eşik, kesim, ayar okuma ve
// bağlantılar. Beklenen listeler elle yazılmıştır; kural değişirse burada görünür.
// Bütün firmalar uydurmadır.
import { describe, expect, it } from 'vitest'
import {
  ACIL_BOS_YAZISI,
  ACIL_ETIKET,
  ACIL_GORUNUMLER,
  ACIL_ROZET,
  ACIL_SATIR_SINIRI,
  acilAciklama,
  acilAyarOku,
  acilBorclarBaglantisi,
  acilDurumu,
  acilModeli,
  acilVeriUyarisi,
  borclarOdemesizKosulu,
  enEskiVadeYazisi,
  odemesizGun,
  odemesizMi,
  olcutUyeleri,
  ortalamaGun,
  satirSayisiYazisi,
  siralamaTutari,
  sonOdemeYasi,
  VARSAYILAN_ACIL_AYAR,
  type AcilAyar,
  type AcilGirdi,
  type AcilOlcut,
} from '@/lib/pano/acilTakip'

const BUGUN = '2026-12-26'
const AYAR = VARSAYILAN_ACIL_AYAR

type Satir = AcilGirdi & { firm_id: string }

/** gecikmiş ve 7 günlük tutar avro; `gun` ortalama gecikme (yük = tutar × gün) */
function satir(kod: string, gecikmisEur: number, gun: number, gun7Eur: number, son_odeme: string | null): Satir {
  const gecikmis = Math.round(gecikmisEur * 100)
  return { firm_id: 'id-' + kod, kod, gecikmis, gecikme_yuku: gecikmis * gun, gun7: Math.round(gun7Eur * 100), son_odeme }
}

//                    kod     gecikmiş €  gün  7 gün €   son ödeme
const FIRMALAR: Satir[] = [
  satir('34 T12', 15_000, 60, 4_000, '2026-12-26'), // bugün ödedi
  satir('34 T01', 20_000, 40, 0, '2026-12-20'),
  satir('34 T02', 3, 250, 0, null), // küçük, çok eski kalıntı: hiçbir ölçüte girmez
  satir('34 T03', 50_000, 10, 2_000, '2026-11-26'), // tam 30 gün önce
  satir('34 T04', 8_000, 200, 0, '2026-11-27'), // 29 gün önce
  satir('34 T05', 12_000, 90, 15_000, null),
  satir('34 T06', 1_000, 300, 999.99, null), // gecikmişi tam sınırda, haftası bir kuruş altında
  satir('34 T07', 999.99, 400, 1_000, null), // tersi
  satir('34 T08', 0, 0, 30_000, '2026-10-01'), // gecikmişi yok
  satir('34 T09', 30_000, 15, 0, '2026-12-30'), // ileri tarihli ödeme
  satir('34 T10', 6_000, 150, 500, '2026-08-01'),
  satir('34 T11', 0, 0, 700, null),
]

const kodlar = (l: ReadonlyArray<{ kod: string }>): string[] => l.map((s) => s.kod.slice(3))
const uyeler = (olcut: AcilOlcut, satirlar: Satir[] = FIRMALAR, ayar: AcilAyar = AYAR): string[] => kodlar(olcutUyeleri(satirlar, olcut, BUGUN, ayar))
const kimlikten = (kimlikler: string[]): string[] => kimlikler.map((k) => k.replace('id-34 ', ''))

describe('dört ölçüt: üyeler ve sıra (on iki uydurma firma)', () => {
  it('En yüksek gecikmiş: gecikmiş tutara göre ilk 5', () => {
    expect(uyeler('yuksek')).toEqual(['T03', 'T09', 'T01', 'T12', 'T05'])
  })
  it('Gecikme yükü: tutar × gün; eşit yükte tutarı büyük olan önce', () => {
    // T04 1.600.000 · T05 1.080.000 · T12 ve T10 900.000 · T01 800.000 (€ × gün)
    expect(uyeler('yuk')).toEqual(['T04', 'T05', 'T12', 'T10', 'T01'])
  })
  it('Ödemesiz: son ödemesi yok ya da en az 30 gün önce — kesim yok', () => {
    expect(uyeler('odemesiz')).toEqual(['T03', 'T05', 'T10', 'T06'])
  })
  it('Bu hafta yüksek vade: 7 günde vadesi gelene göre; gecikmişi olmayan firma da girer', () => {
    expect(uyeler('hafta')).toEqual(['T08', 'T05', 'T12', 'T03', 'T07'])
  })
  it('gelen dizinin sırası sonucu değiştirmez; dizi yerinde sıralanmaz', () => {
    const ters = [...FIRMALAR].reverse()
    const once = kodlar(ters)
    for (const o of ['yuksek', 'yuk', 'odemesiz', 'hafta'] as const) expect(uyeler(o, ters)).toEqual(uyeler(o))
    expect(kodlar(ters)).toEqual(once)
  })
})

describe('ekran modeli', () => {
  const m = acilModeli(FIRMALAR, BUGUN, AYAR)

  it('Tümü: en az bir ölçüte giren firmalar, gecikmiş borca göre', () => {
    expect(kimlikten(m.gorunumler.tumu.kimlikler)).toEqual(['T03', 'T09', 'T01', 'T12', 'T05', 'T04', 'T10', 'T06', 'T07', 'T08'])
    expect(m.gorunumler.tumu.toplam).toBe(10)
  })
  it('her görünüm kendi ölçütünün listesidir; sayılar üye sayısıdır', () => {
    for (const o of ['yuksek', 'yuk', 'odemesiz', 'hafta'] as const) {
      expect(kimlikten(m.gorunumler[o].kimlikler)).toEqual(uyeler(o))
      expect(m.gorunumler[o].toplam).toBe(uyeler(o).length)
    }
  })
  it('rozetler: firmanın üyesi olduğu ölçütler, sabit sırayla', () => {
    expect(Object.fromEntries(Object.entries(m.rozetler).map(([k, v]) => [k.replace('id-34 ', ''), v]))).toEqual({
      T01: ['yuksek', 'yuk'],
      T03: ['yuksek', 'odemesiz', 'hafta'],
      T04: ['yuk'],
      T05: ['yuksek', 'yuk', 'odemesiz', 'hafta'],
      T06: ['odemesiz'],
      T07: ['hafta'],
      T08: ['hafta'],
      T09: ['yuksek'],
      T10: ['yuk', 'odemesiz'],
      T12: ['yuksek', 'yuk', 'hafta'],
    })
  })
  it('hiçbir ölçüte girmeyen firma (3 € × 250 gün; haftası 700 €) modelde yoktur', () => {
    expect(Object.keys(m.satirlar).sort()).toEqual(['T01', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08', 'T09', 'T10', 'T12'].map((k) => 'id-34 ' + k))
  })
  it('yalnız "Bu hafta" üyesi: gecikmişi 0, tek rozeti "hafta"', () => {
    expect(m.satirlar['id-34 T08'].gecikmis).toBe(0)
    expect(m.rozetler['id-34 T08']).toEqual(['hafta'])
  })
  it('satır yoksa bütün görünümler boştur', () => {
    const bos = acilModeli([], BUGUN, AYAR)
    for (const g of ACIL_GORUNUMLER) expect(bos.gorunumler[g]).toEqual({ toplam: 0, kimlikler: [] })
    expect(bos.satirlar).toEqual({})
    expect(bos.rozetler).toEqual({})
  })
  it('alt kümede (pazarlamacının firmaları) aynı işlev o kümenin kendi ilk N firmasını verir', () => {
    const benim = FIRMALAR.filter((s) => ['34 T04', '34 T06', '34 T10', '34 T12'].includes(s.kod))
    expect(uyeler('yuksek', benim)).toEqual(['T12', 'T04', 'T10', 'T06'])
    expect(uyeler('yuk', benim)).toEqual(['T04', 'T12', 'T10', 'T06'])
    expect(uyeler('odemesiz', benim)).toEqual(['T10', 'T06'])
    expect(uyeler('hafta', benim)).toEqual(['T12'])
  })
})

describe('satır sınırı', () => {
  // 30 ödemesiz firma: "Ödemesiz" kesimsizdir, ekranda 12 satır çizilir
  const cok = Array.from({ length: 30 }, (_, i) => satir(`34 K${String(i + 1).padStart(2, '0')}`, 5_000 + i, 45, 0, null))
  const m = acilModeli(cok, BUGUN, AYAR)

  it('görünüm en çok 12 satır çizer; sayı bütün üyeleri sayar', () => {
    expect(ACIL_SATIR_SINIRI).toBe(12)
    expect(m.gorunumler.odemesiz.toplam).toBe(30)
    expect(m.gorunumler.odemesiz.kimlikler).toHaveLength(12)
    expect(m.gorunumler.tumu.toplam).toBe(30)
    expect(m.gorunumler.tumu.kimlikler).toHaveLength(12)
    expect(kimlikten(m.gorunumler.odemesiz.kimlikler).slice(0, 2)).toEqual(['K30', 'K29'])
  })
  it('tarayıcıya yalnız çizilen satırlar gider; her çizilen satırın rozeti vardır', () => {
    const cizilen = new Set(ACIL_GORUNUMLER.flatMap((g) => m.gorunumler[g].kimlikler))
    expect(new Set(Object.keys(m.satirlar))).toEqual(cizilen)
    expect(new Set(Object.keys(m.rozetler))).toEqual(cizilen)
    for (const k of cizilen) expect(m.rozetler[k].length).toBeGreaterThan(0)
  })
  it('"12 / 30 firma gösteriliyor" yalnız sınır aşıldığında yazılır', () => {
    expect(satirSayisiYazisi(m.gorunumler.odemesiz)).toBe('12 / 30 firma gösteriliyor')
    expect(satirSayisiYazisi(m.gorunumler.yuksek)).toBeNull()
    expect(satirSayisiYazisi({ toplam: 12, kimlikler: Array.from({ length: 12 }, String) })).toBeNull()
  })
})

describe('kesim ve beraberlik', () => {
  it('beraberlikte tam N firma: aynı tutar ve aynı yükte firma kodu belirler', () => {
    const esit = ['F', 'B', 'E', 'A', 'D', 'C', 'G'].map((h) => satir('34 ' + h, 2_000, 20, 3_000, null))
    expect(olcutUyeleri(esit, 'yuksek', BUGUN, AYAR).map((s) => s.kod)).toEqual(['34 A', '34 B', '34 C', '34 D', '34 E'])
    expect(olcutUyeleri(esit, 'yuk', BUGUN, AYAR).map((s) => s.kod)).toEqual(['34 A', '34 B', '34 C', '34 D', '34 E'])
    expect(olcutUyeleri(esit, 'hafta', BUGUN, AYAR).map((s) => s.kod)).toEqual(['34 A', '34 B', '34 C', '34 D', '34 E'])
    expect(olcutUyeleri(esit, 'odemesiz', BUGUN, AYAR)).toHaveLength(7)
  })
  it('kod karşılaştırması harf koduyladır (Türkçe sıralama değil): "34 Z" < "34 Ç"', () => {
    const l = [satir('34 Ç', 2_000, 20, 0, null), satir('34 Z', 2_000, 20, 0, null)]
    expect(olcutUyeleri(l, 'yuksek', BUGUN, AYAR).map((s) => s.kod)).toEqual(['34 Z', '34 Ç'])
  })
  it('aynı tutarda yükü büyük olan önce (En yüksek gecikmiş)', () => {
    const l = [satir('34 A', 2_000, 20, 0, null), satir('34 B', 2_000, 50, 0, null)]
    expect(olcutUyeleri(l, 'yuksek', BUGUN, AYAR).map((s) => s.kod)).toEqual(['34 B', '34 A'])
  })
  it('Tümü: aynı tutarda yükü büyük olan önce, o da eşitse firma kodu', () => {
    const l = [satir('34 C', 2_000, 20, 0, null), satir('34 A', 2_000, 20, 0, null), satir('34 B', 2_000, 50, 0, null)]
    expect(kimlikten(acilModeli(l, BUGUN, AYAR).gorunumler.tumu.kimlikler)).toEqual(['B', 'A', 'C'])
  })
  it('Ödemesiz: aynı tutarda hiç ödemesi olmayan önce, sonra ödemesi en eski olan', () => {
    const l = [
      satir('34 A', 2_000, 20, 0, '2026-10-01'),
      satir('34 B', 2_000, 20, 0, '2026-03-01'),
      satir('34 C', 2_000, 20, 0, null),
    ]
    expect(olcutUyeleri(l, 'odemesiz', BUGUN, AYAR).map((s) => s.kod)).toEqual(['34 C', '34 B', '34 A'])
  })
  it('Bu hafta: aynı tutarda gecikmişi büyük olan önce', () => {
    const l = [satir('34 A', 0, 0, 2_000, null), satir('34 B', 500, 10, 2_000, null)]
    expect(olcutUyeleri(l, 'hafta', BUGUN, AYAR).map((s) => s.kod)).toEqual(['34 B', '34 A'])
  })
  it('N ayardan: 2 ise iki firma', () => {
    const iki = { ...AYAR, n: 2 }
    expect(uyeler('yuksek', FIRMALAR, iki)).toEqual(['T03', 'T09'])
    expect(uyeler('yuk', FIRMALAR, iki)).toEqual(['T04', 'T05'])
    expect(uyeler('hafta', FIRMALAR, iki)).toEqual(['T08', 'T05'])
    expect(uyeler('odemesiz', FIRMALAR, iki)).toHaveLength(4)
  })
})

describe('alt sınır: 1.000 € altı hiçbir ölçütte acil sayılmaz', () => {
  const tam = [satir('34 A', 1_000, 60, 1_000, null)]
  const altinda = [satir('34 A', 999.99, 60, 999.99, null)]

  it.each(['yuksek', 'yuk', 'odemesiz', 'hafta'] as const)('%s: tam 1.000,00 € girer, 999,99 € girmez', (o) => {
    expect(uyeler(o, tam)).toHaveLength(1)
    expect(uyeler(o, altinda)).toHaveLength(0)
  })
  it('gecikmiş ölçütleri haftanın tutarına, hafta ölçütü gecikmişe bakmaz', () => {
    const yalnizHafta = [satir('34 A', 999.99, 60, 5_000, null)]
    expect((['yuksek', 'yuk', 'odemesiz', 'hafta'] as const).map((o) => uyeler(o, yalnizHafta).length)).toEqual([0, 0, 0, 1])
    const yalnizGecikmis = [satir('34 A', 5_000, 60, 999.99, null)]
    expect((['yuksek', 'yuk', 'odemesiz', 'hafta'] as const).map((o) => uyeler(o, yalnizGecikmis).length)).toEqual([1, 1, 1, 0])
  })
  it('sınır 0 = "sınır yok": bir kuruş girer, borcu olmayan yine girmez', () => {
    const sinirsiz = { ...AYAR, altSinirKurus: 0 }
    expect((['yuksek', 'yuk', 'odemesiz', 'hafta'] as const).map((o) => uyeler(o, [satir('34 A', 0.01, 5, 0.01, null)], sinirsiz).length)).toEqual([1, 1, 1, 1])
    expect((['yuksek', 'yuk', 'odemesiz', 'hafta'] as const).map((o) => uyeler(o, [satir('34 A', 0, 0, 0, null)], sinirsiz).length)).toEqual([0, 0, 0, 0])
  })
})

describe('gecikme yükü: tutar × gün', () => {
  it('20.000 € × 40 gün, 3 € × 250 günün önündedir; küçük eski kalıntı büyük yeni borcu geçemez', () => {
    const sinirsiz = { ...AYAR, altSinirKurus: 0 }
    const l = [satir('34 KUCUK', 3, 250, 0, null), satir('34 BUYUK', 20_000, 40, 0, null)]
    expect(olcutUyeleri(l, 'yuk', BUGUN, sinirsiz).map((s) => s.kod)).toEqual(['34 BUYUK', '34 KUCUK'])
    expect(l.map((s) => s.gecikme_yuku / 100)).toEqual([750, 800_000])
  })
  it('ortalama gecikme = yük ÷ gecikmiş tutar, en yakın güne', () => {
    expect(ortalamaGun({ gecikmis: 200, gecikme_yuku: 300 })).toBe(2) // 1,5
    expect(ortalamaGun({ gecikmis: 10_000, gecikme_yuku: 400_300 })).toBe(40) // 40,03
    expect(ortalamaGun({ gecikmis: 10_000, gecikme_yuku: 10_000 })).toBe(1)
    expect(ortalamaGun({ gecikmis: 0, gecikme_yuku: 0 })).toBeNull()
  })
  it('sıralama tutarı bugün gecikmişin kendisidir', () => {
    expect(siralamaTutari({ gecikmis: 12_345 })).toBe(12_345)
  })
})

describe('Ödemesiz', () => {
  const f = (son_odeme: string | null, gecikmis = 500_000) => odemesizMi({ gecikmis, son_odeme }, BUGUN, AYAR)

  it('29 gün önce ödeyen ödemesiz değildir, 30 gün önce ödeyen ödemesizdir', () => {
    expect(odemesizGun('2026-11-27', BUGUN)).toBe(29)
    expect(f('2026-11-27')).toBe(false)
    expect(odemesizGun('2026-11-26', BUGUN)).toBe(30)
    expect(f('2026-11-26')).toBe(true)
  })
  it('hiç ödemesi yoksa ödemesizdir; bugün ödeyen değildir', () => {
    expect(f(null)).toBe(true)
    expect(f(BUGUN)).toBe(false)
  })
  it('ileri tarihli ödeme "ödeme var" sayılır; gün yazılmaz', () => {
    expect(f('2026-12-27')).toBe(false)
    expect(odemesizGun('2026-12-27', BUGUN)).toBeNull()
    expect(sonOdemeYasi('2026-12-27', BUGUN)).toBe('')
  })
  it('gecikmiş borcu yoksa ya da sınırın altındaysa ödemesiz sayılmaz', () => {
    expect(f(null, 0)).toBe(false)
    expect(f(null, 99_999)).toBe(false)
    expect(f(null, 100_000)).toBe(true)
  })
  it('gün ayardan: 60 gün iken 30 gün önce ödeyen girmez', () => {
    const a = { ...AYAR, odemesizGun: 60 }
    expect(odemesizMi({ gecikmis: 500_000, son_odeme: '2026-11-26' }, BUGUN, a)).toBe(false)
    expect(odemesizMi({ gecikmis: 500_000, son_odeme: '2026-10-27' }, BUGUN, a)).toBe(true)
  })
  it('Borçlar süzgeci aynı kuraldır: aynı satırlardan aynı firmalar', () => {
    const kosul = borclarOdemesizKosulu(BUGUN, AYAR)
    expect(new Set(kodlar(FIRMALAR.filter(kosul)))).toEqual(new Set(uyeler('odemesiz')))
  })
  it('"bugün", "1 gün önce", "98 gün önce"; ödeme yoksa boş', () => {
    expect(sonOdemeYasi(BUGUN, BUGUN)).toBe('bugün')
    expect(sonOdemeYasi('2026-12-25', BUGUN)).toBe('1 gün önce')
    expect(sonOdemeYasi('2026-09-19', BUGUN)).toBe('98 gün önce')
    expect(sonOdemeYasi(null, BUGUN)).toBe('')
  })
})

describe('ayar kaydı (app_settings.pano_acil)', () => {
  it('kayıt yoksa ya da nesne değilse varsayılanlar: 5 firma, 30 gün, 1.000 €', () => {
    expect(VARSAYILAN_ACIL_AYAR).toEqual({ n: 5, odemesizGun: 30, altSinirKurus: 100_000 })
    for (const ham of [undefined, null, 'metin', '{"n":8}', 7, true, [5, 30, 1000], []]) expect(acilAyarOku(ham)).toEqual(VARSAYILAN_ACIL_AYAR)
  })
  it('tam kayıt; alt sınır tam avrodur, kuruşa bir kez çevrilir', () => {
    expect(acilAyarOku({ n: 8, odemesiz_gun: 45, alt_sinir_eur: 2500 })).toEqual({ n: 8, odemesizGun: 45, altSinirKurus: 250_000 })
  })
  it('sınır değerleri kabul edilir', () => {
    expect(acilAyarOku({ n: 1, odemesiz_gun: 1, alt_sinir_eur: 0 })).toEqual({ n: 1, odemesizGun: 1, altSinirKurus: 0 })
    expect(acilAyarOku({ n: 50, odemesiz_gun: 365, alt_sinir_eur: 1_000_000 })).toEqual({ n: 50, odemesizGun: 365, altSinirKurus: 100_000_000 })
  })
  it('eksik alan varsayılana döner, yazılı alan korunur; fazladan alan yok sayılır', () => {
    expect(acilAyarOku({ n: 8 })).toEqual({ ...VARSAYILAN_ACIL_AYAR, n: 8 })
    expect(acilAyarOku({ alt_sinir_eur: 500, renk: 'mavi' })).toEqual({ ...VARSAYILAN_ACIL_AYAR, altSinirKurus: 50_000 })
  })
  it.each([
    ['yazıyla sayı', { n: '5' }],
    ['kesirli', { n: 5.5 }],
    ['aralık altı', { n: 0 }],
    ['aralık üstü', { n: 51 }],
    ['null', { n: null }],
    ['sonsuz', { n: Infinity }],
  ])('n %s → yalnız n varsayılana döner', (_ad, alan) => {
    expect(acilAyarOku({ odemesiz_gun: 45, alt_sinir_eur: 2000, ...alan })).toEqual({ n: 5, odemesizGun: 45, altSinirKurus: 200_000 })
  })
  it.each([0, 366, -1, '30', 30.5])('odemesiz_gun %s geçersizdir', (g) => {
    expect(acilAyarOku({ n: 8, odemesiz_gun: g })).toEqual({ ...VARSAYILAN_ACIL_AYAR, n: 8 })
  })
  it.each([-1, 1_000_001, '1000', 999.5])('alt_sinir_eur %s geçersizdir (yaklaştırılmaz)', (e) => {
    expect(acilAyarOku({ n: 8, alt_sinir_eur: e })).toEqual({ ...VARSAYILAN_ACIL_AYAR, n: 8 })
  })
})

describe('bölümün durumu', () => {
  it('0013 uygulanmamışsa (anahtar yok) "goc"; anahtar varsa değerine bakılır', () => {
    expect(acilDurumu(undefined, 'yonetici', false)).toBe('goc')
    expect(acilDurumu(undefined, 'pazarlamaci', true)).toBe('goc')
  })
  it('pazarlamacıya atanmış firma yoksa "atanmamis"; yönetimde aynı durum "bos"', () => {
    expect(acilDurumu({ gorunen_firma: 0 }, 'pazarlamaci', false)).toBe('atanmamis')
    expect(acilDurumu({ gorunen_firma: 0 }, 'yonetici', false)).toBe('bos')
    expect(acilDurumu({ gorunen_firma: 0 }, 'tahsilat_yoneticisi', false)).toBe('bos')
  })
  it('firması olup hiçbir ölçüte giren yoksa "bos", varsa "liste"', () => {
    expect(acilDurumu({ gorunen_firma: 7 }, 'pazarlamaci', false)).toBe('bos')
    expect(acilDurumu({ gorunen_firma: 7 }, 'pazarlamaci', true)).toBe('liste')
    expect(acilDurumu({ gorunen_firma: 173 }, 'yonetici', true)).toBe('liste')
  })
})

describe('bağlantılar ve yazılar', () => {
  it('"Tümünü Borçlar\'da gör": beş görünümün adresi (uygulama içi, öneksiz)', () => {
    expect(ACIL_GORUNUMLER.map(acilBorclarBaglantisi)).toEqual([
      '/borclar?sirala=gecikmis',
      '/borclar?sirala=gecikmis&gecikmis=1',
      '/borclar?sirala=yuk&gecikmis=1',
      '/borclar?sirala=gecikmis&gecikmis=1&odemesiz=1',
      '/borclar?sirala=gun7',
    ])
  })
  it('düğme sırası ve adları', () => {
    expect(ACIL_GORUNUMLER.map((g) => ACIL_ETIKET[g])).toEqual(['Tümü', 'En yüksek gecikmiş', 'Gecikme yükü', 'Ödemesiz', 'Bu hafta yüksek vade'])
    expect(ACIL_ROZET).toEqual({ yuksek: 'En yüksek gecikmiş', yuk: 'Gecikme yükü', odemesiz: 'Ödemesiz', hafta: 'Bu hafta' })
  })
  it('açıklama eşikleri ayardan yazar; sınır yoksa sınır cümlesi de yoktur', () => {
    expect(acilAciklama('yuksek', AYAR)).toBe('Gecikmiş borcu en yüksek 5 firma · 1.000 € altı sayılmaz')
    expect(acilAciklama('yuksek', { ...AYAR, n: 3 })).toContain('en yüksek 3 firma')
    expect(acilAciklama('yuk', { ...AYAR, n: 8 })).toBe('Gecikmiş tutar × gecikme günü toplamı en yüksek 8 firma · 1.000 € altı sayılmaz')
    expect(acilAciklama('odemesiz', { ...AYAR, odemesizGun: 45, altSinirKurus: 250_000 })).toBe('Gecikmiş borcu olup son 45 günde tahsilatı olmayan firmalar · 2.500 € altı sayılmaz')
    expect(acilAciklama('hafta', { ...AYAR, altSinirKurus: 0 })).toBe('Bugün dahil 7 günde vadesi gelen tutarı en yüksek 5 firma')
    expect(acilAciklama('hafta', { ...AYAR, n: 12 })).toContain('en yüksek 12 firma')
    expect(acilAciklama('tumu', AYAR)).toContain('en az birine giren firmalar')
  })
  it('ortalama gecikmenin ipucu en eski vadeyi söyler; boş durumların cümleleri', () => {
    expect(enEskiVadeYazisi('2026-03-12', '2026-12-26')).toBe('En eski vade 12.03.2026 (289 gün)')
    expect(enEskiVadeYazisi(null, '2026-12-26')).toBe('')
    expect(ACIL_BOS_YAZISI).toEqual({ atanmamis: 'Size atanmış firma yok.', bos: 'Acil takip gerektiren firma yok.' })
  })
  it('veriler eskiyse uyarı', () => {
    expect(acilVeriUyarisi(null)).toBeNull()
    expect(acilVeriUyarisi({ gun: 99 })).toBe('Veriler güncel olmayabilir: son ödeme kaydı 99 gün önce')
    expect(acilVeriUyarisi({ gun: null })).toBe('Veriler güncel olmayabilir')
  })
})
