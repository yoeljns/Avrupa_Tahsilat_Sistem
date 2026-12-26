import { adAnahtari } from './metin'
import { sutunlariBul, type Izgara } from './liste'

// SORUMLU LİSTESİ — Excel sayfası → ızgara (saf). Dosyayı açan parça: ./dosya.ts

/** Okunmuş sayfa. Hücre metinleri; satır ve sütun sırası Excel'dekiyle aynıdır (0 = 1. satır / A). */
export interface HamSayfa {
  ad: string
  gizli: boolean
  hucreler: string[][]
  /** birleştirilmiş alanlar (0 tabanlı, uçlar dahil) */
  birlesimler: ReadonlyArray<{ s: { r: number; c: number }; e: { r: number; c: number } }>
}

/**
 * Sayfanın ızgarası. Dikey birleştirilmiş hücrenin değeri kapsadığı satırlara yazılır ("SORUMLU" bir
 * kez yazılıp aşağı doğru birleştirilmiş listeler); yatay birleşimlere dokunulmaz.
 */
export function sayfaIzgarasi(sayfa: HamSayfa): Izgara {
  const izgara = sayfa.hucreler.map((s) => s.map((h) => h.replace(/\s+/g, ' ').trim()))
  for (const b of sayfa.birlesimler) {
    const deger = b.s.c === b.e.c ? izgara[b.s.r]?.[b.s.c] : ''
    if (!deger) continue
    for (let r = b.s.r + 1; r <= Math.min(b.e.r, izgara.length - 1); r++) {
      while (izgara[r].length <= b.s.c) izgara[r].push('')
      izgara[r][b.s.c] ||= deger
    }
  }
  while (izgara.length > 0 && izgara[izgara.length - 1].every((h) => h === '')) izgara.pop()
  return izgara
}

/** Borç tablosunun (ve uygulamanın kendi Excel'inin) sayfa adı */
const TANIDIK_SAYFA = 'VADELI BAKIYELER'

/**
 * Açılışta seçili gelecek sayfa: "Vadeli Bakiyeler"; yoksa sütun başlıkları tanınan ilk görünür
 * sayfa; o da yoksa ilk görünür sayfa. null = kullanıcı seçer: yalnız gizli sayfa var ya da
 * okunamayan (`atlanan`) bir sayfa var ve aranan liste onda olabilir.
 */
export function varsayilanSayfa(sayfalar: readonly HamSayfa[], atlanan: readonly string[]): HamSayfa | null {
  const gorunur = sayfalar.filter((s) => !s.gizli)
  const tanidik = gorunur.find((s) => adAnahtari(s.ad) === TANIDIK_SAYFA)
  if (tanidik || atlanan.length > 0) return tanidik ?? null
  const taninan = (s: HamSayfa) => (sutunlariBul(sayfaIzgarasi(s), () => false)?.baslik ?? -1) >= 0
  return gorunur.find(taninan) ?? gorunur[0] ?? null
}
