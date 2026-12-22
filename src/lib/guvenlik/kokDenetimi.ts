/**
 * kokDenetimi.ts — Durum değiştiren isteğin uygulamanın KENDİ sayfasından
 * geldiğini doğrular (CSRF savunması). Saf fonksiyon.
 *
 * Oturum çerezleri SameSite=Lax olduğundan başka sitelerden gelen POST'lara
 * zaten eklenmez; bu denetim ikinci kattır (kardeş alt alan adları, eski
 * tarayıcılar). Tarayıcılar POST/PUT/PATCH/DELETE isteklerinde Origin başlığını
 * kendileri yazar; sayfadaki betik bu başlığı değiştiremez.
 */

const GUVENLI_YONTEMLER = new Set(['GET', 'HEAD', 'OPTIONS'])

export interface KokGirdisi {
  method: string
  /** Origin başlığı (yoksa null) */
  origin: string | null
  /** Sec-Fetch-Site başlığı (yoksa null) */
  secFetchSite: string | null
  /** Host başlığı: isteğin geldiği alan adı (+ varsa port) */
  host: string | null
}

export function ayniKokIstegi(g: KokGirdisi): boolean {
  if (GUVENLI_YONTEMLER.has(g.method.toUpperCase())) return true

  if (g.origin !== null) {
    const host = (g.host ?? '').trim().toLowerCase()
    if (!host) return false
    try {
      return new URL(g.origin).host.toLowerCase() === host
    } catch {
      return false // "null" (kum havuzu, dosya) ya da bozuk değer
    }
  }
  if (g.secFetchSite !== null) {
    const s = g.secFetchSite.trim().toLowerCase()
    return s === 'same-origin' || s === 'none'
  }
  // İki başlık da yok: tarayıcı değil (komut satırı, zamanlayıcı). CSRF bir
  // tarayıcı saldırısıdır; bu istemciler kurbanın çerezini taşıyamaz.
  return true
}
