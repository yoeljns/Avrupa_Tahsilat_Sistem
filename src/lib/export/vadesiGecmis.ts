import { c2e, type CellValue } from '@/lib/export/xlsxUtil'
import { trDate } from '@/lib/format'

// Firma başına BUGÜNE göre vadesi geçmiş kalan — ekranlarla aynı tanım (Pano "Vadesi Geçmiş",
// firma listesi, firma kartı, Borçlar): kalan > 0 ∧ vade < bugün. Konsinye (VADELİ) ve Peşin tarafı
// BİRLİKTE sayılır; iki tarafın payı ayrıca tutulur (toplam = vadeli + pesin).
// Excel'deki bakiye tablosu eskiden son tam hesabın tarihine göre yazılıyordu.
// Kullanan: Borç Raporu (api/export/borclar) → "Bakiyeler ve Alacaklar" sayfası; sayfanın sütun düzeni de
// burada kurulur (bakiyeSayfasi): sınanabilmesi için saf bir .ts modülünde durması gerekir.
// "Vadeli Bakiyeler" çalışma kitabı ayrıdır; karar gereği yalnız Konsinye tarafını gösterir ve bu modülü kullanmaz.

export interface VadeSatiri {
  firm_id: string
  /** 'PESIN' | 'VADELI' (veritabanı kısıtı); PESIN dışındaki her değer Konsinye payına yazılır */
  side: string
  due_date: string
  remaining_eur_cents: number
}

/** Bir firmanın vadesi geçmiş kalanı (kuruş) */
export interface VadesiGecmis {
  /** iki taraf birlikte (= vadeli + pesin) */
  toplam: number
  /** Konsinye (VADELİ) tarafının payı */
  vadeli: number
  /** Peşin tarafının payı */
  pesin: number
}

/** Vadesi geçmişi olan firmalar; gecikmişi olmayan firma haritada yer almaz. */
export function vadesiGecmisHaritasi(satirlar: readonly VadeSatiri[], bugun: string): Map<string, VadesiGecmis> {
  const harita = new Map<string, VadesiGecmis>()
  for (const r of satirlar) {
    if (r.remaining_eur_cents <= 0 || r.due_date >= bugun) continue
    let f = harita.get(r.firm_id)
    if (!f) harita.set(r.firm_id, (f = { toplam: 0, vadeli: 0, pesin: 0 }))
    f.toplam += r.remaining_eur_cents
    if (r.side === 'PESIN') f.pesin += r.remaining_eur_cents
    else f.vadeli += r.remaining_eur_cents
  }
  return harita
}

/** Bir firmanın son hesaptaki bakiyesi (firm_balances satırı; kuruş) */
export interface BakiyeSatiri {
  firm_id: string
  pesin_open_eur_cents: number
  vadeli_open_eur_cents: number
  credit_eur_cents: number
  total_debt_eur_cents: number
  total_paid_eur_cents: number
}

export interface BakiyeSayfasi {
  /** başlık satırı, ardından firma koduna göre sıralı firmalar (tutarlar avro) */
  satirlar: CellValue[][]
  /** sütun genişlikleri (karakter), satirlar ile aynı sırada */
  genislikler: number[]
}

/**
 * Borç Raporu → "Bakiyeler ve Alacaklar" sayfası: açık borcu ya da alacağı olan her firma bir satır.
 * "Vadesi Geçmiş" BUGÜNE göredir ve iki tarafı birlikte sayar; hemen ardındaki iki sütun aynı rakamın
 * Konsinye ve Peşin payıdır (E = F + G). Üç başlık da "Vadesi Geçmiş" ile başladığı için bu sütunlar
 * başlığın tamamı görünecek genişliktedir; dar kalsalar birbirinden ayırt edilemezlerdi.
 * Sayfada toplam satırı ve dondurulmuş bölme yoktur; sayı biçimini aoaSheet her sayı hücresine uygular.
 */
export function bakiyeSayfasi(
  bakiyeler: readonly BakiyeSatiri[],
  firmalar: ReadonlyMap<string, { code_norm: string; name: string }>,
  taksitler: readonly VadeSatiri[],
  bugun: string,
): BakiyeSayfasi {
  const gecmis = vadesiGecmisHaritasi(taksitler, bugun)
  const baslik: CellValue[] = [
    'Firma Kodu',
    'Firma',
    'Peşin Açık €',
    'Konsinye Açık €',
    `Vadesi Geçmiş € (${trDate(bugun)})`,
    'Vadesi Geçmiş Konsinye €',
    'Vadesi Geçmiş Peşin €',
    'Alacak €',
    'Toplam Borç €',
    'Toplam Ödeme €',
  ]
  const firmaSatirlari = bakiyeler
    .filter((b) => b.credit_eur_cents > 0 || b.pesin_open_eur_cents > 0 || b.vadeli_open_eur_cents > 0)
    .map((b): CellValue[] => {
      const f = firmalar.get(b.firm_id)
      const g = gecmis.get(b.firm_id)
      return [
        f?.code_norm ?? '',
        f?.name ?? '',
        c2e(b.pesin_open_eur_cents),
        c2e(b.vadeli_open_eur_cents),
        c2e(g?.toplam ?? 0),
        c2e(g?.vadeli ?? 0),
        c2e(g?.pesin ?? 0),
        c2e(b.credit_eur_cents),
        c2e(b.total_debt_eur_cents),
        c2e(b.total_paid_eur_cents),
      ]
    })
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  return { satirlar: [baslik, ...firmaSatirlari], genislikler: [10, 34, 12, 14, 28, 24, 21, 12, 13, 14] }
}
