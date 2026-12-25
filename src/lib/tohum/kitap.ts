import * as XLSX from 'xlsx'
import type { Hucre, TohumVerisi } from './uret'

/**
 * kitap.ts — Uydurma veriyi, içe aktarma ekranlarının beklediği üç Excel dosyasına
 * çevirir (bellekte). Yükleyici bu dosyaları gerçek ayrıştırıcılara verir; aynı
 * dosyalar test ortamında içe aktarma ekranlarını elle denemek için de kullanılabilir.
 */

export interface TohumKitaplari {
  /** Bayi listesi — sayfa 'Bayiler' */
  bayiler: Buffer
  /** İrsaliye dökümü — sayfa 'Sayfa1' */
  irsaliyeler: Buffer
  /** Ödeme kitabı — sayfalar 'PEŞİN' ve 'VADELİ' */
  odemeler: Buffer
}

function kitap(sayfalar: Array<[ad: string, satirlar: Hucre[][]]>): Buffer {
  const wb = XLSX.utils.book_new()
  for (const [ad, satirlar] of sayfalar) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(satirlar), ad)
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
}

export function tohumKitaplari(v: TohumVerisi): TohumKitaplari {
  return {
    bayiler: kitap([['Bayiler', v.bayiler]]),
    irsaliyeler: kitap([['Sayfa1', v.irsaliyeler]]),
    odemeler: kitap([
      ['PEŞİN', v.odemeler.pesin],
      ['VADELİ', v.odemeler.vadeli],
    ]),
  }
}
