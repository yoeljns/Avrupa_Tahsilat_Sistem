/**
 * "Vadesi geçmiş" kuralı uygulamanın her yerinde AYNIDIR: vade < bugün VE kalan > 0.
 *
 * Kural tarayıcıda / sunucuda birkaç ayrı saf hesapta yazılıdır (firma kartı, Excel, PDF, Borçlar
 * hücresi, kalem listesi, Bakiye tablosu). Burada HEPSİ aynı taksitlerle çalıştırılır ve elle
 * yazılmış aynı sonuca karşı sınanır: biri değişirse iki ekran farklı rakam göstermeden bu test
 * düşer. Veritabanı tarafının aynı kuralı: takvim.int.test.ts, vadeTum.int.test.ts.
 *
 * Tek bilinçli istisna: kalanı EKSİ yazılmış taksiti (bugün oluşmaz) Bakiye tablosu düşer, ötekiler
 * saymaz. Bakiye tablosunda gecikmiş, aynı satırdaki ay sütunlarının toplamıdır ve onlarla tutmak
 * zorundadır; dosyanın sonundaki testte bu da yazılıdır.
 *
 * Kalanlar ikinin kuvvetleridir: toplam, hangi taksitlerin sayıldığını tek başına söyler.
 */
import { describe, expect, it } from 'vitest'
import { bakiyeModeliKur, type BakiyeHucreSatiri } from '@/lib/bakiye/model'
import type { BorcTarafi } from '@/lib/borclar/adres'
import { gecikmeGunu, kalemDurumu, kalemToplami, type TaksitKalemi } from '@/lib/borclar/gecikmeDokumu'
import { vadesiGecmisHaritasi } from '@/lib/export/vadesiGecmis'
import { firmaVadeOzeti, taksitDurumu } from '@/lib/firma/vadeOzeti'
import { VARSAYILAN_KATEGORILER } from '@/lib/kategoriMeta'
import type { RaporVerisi } from '@/lib/queries'
import { tahsilatDurumuKur } from '@/lib/rapor/tahsilatDurumu'
import { gecikmeDagilimi, sutunHucresi, type Sutun, type TakvimFirmaSatiri } from '@/lib/takvim'

const BUGUN = '2026-06-15'
const YARIN = '2026-06-16'

/** [firma, taraf, vade, kalan (kuruş)] — bütün veriler uydurmadır */
const TAKSITLER: Array<[string, BorcTarafi, string, number]> = [
  ['a', 'VADELI', '2026-06-14', 1], // dün
  ['a', 'VADELI', '2026-06-15', 2], // bugün: gecikmiş DEĞİL
  ['a', 'VADELI', '2026-06-16', 4], // yarın
  ['a', 'VADELI', '2026-05-05', 0], // ödenmiş
  ['a', 'PESIN', '2026-06-14', 8], // Peşin de aynı kuralla
  ['a', 'PESIN', '2026-06-15', 16],
  ['a', 'PESIN', '2025-12-31', 32], // geçen yıl
  ['a', 'PESIN', '2026-01-05', 0],
  ['b', 'VADELI', '2026-03-01', 64], // yalnız Konsinye
  ['b', 'VADELI', '2026-06-21', 128],
  ['c', 'PESIN', '2026-06-14', 256], // yalnız Peşin
  ['c', 'PESIN', '2026-07-01', 512],
  ['d', 'VADELI', '2026-06-15', 1024], // yalnız bugün vadeli: gecikmişi yok
  ['d', 'PESIN', '2026-05-01', 0],
]
const FIRMALAR = ['a', 'b', 'c', 'd']
const BUTUN_GUNLER: Sutun = { anahtar: 'hepsi', bas: '2000-01-01', son: '2099-12-31', baslik: 'hepsi', konum: 'bugun' }
/** Borçlar satırının gün hücreleri: vade → [borç, ödenen, kalan] */
const gunHucreleri = (satirlar: Array<[string, BorcTarafi, string, number]>): TakvimFirmaSatiri['gunler'] =>
  Object.fromEntries(satirlar.map(([, , vade, kalan]) => [vade, [5000, 5000 - kalan, kalan] as [number, number, number]]))
/** Borçlar satırı; gecikme dağılımı yalnız gün hücrelerini kullanır */
const borcSatiri = (gunler: TakvimFirmaSatiri['gunler']): TakvimFirmaSatiri => ({
  firm_id: 'f',
  kod: 'F',
  ad: 'F',
  sorumlu: null,
  toplam_borc: 0,
  toplam_odeme: 0,
  toplam_kalan: 0,
  once_kalan: 0,
  sonra_kalan: 0,
  gecikmis: 0,
  once_gecikmis: 0,
  sonra_gecikmis: 0,
  tarihsiz: false,
  gunler,
})

type Parcalar = { vadeli: number; pesin: number }
/** elle hesaplanmış sonuç */
const BEKLENEN: Array<{ bugun: string; ad: string; firma: Record<string, Parcalar>; sayilan: number[] }> = [
  {
    bugun: BUGUN,
    ad: 'bugün',
    firma: { a: { vadeli: 1, pesin: 40 }, b: { vadeli: 64, pesin: 0 }, c: { vadeli: 0, pesin: 256 }, d: { vadeli: 0, pesin: 0 } },
    sayilan: [1, 8, 32, 64, 256],
  },
  {
    bugun: YARIN, // bir gün sonra: bugün vadeli olanlar da gecikmişe geçer
    ad: 'yarın',
    firma: { a: { vadeli: 3, pesin: 56 }, b: { vadeli: 64, pesin: 0 }, c: { vadeli: 0, pesin: 256 }, d: { vadeli: 1024, pesin: 0 } },
    sayilan: [1, 2, 8, 16, 32, 64, 256, 1024],
  },
]
const toplam = (p: Parcalar) => p.vadeli + p.pesin

const kalem = ([, taraf, vade, kalan]: (typeof TAKSITLER)[number], i: number): TaksitKalemi => ({
  invoice_id: `i${i}`,
  seq: 1,
  fis_no: `FIS-${i}`,
  irsaliye_tarihi: '2025-12-01',
  vade,
  taraf,
  kategori: taraf === 'PESIN' ? 'PESIN' : 'KONSINYE',
  borc: 5000,
  odeme: 5000 - kalan,
  kalan,
  tarihsiz: false,
})
const hucreler: BakiyeHucreSatiri[] = TAKSITLER.map(([f, taraf, vade, kalan]) => [
  FIRMALAR.indexOf(f),
  taraf,
  taraf === 'PESIN' ? 'PESIN' : 'KONSINYE',
  vade,
  5000,
  kalan,
  1,
  false,
])
const firmalar = FIRMALAR.map((id) => ({ id, kod: `00 ${id.toUpperCase()}01`, ad: `ÖRNEK FİRMA ${id.toUpperCase()}`, sorumlu: null }))
const RAPOR: RaporVerisi = {
  bakiye: { run_id: 'r1', tazelik: null, firmalar, hucreler, dokum: null, alacaklar: [], kategoriler: [...VARSAYILAN_KATEGORILER] },
  tahsilat: [],
  pano: { run_id: 'r1', kosu: null, bakiye: null, vade: null, inceleme: null },
  yonetim: null,
}

describe.each(BEKLENEN)('vadesi geçmiş ($ad): vade < bugün ve kalan > 0 — her hesap aynı sonucu verir', ({ bugun, firma, sayilan }) => {
  const taksitleri = (f: string) => TAKSITLER.filter((t) => t[0] === f)

  it('firma kartı (firmaVadeOzeti)', () => {
    for (const f of FIRMALAR) {
      const o = firmaVadeOzeti(
        taksitleri(f).map(([, side, due_date, remaining_eur_cents]) => ({ side, due_date, remaining_eur_cents })),
        bugun,
      )
      expect({ vadeli: o.VADELI.gecikmis, pesin: o.PESIN.gecikmis }, f).toEqual(firma[f])
      expect(o.tum.gecikmis, f).toBe(toplam(firma[f]))
    }
  })

  it('Excel: Borç Raporu → "Bakiyeler ve Alacaklar" (vadesiGecmisHaritasi)', () => {
    const harita = vadesiGecmisHaritasi(
      TAKSITLER.map(([firm_id, side, due_date, remaining_eur_cents]) => ({ firm_id, side, due_date, remaining_eur_cents })),
      bugun,
    )
    for (const f of FIRMALAR) expect(harita.get(f) ?? { toplam: 0, vadeli: 0, pesin: 0 }, f).toEqual({ toplam: toplam(firma[f]), ...firma[f] })
  })

  it('PDF: Tahsilat Durum Raporu (tahsilatDurumuKur)', () => {
    const d = tahsilatDurumuKur(RAPOR, bugun, { tur: 'ayrintili', sorumlu: '', ay: null })
    const tum = FIRMALAR.map((f) => firma[f])
    expect({ vadeli: d.ozet.gecikmisVadeli, pesin: d.ozet.gecikmisPesin }).toEqual({
      vadeli: tum.reduce((t, p) => t + p.vadeli, 0),
      pesin: tum.reduce((t, p) => t + p.pesin, 0),
    })
    expect(d.ozet.gecikmis).toBe(tum.reduce((t, p) => t + toplam(p), 0))
    for (const f of FIRMALAR) expect(d.firmalar.find((x) => x.firm_id === f)?.gecikmis, f).toBe(toplam(firma[f]))
  })

  it('Borçlar: takvim hücresi (sutunHucresi), ayın gecikmişi (gecikmeDagilimi) ve kalem listesi (kalemToplami)', () => {
    for (const f of FIRMALAR) {
      for (const taraf of ['VADELI', 'PESIN'] as const) {
        const satirlar = taksitleri(f).filter((t) => t[1] === taraf)
        const beklenen = taraf === 'PESIN' ? firma[f].pesin : firma[f].vadeli
        expect(kalemToplami(satirlar.map(kalem), bugun).gecikmis, `${f} ${taraf}`).toBe(beklenen)
        const gunler = gunHucreleri(satirlar)
        expect(sutunHucresi(gunler, BUTUN_GUNLER, bugun)?.gecikmis ?? 0, `${f} ${taraf}`).toBe(beklenen)
        expect(gecikmeDagilimi(borcSatiri(gunler), '2026-06-01', bugun).ayIci, `${f} ${taraf}`).toBe(beklenen)
      }
    }
  })

  it('Bakiye tablosu (bakiyeModeliKur): aynı kural, yalnız Konsinye tarafı', () => {
    const m = bakiyeModeliKur({ firmalar, hucreler, kategoriler: VARSAYILAN_KATEGORILER }, bugun)
    for (const f of FIRMALAR) expect(m.satirlar.find((s) => s.firm_id === f)?.gecikmis ?? 0, f).toBe(firma[f].vadeli)
  })

  it('tek taksit: firma kartındaki rozet, kalemin durumu ve gecikme günü aynı taksitleri gecikmiş sayar', () => {
    const say = (gecikmisMi: (t: (typeof TAKSITLER)[number], i: number) => boolean) => TAKSITLER.filter(gecikmisMi).map((t) => t[3])
    expect(say(([, , due_date, remaining_eur_cents]) => taksitDurumu({ due_date, remaining_eur_cents }, bugun).tur === 'gecikti').sort((x, y) => x - y)).toEqual(sayilan)
    expect(say((t, i) => kalemDurumu(kalem(t, i), bugun) === 'gecikti').sort((x, y) => x - y)).toEqual(sayilan)
    expect(say((t, i) => gecikmeGunu(kalem(t, i), bugun) > 0).sort((x, y) => x - y)).toEqual(sayilan)
  })
})

describe('kalanı EKSİ yazılmış taksit (bugün oluşmaz): gecikmişi azaltmaz', () => {
  const eksi: Array<[string, BorcTarafi, string, number]> = [
    ['a', 'VADELI', '2026-04-05', -500],
    ['a', 'VADELI', '2026-04-06', 700],
  ]
  const eksiHucreler: BakiyeHucreSatiri[] = eksi.map(([, taraf, vade, kalan]) => [0, taraf, 'KONSINYE', vade, 5000, kalan, 1, false])

  it('firma kartı, Excel, PDF, takvim hücresi ve kalem listesi eksi kalanı saymaz', () => {
    expect(firmaVadeOzeti(eksi.map(([, side, due_date, remaining_eur_cents]) => ({ side, due_date, remaining_eur_cents })), BUGUN).tum.gecikmis).toBe(700)
    expect(vadesiGecmisHaritasi(eksi.map(([firm_id, side, due_date, remaining_eur_cents]) => ({ firm_id, side, due_date, remaining_eur_cents })), BUGUN).get('a')?.toplam).toBe(700)
    expect(kalemToplami(eksi.map(kalem), BUGUN).gecikmis).toBe(700)
    expect(sutunHucresi(gunHucreleri(eksi), BUTUN_GUNLER, BUGUN)?.gecikmis).toBe(700)
    expect(gecikmeDagilimi(borcSatiri(gunHucreleri(eksi)), '2026-04-01', BUGUN).ayIci).toBe(700)
    const veri: RaporVerisi = { ...RAPOR, bakiye: { ...RAPOR.bakiye, hucreler: eksiHucreler } }
    expect(tahsilatDurumuKur(veri, BUGUN, { tur: 'kisa', sorumlu: '', ay: null }).ozet.gecikmis).toBe(700)
  })

  it('istisna: Bakiye tablosu düşer, çünkü gecikmiş orada ay sütunlarının toplamıdır', () => {
    const satir = bakiyeModeliKur({ firmalar, hucreler: eksiHucreler, kategoriler: VARSAYILAN_KATEGORILER }, BUGUN).satirlar[0]
    expect(satir.gecikmis).toBe(200)
    expect(satir.gecikmis).toBe(satir.aylar.reduce((t, a) => t + (a?.kalan ?? 0), 0))
  })
})
