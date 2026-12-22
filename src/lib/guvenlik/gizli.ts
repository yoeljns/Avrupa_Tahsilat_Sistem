import { createHash, timingSafeEqual } from 'node:crypto'

/**
 * İki gizli değeri SABİT sürede karşılaştırır. Düz `===` ilk farklı karakterde
 * durur; yanıt süresinden doğru ön ek tahmin edilebilir. Önce özet alınır ki
 * uzunluk farkı da süreye yansımasın.
 */
export function gizliEsit(gelen: string | null | undefined, beklenen: string | null | undefined): boolean {
  if (!gelen || !beklenen) return false
  const a = createHash('sha256').update(gelen).digest()
  const b = createHash('sha256').update(beklenen).digest()
  return timingSafeEqual(a, b)
}
