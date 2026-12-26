import type { WorkSheet } from 'xlsx'
import type { HamSayfa } from './kitap'
import { EN_COK_SATIR } from './liste'

// SORUMLU LİSTESİ — Excel dosyasını TARAYICIDA açar. Dosya sunucuya gönderilmez; makro
// çalıştırılmaz (yalnız hücre değerleri okunur, formüllerin dosyada kayıtlı son sonucu alınır).
// SheetJS büyük bir kütüphanedir: yalnız dosya seçilince, ayrı parça olarak yüklenir.

export const EN_COK_DOSYA_MB = 15
/** Bundan sağdaki sütunlar okunmaz (borç tablosu 58 sütundur) */
const EN_COK_SUTUN = 100

export const OKUNAMADI = 'Dosya okunamadı: bozuk ya da desteklenmeyen biçimde. Excel’de açıp .xlsx olarak yeniden kaydedin.'

/** `atlanan`: satır sınırını aştığı için okunmayan sayfaların adları (ekranda yazar) */
export type DosyaSonucu = { ok: true; sayfalar: HamSayfa[]; atlanan: string[] } | { ok: false; ileti: string }

const ZIP = [0x50, 0x4b, 0x03, 0x04]
/** Eski .xls ve şifreli .xlsx aynı kapla (OLE) başlar */
const OLE = [0xd0, 0xcf, 0x11, 0xe0]

const baslar = (veri: Uint8Array, imza: readonly number[]): boolean => imza.every((b, i) => veri[i] === b)

/** Dosyanın içeriğine bakar, uzantısına değil. null: açılabilir */
export function dosyaRedNedeni(veri: Uint8Array): string | null {
  if (veri.length === 0) return 'Dosya boş.'
  if (veri.length > EN_COK_DOSYA_MB * 1024 * 1024) return `Dosya ${EN_COK_DOSYA_MB} MB sınırını aşıyor.`
  if (baslar(veri, OLE)) return 'Dosya şifreli ya da eski biçimde (.xls). Excel’de açıp şifresiz olarak .xlsx biçiminde kaydedin ve yeniden seçin.'
  if (!baslar(veri, ZIP)) return 'Bu bir Excel dosyası değil. .xlsx ya da .xlsm dosyası seçin.'
  return null
}

function sayfaHucreleri(sayfa: WorkSheet, cozAdres: (adres: string) => { r: number; c: number }): string[][] {
  // Yalnız DOLU hücreler gezilir: biçimi 1 milyonuncu satıra uzatılmış boş sayfalar da hızlı açılır
  const seyrek: string[][] = []
  for (const [adres, hucre] of Object.entries(sayfa)) {
    if (adres.startsWith('!')) continue
    const metin = String(hucre?.w ?? hucre?.v ?? '').trim()
    if (!metin) continue
    const { r, c } = cozAdres(adres)
    if (c < EN_COK_SUTUN) (seyrek[r] ??= [])[c] = metin
  }
  return Array.from(seyrek, (s) => Array.from(s ?? [], (h) => h ?? ''))
}

export async function dosyaOku(veri: ArrayBuffer): Promise<DosyaSonucu> {
  const ret = dosyaRedNedeni(new Uint8Array(veri))
  if (ret) return { ok: false, ileti: ret }
  try {
    const XLSX = await import('xlsx')
    const kitap = XLSX.read(veri, { type: 'array', cellFormula: false, cellHTML: false })
    const sayfalar = kitap.SheetNames.map((ad, i): HamSayfa => {
      const sayfa = kitap.Sheets[ad]
      return {
        ad,
        gizli: (kitap.Workbook?.Sheets?.[i]?.Hidden ?? 0) !== 0,
        hucreler: sayfaHucreleri(sayfa, XLSX.utils.decode_cell),
        birlesimler: sayfa['!merges'] ?? [],
      }
    }).filter((s) => s.hucreler.length > 0)
    if (sayfalar.length === 0) return { ok: false, ileti: 'Dosyada dolu sayfa yok.' }
    const uzun = (s: HamSayfa) => s.hucreler.length > EN_COK_SATIR
    if (sayfalar.every(uzun)) return { ok: false, ileti: `Sayfada ${EN_COK_SATIR.toLocaleString('tr-TR')} satırdan çok veri var. Doğru dosyayı seçtiğinizden emin olun.` }
    return { ok: true, sayfalar: sayfalar.filter((s) => !uzun(s)), atlanan: sayfalar.filter(uzun).map((s) => s.ad) }
  } catch {
    return { ok: false, ileti: OKUNAMADI }
  }
}
