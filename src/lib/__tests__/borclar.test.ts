import { describe, expect, it, vi } from 'vitest'
import {
  ESKI_SUTUN_ANAHTARLARI,
  SUTUN_ANAHTARI,
  acilisGorunumu,
  borclarAcilisAdresi,
  borclarAcilisiOku,
  borclarAdresi,
  borclarSuzgeciOku,
  eskiAdresHedefi,
  sutunTercihi,
  tarafMi,
  type Arama,
  type BorclarAcilisi,
} from '@/lib/borclar/adres'
import {
  SUNUCUYA_ULASILAMADI,
  SunucuHatasi,
  aralikKesisimi,
  ayinVadeAraligi,
  gecikmeDokumuKur,
  gecikmeGunu,
  gecikmeMetni,
  istekHatasiIletisi,
  kalemDurumu,
  kalemToplami,
  kapsamSorgusu,
  kirilimSatirlari,
  tarafKirilimi,
  tarafKirilimiMetni,
  yanitOku,
  yasAraligi,
  type DokumKapsami,
  type GecikmeVerisi,
  type TaksitKalemi,
} from '@/lib/borclar/gecikmeDokumu'
import { kapsamOku } from '@/lib/borclar/istek'
import { postJson } from '@/lib/istek'
import { BOS_SUZGEC, gunEkle, gunFarki } from '@/lib/takvim'

// Borçlar sayfasının saf parçaları: adres ↔ süzgeç, eski adresler, sütun tercihi,
// gecikme dökümü modeli (satırdaki taraf yazısı, gecikme yazısı, istek hatasının iletisi)
// ve uç girdisinin doğrulaması. (Veritabanı tarafı: takvim.int.test.ts)

/** Uygulama içi adresin sorgusu → sayfanın aldığı searchParams biçimi */
function aramaOf(adres: string): Arama {
  const q = new URL(adres, 'http://x.test').searchParams
  const out: Record<string, string | string[]> = {}
  for (const ad of new Set(q.keys())) {
    const hepsi = q.getAll(ad)
    out[ad] = hepsi.length > 1 ? hepsi : hepsi[0]
  }
  return out
}

describe('adres ↔ süzgeç', () => {
  it('süzgeç adresten okunur; tanınmayan değer yok sayılır (sayfa "Tümü" ile açılır)', () => {
    expect(borclarSuzgeciOku({})).toEqual({ taraf: null, kategori: null, ay: null })
    expect(borclarSuzgeciOku({ taraf: 'VADELI', kategori: 'KONSINYE_PESIN', ay: '2026-06' })).toEqual({
      taraf: 'VADELI',
      kategori: 'KONSINYE_PESIN',
      ay: '2026-06',
    })
    expect(borclarSuzgeciOku({ taraf: 'vadeli', kategori: 'konsinye', ay: '2026-13' })).toEqual({ taraf: null, kategori: null, ay: null })
    expect(borclarSuzgeciOku({ taraf: 'HEPSI', kategori: "X'; drop table firms;--", ay: '2026-6' })).toEqual({ taraf: null, kategori: null, ay: null })
    // aynı parametre iki kez yazılmışsa ilki geçerlidir
    expect(borclarSuzgeciOku({ taraf: ['PESIN', 'VADELI'], ay: ['2026-01', '2026-02'] })).toEqual({ taraf: 'PESIN', kategori: null, ay: '2026-01' })
    expect(tarafMi('PESIN')).toBe(true)
    expect(tarafMi('pesin')).toBe(false)
    expect(tarafMi(null)).toBe(false)
  })

  it('adres yalnız dolu süzgeçleri taşır; sıra sabittir', () => {
    expect(borclarAdresi()).toBe('/borclar')
    expect(borclarAdresi({ ay: null, taraf: null, kategori: null })).toBe('/borclar')
    expect(borclarAdresi({ kategori: 'KONSINYE', ay: '2026-06', taraf: 'VADELI' })).toBe('/borclar?ay=2026-06&taraf=VADELI&kategori=KONSINYE')
    expect(borclarAdresi({ taraf: 'PESIN' })).toBe('/borclar?taraf=PESIN')
    expect(borclarAdresi({ ay: '2026-06' }, '/borclar/bakiye')).toBe('/borclar/bakiye?ay=2026-06')
  })

  it('gidiş-dönüş: adresten okunan süzgeç aynı adresi verir', () => {
    for (const s of [
      { taraf: null, kategori: null, ay: null },
      { taraf: 'VADELI' as const, kategori: null, ay: '2026-06' },
      { taraf: null, kategori: 'PESIN', ay: '2027-01' },
      { taraf: 'PESIN' as const, kategori: 'PESIN', ay: null },
    ]) {
      expect(borclarSuzgeciOku(aramaOf(borclarAdresi(s)))).toEqual(s)
    }
  })

  it('adres uygulama İÇİ adrestir: önek taşımaz (çatı ekler)', () => {
    expect(borclarAdresi({ ay: '2026-06' }).startsWith('/borclar')).toBe(true)
    expect(eskiAdresHedefi('/konsinye').startsWith('/borclar')).toBe(true)
  })
})

describe('eski adresler (yer imleri)', () => {
  it('Konsinye ve Peşin sayfaları Borçlar\'a, tarafı seçili olarak gider', () => {
    expect(eskiAdresHedefi('/konsinye')).toBe('/borclar?taraf=VADELI')
    expect(eskiAdresHedefi('/pesin')).toBe('/borclar?taraf=PESIN')
    expect(eskiAdresHedefi('/konsinye/bakiye')).toBe('/borclar/bakiye')
  })

  it('ay ve kategori korunur; yeni sayfa süzgeci seçili açar', () => {
    const hedef = eskiAdresHedefi('/konsinye', { ay: '2026-06', kategori: 'KONSINYE_PESIN' })
    expect(hedef).toBe('/borclar?taraf=VADELI&ay=2026-06&kategori=KONSINYE_PESIN')
    expect(borclarSuzgeciOku(aramaOf(hedef))).toEqual({ taraf: 'VADELI', kategori: 'KONSINYE_PESIN', ay: '2026-06' })
    expect(borclarSuzgeciOku(aramaOf(eskiAdresHedefi('/pesin', { ay: '2026-03' })))).toEqual({ taraf: 'PESIN', kategori: null, ay: '2026-03' })
  })

  it('taraf eski sayfanın tarafıdır (adreste başka bir taraf yazsa da); tanınmayan parametreler de taşınır', () => {
    expect(eskiAdresHedefi('/pesin', { taraf: 'VADELI', ay: '2026-06' })).toBe('/borclar?taraf=PESIN&ay=2026-06')
    expect(eskiAdresHedefi('/konsinye', { baska: ['1', '2'], bos: undefined })).toBe('/borclar?taraf=VADELI&baska=1&baska=2')
    expect(eskiAdresHedefi('/konsinye/bakiye', { taraf: 'PESIN' })).toBe('/borclar/bakiye?taraf=PESIN')
  })

  it('parametre değerleri kaçışlanır: hedef her zaman Borçlar\'ın içinde kalır', () => {
    const hedef = eskiAdresHedefi('/konsinye', { ay: '2026-06&taraf=PESIN', kategori: '//kotu.example/?x=#y' })
    expect(hedef.startsWith('/borclar?taraf=VADELI&')).toBe(true)
    const q = new URL(hedef, 'http://x.test')
    expect(q.pathname).toBe('/borclar')
    expect(q.hash).toBe('')
    expect(q.searchParams.getAll('taraf')).toEqual(['VADELI'])
    expect(q.searchParams.get('ay')).toBe('2026-06&taraf=PESIN')
    // okunamayan değerler sayfada yok sayılır
    expect(borclarSuzgeciOku(aramaOf(hedef))).toEqual({ taraf: 'VADELI', kategori: null, ay: null })
  })
})

describe('açılış: Pano\'dan gelen ilk sıra ve süzgeç', () => {
  it('okuma: yalnız tanınan sıralama ve tam "1" geçerlidir; hiçbiri yoksa null', () => {
    expect(borclarAcilisiOku({ sirala: 'yuk', gecikmis: '1', odemesiz: '1' })).toEqual({ sirala: 'yuk', gecikmis: true, odemesiz: true })
    expect(borclarAcilisiOku({ sirala: 'gun7' })).toEqual({ sirala: 'gun7' })
    expect(borclarAcilisiOku({ gecikmis: '1' })).toEqual({ gecikmis: true })
    // dizi gelirse ilk öğe (süzgeç okuyucusuyla aynı kural)
    expect(borclarAcilisiOku({ sirala: ['gecikmis', 'yuk'], odemesiz: ['1', '0'] })).toEqual({ sirala: 'gecikmis', odemesiz: true })
    const gecersizler: Arama[] = [
      {},
      { ay: '2026-06', taraf: 'VADELI' },
      { sirala: '' },
      { sirala: 'YUK' },
      { sirala: 'toString' }, // nesne üst sınıfının adı sıralama sayılmaz
      { sirala: '__proto__' },
      { gecikmis: 'true', odemesiz: '0' },
      { gecikmis: '01' },
      { gecikmis: [] },
    ]
    for (const a of gecersizler) expect(borclarAcilisiOku(a), JSON.stringify(a)).toBeNull()
  })
  it('yazma: sıra sabittir (sirala, gecikmis, odemesiz) ve gidiş-dönüş aynıdır', () => {
    const ornekler: Array<[BorclarAcilisi, string]> = [
      [{}, '/borclar'],
      [{ sirala: 'gecikmis' }, '/borclar?sirala=gecikmis'],
      [{ odemesiz: true, gecikmis: true, sirala: 'yuk' }, '/borclar?sirala=yuk&gecikmis=1&odemesiz=1'],
      [{ gecikmis: true }, '/borclar?gecikmis=1'],
    ]
    for (const [a, adres] of ornekler) {
      expect(borclarAcilisAdresi(a)).toBe(adres)
      expect(borclarAcilisiOku(aramaOf(adres))).toEqual(Object.keys(a).length ? a : null)
    }
  })
  it('açılış, süzgecin parçası değildir: temizlenen adreste kalmaz, süzgeç korunur', () => {
    const arama = aramaOf('/borclar?ay=2026-06&taraf=PESIN&sirala=yuk&gecikmis=1&odemesiz=1')
    expect(borclarAdresi(borclarSuzgeciOku(arama))).toBe('/borclar?ay=2026-06&taraf=PESIN')
    expect(borclarAdresi(borclarSuzgeciOku(aramaOf('/borclar?sirala=gun7')))).toBe('/borclar') // ay eklenmez
  })
  it('ilk görünüm: açılış yoksa varsayılan; varsa yalnız söylediği alanlar değişir', () => {
    expect(acilisGorunumu(null, true)).toEqual({ siralama: 'kod', suzgec: BOS_SUZGEC })
    expect(acilisGorunumu({ sirala: 'yuk', gecikmis: true }, true)).toEqual({ siralama: 'yuk', suzgec: { ...BOS_SUZGEC, yalnizGecikmis: true } })
    expect(acilisGorunumu({ odemesiz: true }, true)).toEqual({ siralama: 'kod', suzgec: { ...BOS_SUZGEC, odemesiz: true } })
  })
  it('0013 göçü yokken onun alanlarına dayanan seçimler uygulanmaz, ötekiler geçerlidir', () => {
    expect(acilisGorunumu({ sirala: 'yuk', gecikmis: true, odemesiz: true }, false)).toEqual({
      siralama: 'kod',
      suzgec: { ...BOS_SUZGEC, yalnizGecikmis: true },
    })
    expect(acilisGorunumu({ sirala: 'gun7' }, false).siralama).toBe('kod')
    expect(acilisGorunumu({ sirala: 'gecikmis' }, false).siralama).toBe('gecikmis')
  })
})

describe('sütun tercihi (Gün | Hafta) — tek anahtar', () => {
  it('yeni anahtar varsa o geçerlidir', () => {
    expect(sutunTercihi({ yeni: 'gun', vadeli: 'hafta', pesin: 'hafta' })).toEqual({ deger: 'gun', tasindi: false })
    expect(sutunTercihi({ yeni: 'hafta', vadeli: 'gun', pesin: null })).toEqual({ deger: 'hafta', tasindi: false })
  })
  it('eski anahtarlardaki elle seçim taşınır: önce Konsinye\'ninki', () => {
    expect(sutunTercihi({ yeni: null, vadeli: 'gun', pesin: 'hafta' })).toEqual({ deger: 'gun', tasindi: true })
    expect(sutunTercihi({ yeni: null, vadeli: null, pesin: 'gun' })).toEqual({ deger: 'gun', tasindi: true })
    expect(sutunTercihi({ yeni: 'bozuk', vadeli: 'hafta', pesin: null })).toEqual({ deger: 'hafta', tasindi: true })
  })
  it('kayıt yoksa ya da bozuksa varsayılan kullanılır (Hafta)', () => {
    expect(sutunTercihi({ yeni: null, vadeli: null, pesin: null })).toEqual({ deger: null, tasindi: false })
    expect(sutunTercihi({ yeni: '', vadeli: 'ay', pesin: 'GUN' })).toEqual({ deger: null, tasindi: false })
  })
  it('anahtar adları', () => {
    expect(SUTUN_ANAHTARI).toBe('takvim.sutun')
    expect(ESKI_SUTUN_ANAHTARLARI).toEqual(['takvim.sutun.VADELI', 'takvim.sutun.PESIN'])
  })
})

// ---------------------------------------------------------------------------
const BUGUN = '2026-06-15'
const F1 = '00000000-0000-0000-0000-000000000001'
const F2 = '00000000-0000-0000-0000-000000000002'
const F3 = '00000000-0000-0000-0000-000000000003'

const kapsam = (p: Partial<DokumKapsami> = {}): DokumKapsami => ({ bugun: BUGUN, taraf: null, kategoriler: null, firmId: null, vadeBas: null, vadeSon: null, ...p })

describe('kapsam sorgusu ve uç girdisi', () => {
  it('sorgu yalnız dolu alanları taşır; uç aynı kapsamı geri okur', () => {
    expect(kapsamSorgusu(kapsam())).toBe('bugun=2026-06-15')
    const dolu = kapsam({ taraf: 'VADELI', kategoriler: ['KONSINYE', 'KONSINYE_PESIN'], firmId: F1, vadeBas: '2026-05-01', vadeSon: '2026-05-31' })
    expect(kapsamSorgusu(dolu, { yalnizGecikmis: true })).toBe(
      `bugun=2026-06-15&taraf=VADELI&kategori=KONSINYE&kategori=KONSINYE_PESIN&firma=${F1}&vadeBas=2026-05-01&vadeSon=2026-05-31&gecikmis=1`,
    )
    expect(kapsamOku(new URLSearchParams(kapsamSorgusu(dolu, { yalnizGecikmis: true })))).toEqual({ ...dolu, yalnizGecikmis: true })
    expect(kapsamOku(new URLSearchParams(kapsamSorgusu(kapsam())))).toEqual({ ...kapsam(), yalnizGecikmis: false })
  })

  it('firma kimliği küçük harfe çevrilir; yinelenen kategori tekilleşir; gecikmis=0 kapalıdır', () => {
    const k = kapsamOku(new URLSearchParams(`bugun=${BUGUN}&firma=ABCDEF01-2345-6789-ABCD-EF0123456789&kategori=PESIN&kategori=PESIN&gecikmis=0`))
    expect(k).toEqual({ ...kapsam({ firmId: 'abcdef01-2345-6789-abcd-ef0123456789', kategoriler: ['PESIN'] }), yalnizGecikmis: false })
  })

  it('geçersiz her değer isteği reddeder (sessizce "tümü"ne düşmez)', () => {
    const red = (sorgu: string) => expect(kapsamOku(new URLSearchParams(sorgu)), sorgu).toBeNull()
    red('') // bugün zorunlu
    red('bugun=15.06.2026')
    red('bugun=2026-02-30') // takvimde olmayan gün
    red('bugun=2026-06-15&bugun=2026-06-16')
    red(`bugun=${BUGUN}&taraf=HEPSI`)
    red(`bugun=${BUGUN}&taraf=VADELI&taraf=PESIN`)
    red(`bugun=${BUGUN}&firma=1`)
    red(`bugun=${BUGUN}&firma=${F1}&firma=${F2}`)
    red(`bugun=${BUGUN}&firma=${F1}%27--`)
    red(`bugun=${BUGUN}&kategori=konsinye`)
    red(`bugun=${BUGUN}&kategori=`)
    red(`bugun=${BUGUN}&kategori=${'A'.repeat(31)}`)
    red(`bugun=${BUGUN}&${Array.from({ length: 41 }, (_, i) => `kategori=K${i}`).join('&')}`)
    red(`bugun=${BUGUN}&vadeBas=2026-06-10&vadeSon=2026-06-01`) // ters aralık
    red(`bugun=${BUGUN}&vadeBas=2026-6-1`)
    red(`bugun=${BUGUN}&gecikmis=evet`)
    red(`bugun=${BUGUN}&sinir=100000`) // tanınmayan parametre
    red(`bugun=${BUGUN}&p_side=VADELI`)
  })

  it('en çok 40 kategori kabul edilir; tek günlük aralık geçerlidir', () => {
    const cok = Array.from({ length: 40 }, (_, i) => `kategori=K${i}`).join('&')
    expect(kapsamOku(new URLSearchParams(`bugun=${BUGUN}&${cok}`))?.kategoriler).toHaveLength(40)
    expect(kapsamOku(new URLSearchParams(`bugun=${BUGUN}&vadeBas=2026-06-01&vadeSon=2026-06-01`))).not.toBeNull()
  })
})

describe('vade aralıkları', () => {
  it('kesişim: null sınırsızdır; ayrık aralıkların kesişimi yoktur', () => {
    expect(aralikKesisimi({ bas: null, son: null }, { bas: '2026-05-01', son: '2026-05-31' })).toEqual({ bas: '2026-05-01', son: '2026-05-31' })
    expect(aralikKesisimi({ bas: '2026-05-10', son: null }, { bas: '2026-05-01', son: '2026-05-31' })).toEqual({ bas: '2026-05-10', son: '2026-05-31' })
    expect(aralikKesisimi({ bas: null, son: '2026-05-20' }, { bas: '2026-05-01', son: '2026-05-31' })).toEqual({ bas: '2026-05-01', son: '2026-05-20' })
    expect(aralikKesisimi({ bas: '2026-06-01', son: null }, { bas: '2026-05-01', son: '2026-05-31' })).toBeNull()
    expect(aralikKesisimi({ bas: null, son: null }, { bas: null, son: null })).toEqual({ bas: null, son: null })
  })

  it('yaşlandırma dilimleri bitişiktir, örtüşmez ve dün ile başlar', () => {
    const d1 = yasAraligi('yas_1_30', BUGUN)
    const d2 = yasAraligi('yas_31_60', BUGUN)
    const d3 = yasAraligi('yas_61_90', BUGUN)
    const d4 = yasAraligi('yas_90p', BUGUN)
    expect(d1).toEqual({ bas: '2026-05-16', son: '2026-06-14' })
    expect(d2).toEqual({ bas: '2026-04-16', son: '2026-05-15' })
    expect(d3).toEqual({ bas: '2026-03-17', son: '2026-04-15' })
    expect(d4).toEqual({ bas: null, son: '2026-03-16' })
    // gecikme günü sınırları: 1..30, 31..60, 61..90, 91+
    expect([gunFarki(d1.son, BUGUN), gunFarki(d1.bas!, BUGUN)]).toEqual([1, 30])
    expect([gunFarki(d2.son, BUGUN), gunFarki(d2.bas!, BUGUN)]).toEqual([31, 60])
    expect([gunFarki(d3.son, BUGUN), gunFarki(d3.bas!, BUGUN)]).toEqual([61, 90])
    expect(gunFarki(d4.son, BUGUN)).toBe(91)
    expect(gunEkle(d2.son, 1)).toBe(d1.bas)
    expect(gunEkle(d3.son, 1)).toBe(d2.bas)
    expect(gunEkle(d4.son, 1)).toBe(d3.bas)
  })

  it('ay satırının kalem aralığı = ay ∩ dökümün aralığı', () => {
    expect(ayinVadeAraligi('2026-05', { vadeBas: null, vadeSon: null })).toEqual({ bas: '2026-05-01', son: '2026-05-31' })
    expect(ayinVadeAraligi('2026-05', { vadeBas: '2026-05-16', vadeSon: '2026-06-14' })).toEqual({ bas: '2026-05-16', son: '2026-05-31' })
    expect(ayinVadeAraligi('2026-06', { vadeBas: '2026-05-16', vadeSon: '2026-06-14' })).toEqual({ bas: '2026-06-01', son: '2026-06-14' })
    expect(ayinVadeAraligi('2026-02', { vadeBas: null, vadeSon: '2026-02-10' })).toEqual({ bas: '2026-02-01', son: '2026-02-10' })
  })
})

describe('gecikme dökümü: ay → firma ağacı', () => {
  const veri: GecikmeVerisi = {
    run_id: 'r1',
    toplam: 100_00 + 250_00 + 40_00 + 75_00 + 300_00 + 10_00,
    adet: 9,
    firmalar: [
      { id: F1, kod: '34 T01', ad: 'ÖRNEK BİR', sorumlu: 'PAZ' },
      { id: F2, kod: '34 T02', ad: 'ÖRNEK İKİ', sorumlu: null },
      { id: F3, kod: '34 T03', ad: 'ÖRNEK ÜÇ', sorumlu: 'DIGER' },
    ],
    satirlar: [
      [0, '2026-03', 'VADELI', 100_00, 1, '2026-03-05'],
      [1, '2026-03', 'VADELI', 250_00, 2, '2026-03-02'],
      [1, '2026-03', 'PESIN', 40_00, 1, '2026-03-20'],
      [0, '2026-05', 'PESIN', 75_00, 1, '2026-05-11'],
      [2, '2026-05', 'VADELI', 300_00, 3, '2026-05-05'],
      [0, '2026-05', 'VADELI', 10_00, 1, '2026-05-05'],
    ],
  }

  it('aylar eskiden yeniye; ay içinde firmalar tutara göre çoktan aza; toplamlar tutar', () => {
    const d = gecikmeDokumuKur(veri)
    expect(d.aylar.map((a) => a.ay)).toEqual(['2026-03', '2026-05'])
    expect(d.aylar[0].firmalar.map((f) => [f.kod, f.tutar])).toEqual([
      ['34 T02', 290_00],
      ['34 T01', 100_00],
    ])
    expect(d.aylar[1].firmalar.map((f) => [f.kod, f.tutar])).toEqual([
      ['34 T03', 300_00],
      ['34 T01', 85_00],
    ])
    expect(d.tutar).toBe(veri.toplam)
    expect(d.adet).toBe(veri.adet)
    expect(d.firmaSayisi).toBe(3)
    expect(d.enEski).toBe('2026-03-02')
    // her düzeyde: toplam = alt satırların toplamı = Konsinye + Peşin
    expect(d.aylar.reduce((s, a) => s + a.tutar, 0)).toBe(d.tutar)
    expect(d.vadeli + d.pesin).toBe(d.tutar)
    for (const a of d.aylar) {
      expect(a.firmalar.reduce((s, f) => s + f.tutar, 0)).toBe(a.tutar)
      expect(a.firmalar.reduce((s, f) => s + f.adet, 0)).toBe(a.adet)
      expect(a.vadeli + a.pesin).toBe(a.tutar)
      for (const f of a.firmalar) expect(f.vadeli + f.pesin).toBe(f.tutar)
    }
  })

  it('Konsinye / Peşin ayrımı ve en eski vade her satırda', () => {
    const d = gecikmeDokumuKur(veri)
    const mart = d.aylar[0]
    expect([mart.vadeli, mart.pesin, mart.adet, mart.enEski]).toEqual([350_00, 40_00, 4, '2026-03-02'])
    const iki = mart.firmalar[0]
    expect([iki.vadeli, iki.pesin, iki.adet, iki.enEski]).toEqual([250_00, 40_00, 3, '2026-03-02'])
    const mayis = d.aylar[1]
    expect([mayis.vadeli, mayis.pesin, mayis.enEski]).toEqual([310_00, 75_00, '2026-05-05'])
    expect([d.vadeli, d.pesin]).toEqual([660_00, 115_00])
  })

  it('satırdaki taraf yazısı: iki taraf birlikte açıldıysa her ay ve toplam satırında; tek taraflı satırda "tamamı …"', () => {
    const d = gecikmeDokumuKur({
      ...veri,
      satirlar: [
        [0, '2026-03', 'VADELI', 100_00, 1, '2026-03-05'],
        [1, '2026-03', 'PESIN', 40_00, 1, '2026-03-20'],
        [0, '2026-04', 'PESIN', 75_00, 1, '2026-04-11'],
        [2, '2026-05', 'VADELI', 300_00, 3, '2026-05-05'],
      ],
    })
    // süzgeç yok (iki taraf birlikte): hiçbir ay satırı tarafsız kalmaz
    expect(d.aylar.map((a) => tarafKirilimi(null, a))).toEqual([
      { tur: 'iki', vadeli: 100_00, pesin: 40_00 },
      { tur: 'tek', taraf: 'PESIN', metin: 'tamamı Peşin' },
      { tur: 'tek', taraf: 'VADELI', metin: 'tamamı Konsinye' },
    ])
    expect(tarafKirilimi(null, d)).toEqual({ tur: 'iki', vadeli: 400_00, pesin: 115_00 })
    // gecikmişin tamamı tek taraftaysa toplam satırı da bunu söyler
    const yalnizPesin = gecikmeDokumuKur({ ...veri, satirlar: [[0, '2026-04', 'PESIN', 75_00, 1, '2026-04-11']] })
    expect(tarafKirilimi(null, yalnizPesin)).toEqual({ tur: 'tek', taraf: 'PESIN', metin: 'tamamı Peşin' })
    expect(tarafKirilimi(null, yalnizPesin.aylar[0])).toEqual({ tur: 'tek', taraf: 'PESIN', metin: 'tamamı Peşin' })
  })

  it('satırdaki taraf yazısı: döküm tek tarafa bakıyorsa yazılmaz (taraf pencerenin başlığındadır)', () => {
    expect(tarafKirilimi('PESIN', { vadeli: 0, pesin: 75_00 })).toBeNull()
    expect(tarafKirilimi('VADELI', { vadeli: 100_00, pesin: 0 })).toBeNull()
    expect(tarafKirilimi('VADELI', { vadeli: 100_00, pesin: 40_00 })).toBeNull()
    // gecikmiş yoksa yazılacak taraf da yoktur
    expect(tarafKirilimi(null, { vadeli: 0, pesin: 0 })).toBeNull()
    expect(tarafKirilimi(null, gecikmeDokumuKur(veri, new Set()))).toBeNull()
  })

  it('taraf yazısının düz metni: Pano, Firmalar, firma kartı ve PDF aynı kuralı ve aynı sözü kullanır', () => {
    const para = (k: number) => `${k / 100} €`
    expect(tarafKirilimiMetni(tarafKirilimi(null, { vadeli: 100_00, pesin: 40_00 }), para)).toBe('Konsinye 100 € · Peşin 40 €')
    expect(tarafKirilimiMetni(tarafKirilimi(null, { vadeli: 100_00, pesin: 0 }), para)).toBe('tamamı Konsinye')
    expect(tarafKirilimiMetni(tarafKirilimi(null, { vadeli: 0, pesin: 40_00 }), para)).toBe('tamamı Peşin')
    // yazılacak kırılım yoksa (tutar 0 ya da tek taraflı görünüm) boş metin
    expect(tarafKirilimiMetni(tarafKirilimi(null, { vadeli: 0, pesin: 0 }), para)).toBe('')
    expect(tarafKirilimiMetni(tarafKirilimi('VADELI', { vadeli: 100_00, pesin: 40_00 }), para)).toBe('')
    expect(tarafKirilimiMetni(null, para)).toBe('')
  })

  it('taraf yazısının alt alta satırları (dar yerler: Firmalar hücresi, PDF kutusu): taraf başına bir satır, ayraç düşer, söz değişmez', () => {
    const para = (k: number) => `${k / 100} €`
    const satirlar = (vadeli: number, pesin: number) => kirilimSatirlari(tarafKirilimiMetni(tarafKirilimi(null, { vadeli, pesin }), para))
    expect(satirlar(100_00, 40_00)).toEqual(['Konsinye 100 €', 'Peşin 40 €'])
    expect(satirlar(100_00, 0)).toEqual(['tamamı Konsinye'])
    expect(satirlar(0, 40_00)).toEqual(['tamamı Peşin'])
    // kırılım yoksa satır da yoktur (boş bir satır çizilmez)
    expect(satirlar(0, 0)).toEqual([])
    expect(kirilimSatirlari('')).toEqual([])
    // satırlar ayraçla birleştirilince ortak yazı aynen geri gelir
    for (const [v, p] of [[100_00, 40_00], [100_00, 0], [0, 40_00]]) {
      expect(satirlar(v, p).join(' · ')).toBe(tarafKirilimiMetni(tarafKirilimi(null, { vadeli: v, pesin: p }), para))
    }
  })

  it('tablodaki süzgeç (görünen firmalar) dökümde de geçerlidir', () => {
    const d = gecikmeDokumuKur(veri, new Set([F1]))
    expect(d.tutar).toBe(100_00 + 75_00 + 10_00)
    expect(d.firmaSayisi).toBe(1)
    expect(d.aylar.map((a) => [a.ay, a.tutar, a.firmalar.length])).toEqual([
      ['2026-03', 100_00, 1],
      ['2026-05', 85_00, 1],
    ])
    // görünen firma yoksa döküm boştur
    const bos = gecikmeDokumuKur(veri, new Set())
    expect(bos).toEqual({ aylar: [], tutar: 0, adet: 0, vadeli: 0, pesin: 0, enEski: null, firmaSayisi: 0 })
    // null / verilmemiş = hepsi
    expect(gecikmeDokumuKur(veri, null).tutar).toBe(veri.toplam)
  })

  it('eşit tutarda sıra koda göredir; firma dizisinde olmayan satır sayılmaz', () => {
    const d = gecikmeDokumuKur({
      ...veri,
      satirlar: [
        [2, '2026-04', 'VADELI', 50_00, 1, '2026-04-05'],
        [0, '2026-04', 'VADELI', 50_00, 1, '2026-04-06'],
        [9, '2026-04', 'VADELI', 999_00, 1, '2026-04-01'],
      ],
    })
    expect(d.aylar[0].firmalar.map((f) => f.kod)).toEqual(['34 T01', '34 T03'])
    expect(d.tutar).toBe(100_00)
  })

  it('boş veri', () => {
    expect(gecikmeDokumuKur({ run_id: null, toplam: 0, adet: 0, firmalar: [], satirlar: [] })).toEqual({
      aylar: [],
      tutar: 0,
      adet: 0,
      vadeli: 0,
      pesin: 0,
      enEski: null,
      firmaSayisi: 0,
    })
  })
})

describe('kalemler', () => {
  const kalem = (p: Partial<TaksitKalemi>): TaksitKalemi => ({
    invoice_id: 'i1',
    seq: 1,
    fis_no: 'AVI2026000000001',
    irsaliye_tarihi: '2026-04-01',
    vade: '2026-06-01',
    taraf: 'VADELI',
    kategori: 'KONSINYE',
    borc: 100_00,
    odeme: 0,
    kalan: 100_00,
    tarihsiz: false,
    ...p,
  })

  it('gecikme günü: vadesi dün olan 1 gün; bugün vadeli ve ödenmiş kalem gecikmiş değildir', () => {
    expect(gecikmeGunu(kalem({ vade: '2026-06-14' }), BUGUN)).toBe(1)
    expect(gecikmeGunu(kalem({ vade: '2026-03-16' }), BUGUN)).toBe(91)
    expect(gecikmeGunu(kalem({ vade: BUGUN }), BUGUN)).toBe(0)
    expect(gecikmeGunu(kalem({ vade: '2026-07-01' }), BUGUN)).toBe(0)
    expect(gecikmeGunu(kalem({ vade: '2026-01-01', kalan: 0, odeme: 100_00 }), BUGUN)).toBe(0)
    expect(gecikmeMetni(12)).toBe('12 gün')
    expect(gecikmeMetni(0)).toBe('')
  })

  it('gecikme yazısı tek yerden: kısa "N gün", uzun "N gündür gecikmiş"; gecikme yoksa boş', () => {
    expect(gecikmeMetni(1)).toBe('1 gün')
    expect(gecikmeMetni(91, 'kisa')).toBe('91 gün')
    expect(gecikmeMetni(1, 'uzun')).toBe('1 gündür gecikmiş')
    expect(gecikmeMetni(91, 'uzun')).toBe('91 gündür gecikmiş')
    for (const gun of [0, -3, Number.NaN]) {
      expect(gecikmeMetni(gun)).toBe('')
      expect(gecikmeMetni(gun, 'uzun')).toBe('')
    }
    // kalemin gecikme günüyle birlikte: dün vadeli kalem 1 gündür gecikmiş, bugün vadeli olan değil
    expect(gecikmeMetni(gecikmeGunu(kalem({ vade: '2026-06-14' }), BUGUN), 'uzun')).toBe('1 gündür gecikmiş')
    expect(gecikmeMetni(gecikmeGunu(kalem({ vade: BUGUN }), BUGUN), 'uzun')).toBe('')
    expect(gecikmeMetni(gecikmeGunu(kalem({ vade: '2026-01-01', kalan: 0, odeme: 100_00 }), BUGUN))).toBe('')
  })

  it('durum takvim hücreleriyle aynı sınırlarda: gecikti / 7 gün içinde / ileri / ödendi', () => {
    expect(kalemDurumu(kalem({ vade: '2026-06-14' }), BUGUN)).toBe('gecikti')
    expect(kalemDurumu(kalem({ vade: BUGUN }), BUGUN)).toBe('yakin')
    expect(kalemDurumu(kalem({ vade: '2026-06-21' }), BUGUN)).toBe('yakin')
    expect(kalemDurumu(kalem({ vade: '2026-06-22' }), BUGUN)).toBe('ileri')
    expect(kalemDurumu(kalem({ vade: '2026-01-01', kalan: 0 }), BUGUN)).toBe('odendi')
  })

  it('liste toplamı: gecikmiş yalnız vadesi geçmiş ve kalanı olanlar', () => {
    const t = kalemToplami(
      [
        kalem({ vade: '2026-05-01', borc: 300_00, odeme: 100_00, kalan: 200_00 }),
        kalem({ vade: '2026-06-01', borc: 50_00, odeme: 50_00, kalan: 0 }),
        kalem({ vade: BUGUN, borc: 70_00, odeme: 0, kalan: 70_00 }),
        kalem({ vade: '2026-08-01', borc: 10_01, odeme: 1, kalan: 10_00 }),
      ],
      BUGUN,
    )
    expect(t).toEqual({ adet: 4, borc: 430_01, odeme: 150_01, kalan: 280_00, gecikmis: 200_00 })
    expect(kalemToplami([], BUGUN)).toEqual({ adet: 0, borc: 0, odeme: 0, kalan: 0, gecikmis: 0 })
  })
})

describe('ayrıntı isteği başarısız olunca gösterilen ileti', () => {
  const yanit = (govde: string, durum: number) => new Response(govde, { status: durum, headers: { 'Content-Type': 'application/json' } })
  /** yanitOku'nun attığı hata (atmadıysa null) */
  const hataOf = (y: Response): Promise<unknown> =>
    yanitOku(y).then(
      () => null,
      (e: unknown) => e,
    )

  it('başarılı yanıtın verisi döner', async () => {
    await expect(yanitOku<{ toplam: number }>(yanit('{"toplam":12345}', 200))).resolves.toEqual({ toplam: 12345 })
  })

  it('sunucunun kendi hata iletisi aynen gösterilir', async () => {
    for (const [durum, ileti] of [
      [401, 'Oturum gerekli. Lütfen yeniden giriş yapın.'],
      [400, 'Geçersiz istek.'],
      [500, 'Gecikme dökümü alınamadı. Lütfen tekrar deneyin.'],
    ] as const) {
      const hata = await hataOf(yanit(JSON.stringify({ error: ileti }), durum))
      expect(hata).toBeInstanceOf(SunucuHatasi)
      expect(istekHatasiIletisi(hata)).toBe(ileti)
    }
  })

  it('sunucu ileti vermeden hata döndüyse genel ileti gösterilir', async () => {
    for (const govde of ['{}', '{"error":""}', '{"error":{"kod":1}}', 'null', '<html>502 Bad Gateway</html>', '']) {
      const hata = await hataOf(yanit(govde, 502))
      expect(hata, govde).toBeInstanceOf(SunucuHatasi)
      expect(istekHatasiIletisi(hata), govde).toBe('Veri alınamadı. Lütfen tekrar deneyin.')
    }
  })

  it('sunucuya ulaşılamadıysa tarayıcının kendi (İngilizce) hata metni değil, ortak ileti gösterilir', async () => {
    expect(SUNUCUYA_ULASILAMADI).toBe('Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.')
    // fetch'in reddi: Chrome, Safari, Firefox
    for (const metin of ['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.']) {
      expect(istekHatasiIletisi(new TypeError(metin)), metin).toBe(SUNUCUYA_ULASILAMADI)
    }
    // 200 döndü ama gövde JSON değil (araya giren bir ağ sayfası): json() kendi hatasını atar
    const bozuk = await hataOf(yanit('<html>Ağa bağlanın</html>', 200))
    expect(bozuk).toBeInstanceOf(Error)
    expect(bozuk).not.toBeInstanceOf(SunucuHatasi)
    expect(istekHatasiIletisi(bozuk)).toBe(SUNUCUYA_ULASILAMADI)
    // iletisi olan düz Error ve Error olmayan değerler de ekrana aynen yazılmaz
    for (const d of [new Error('Unexpected token < in JSON'), new Error(''), { message: 'x' }, 'x', null, undefined]) {
      expect(istekHatasiIletisi(d)).toBe(SUNUCUYA_ULASILAMADI)
    }
  })

  it('ortak ileti, uygulamanın POST yardımcısının (lib/istek) aynı durumda verdiği cümledir', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    try {
      expect(await postJson('/api/ornek', {})).toEqual({ ok: false, error: SUNUCUYA_ULASILAMADI, status: 0 })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
