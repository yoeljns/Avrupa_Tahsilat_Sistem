import type { HucreBicimi, PlanDegeri, PlanHucresi, SayfaPlani } from '@/lib/bakiye/sayfaPlani'
import { sutunHarfi } from '@/lib/bakiye/sayfaPlani'
import { hucreYazisi } from './hucreYazisi'

/**
 * odemeKitabi.ts — "Gelen ödemeler" yedeği: ödeme aracının yedeğiyle aynı biçim (PEŞİN ve VADELİ
 * sayfaları, aynı 26 başlık). Saf işlev; dosyaya yazma: exceljsYaz.kitapYaz.
 *
 * KURAL: bu dosya İçe Aktarım'a yeniden verildiğinde "0 yeni, 0 güncellenen" çıkmalıdır
 * (yedekVeri.int.test.ts). Bu yüzden DOSYADAN GELEN değerler yazılır: yönetimin elle girdiği EUR
 * değil DÖVİZ EURO, düzeltilmiş firma kodu değil FİRMA KODU. Uygulamada elle girilenler "tam veri"
 * dosyasındadır.
 */

/** payments satırının yazılan sütunları (rpc_yedek_verisi) */
export interface YedekOdemesi {
  islem_kodu: string
  sheet_side: string
  firm_id: string
  islem_tarihi: string | null
  firma_raw: string
  firma_kodu_raw: string
  gelen_tl: number | null
  doviz_eur_cents: number | null
  kur: number | null
  toplam_tl: number | null
  fark: number | null
  odeme_sekli: string | null
  aciklama: string | null
  alacakli_durumu: string | null
  alacakli_tl: number | null
  alacakli_eur_cents: number | null
  alacakli_islemi: string | null
  kdv15_durumu: string | null
  kdv_fatura_referansi: string | null
  kdv_fatura_toplami_eur_cents: number | null
  kdv15_on_odeme_eur_cents: number | null
  kdv_kalan_borc_eur_cents: number | null
  kdv_taksit_sayisi: string | null
  kdv_taksit_basi_eur_cents: number | null
  kayit_durumu: string | null
  eksik_alanlar: string | null
  isleyen: string | null
  islem_zamani_raw: string | null
}

const TARIH = 'dd/mm/yyyy'
const ZAMAN = 'dd/mm/yyyy hh:mm'
const TUTAR = '#,##0.00'
const KUR = '0.0000'

/**
 * İçe aktarma, dosyadaki saati "UTC" diye etiketleyerek saklar (engine/dates.ts:
 * excelSerialToTimestamp); aynı sayıya geri dönmek için de UTC okunur.
 */
export function excelAni(iso: string | null): number | null {
  if (!iso) return null
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : ms / 86_400_000 + 25_569
}

const euro = (kurus: number | null): number | null => (kurus === null ? null : kurus / 100)

/** Ödeme aracı zamanı tarih hücresine yazar; içe aktarma onu hücredeki sayının yazısı olarak saklar ('46013.6048') */
export const kayitZamani = (ham: string | null): string | number | null => (ham && /^\d{5}(\.\d+)?$/.test(ham) ? Number(ham) : ham)

/** Başlık, genişlik, sayı biçimi, değer — sıra ödeme aracının yedeğindeki sıradır. */
export const ODEME_SUTUNLARI: ReadonlyArray<{ baslik: string; genislik: number; bicim?: string; deger: (o: YedekOdemesi, firmaKodu: string) => string | number | null }> = [
  { baslik: 'İŞLEM KODU', genislik: 18, deger: (o) => o.islem_kodu },
  { baslik: 'İŞLEM TARİHİ', genislik: 13, bicim: TARIH, deger: (o) => excelAni(o.islem_tarihi) },
  { baslik: 'FİRMA', genislik: 38, deger: (o) => o.firma_raw },
  { baslik: 'FİRMA KODU', genislik: 12, deger: (o, firmaKodu) => o.firma_kodu_raw || firmaKodu },
  { baslik: 'GELEN TL', genislik: 15, bicim: TUTAR, deger: (o) => o.gelen_tl },
  { baslik: 'DÖVİZ EURO', genislik: 13, bicim: TUTAR, deger: (o) => euro(o.doviz_eur_cents) },
  { baslik: 'KUR', genislik: 9, bicim: KUR, deger: (o) => o.kur },
  { baslik: 'TOPLAM TL', genislik: 15, bicim: TUTAR, deger: (o) => o.toplam_tl },
  { baslik: 'FARK', genislik: 12, bicim: TUTAR, deger: (o) => o.fark },
  { baslik: 'ÖDEME ŞEKLİ', genislik: 16, deger: (o) => o.odeme_sekli },
  { baslik: 'AÇIKLAMA', genislik: 32, deger: (o) => o.aciklama },
  { baslik: 'ALACAKLI DURUMU', genislik: 16, deger: (o) => o.alacakli_durumu },
  { baslik: 'ALACAKLI TL', genislik: 14, bicim: TUTAR, deger: (o) => o.alacakli_tl },
  { baslik: 'ALACAKLI EURO', genislik: 14, bicim: TUTAR, deger: (o) => euro(o.alacakli_eur_cents) },
  { baslik: 'ALACAKLI İŞLEMİ', genislik: 18, deger: (o) => o.alacakli_islemi },
  { baslik: 'KDV 1/5 DURUMU', genislik: 15, deger: (o) => o.kdv15_durumu },
  { baslik: 'KDV FATURA REFERANSI', genislik: 21, deger: (o) => o.kdv_fatura_referansi },
  { baslik: 'KDV FATURA TOPLAMI EURO', genislik: 24, bicim: TUTAR, deger: (o) => euro(o.kdv_fatura_toplami_eur_cents) },
  { baslik: 'KDV 1/5 ÖN ÖDEME EURO', genislik: 23, bicim: TUTAR, deger: (o) => euro(o.kdv15_on_odeme_eur_cents) },
  { baslik: 'KDV KALAN BORÇ EURO', genislik: 21, bicim: TUTAR, deger: (o) => euro(o.kdv_kalan_borc_eur_cents) },
  { baslik: 'KDV TAKSİT SAYISI', genislik: 17, deger: (o) => o.kdv_taksit_sayisi },
  { baslik: 'KDV TAKSİT BAŞI EURO', genislik: 21, bicim: TUTAR, deger: (o) => euro(o.kdv_taksit_basi_eur_cents) },
  { baslik: 'KAYIT DURUMU', genislik: 16, deger: (o) => o.kayit_durumu },
  { baslik: 'EKSİK ALANLAR', genislik: 20, deger: (o) => o.eksik_alanlar },
  { baslik: 'İŞLEYEN', genislik: 16, deger: (o) => o.isleyen },
  { baslik: 'İŞLEM ZAMANI', genislik: 20, bicim: ZAMAN, deger: (o) => kayitZamani(o.islem_zamani_raw) },
]

const BASLIK_BICIMI: HucreBicimi = { kalin: true, dolgu: 'D9E1F2', yatay: 'center', dikey: 'middle', sar: true }

function sayfa(ad: string, odemeler: readonly YedekOdemesi[], firmaKodlari: ReadonlyMap<string, string>): SayfaPlani {
  const hucre = (deger: PlanDegeri, bicim: HucreBicimi): PlanHucresi | null => (deger === null || deger === '' ? null : { deger: typeof deger === 'string' ? hucreYazisi(deger) : deger, bicim })
  return {
    ad,
    yaziBoyu: 10,
    hucreler: [
      ODEME_SUTUNLARI.map((s) => ({ deger: s.baslik, bicim: BASLIK_BICIMI })),
      ...odemeler.map((o) => ODEME_SUTUNLARI.map((s) => hucre(s.deger(o, firmaKodlari.get(o.firm_id) ?? ''), s.bicim ? { sayiBicimi: s.bicim } : {}))),
    ],
    satirYukseklikleri: [30],
    sutunlar: ODEME_SUTUNLARI.map((s) => ({ genislik: s.genislik })),
    birlesimler: [],
    dondur: { sutun: 1, satir: 1 },
    suzgec: `A1:${sutunHarfi(ODEME_SUTUNLARI.length)}1`,
    yazdirma: { yatay: true, baslikSatirlari: '1:1' },
  }
}

/** PEŞİN ve VADELİ sayfaları; satırlar işlem tarihine, sonra işlem koduna göre. */
export function odemeKitabiPlanlari(odemeler: readonly YedekOdemesi[], firmaKodlari: ReadonlyMap<string, string>): SayfaPlani[] {
  const sirali = [...odemeler].sort((a, b) => (a.islem_tarihi ?? '').localeCompare(b.islem_tarihi ?? '') || a.islem_kodu.localeCompare(b.islem_kodu))
  return [
    sayfa('PEŞİN', sirali.filter((o) => o.sheet_side === 'PESIN'), firmaKodlari),
    sayfa('VADELİ', sirali.filter((o) => o.sheet_side !== 'PESIN'), firmaKodlari),
  ]
}
