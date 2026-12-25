/**
 * kokDenetimi.ts — Durum değiştiren isteğin uygulamanın KENDİ sayfasından
 * geldiğini doğrular (CSRF savunması). Saf fonksiyon.
 *
 * Oturum çerezleri SameSite=Lax olduğundan başka sitelerden gelen POST'lara
 * zaten eklenmez; bu denetim ikinci kattır (kardeş alt alan adları, eski
 * tarayıcılar). Tarayıcılar POST/PUT/PATCH/DELETE isteklerinde Origin başlığını
 * kendileri yazar; sayfadaki betik bu başlığı değiştiremez.
 *
 * "Kendi sayfası" iki biçimde tanınır:
 *  - Origin'in alan adı isteğin Host başlığıyla aynıdır (uygulamaya doğrudan gelen istek);
 *  - Origin, yayının GENEL köklerinden biridir (`ekKokler`). Uygulama alan adının
 *    sahibi değildir: genel adresten gelen istek bu yayına aktarılır ve Host bu yayının
 *    kendi adı olabilir (bkz. guvenlik/genelKok.ts). Genel kök şema ve kapısıyla
 *    birlikte TAM eşleşmelidir.
 * Genel adres başka projelerle paylaşılır (her biri kendi ilk yolunun altında).
 * Tarayıcı için hepsi AYNI kaynaktır: bu denetim onları birbirinden ayırmaz, ayıramaz.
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
  /** Yayının genel kökleri ("https://www.dayson.tech"); yoksa boş */
  ekKokler?: readonly string[]
}

export function ayniKokIstegi(g: KokGirdisi): boolean {
  if (GUVENLI_YONTEMLER.has(g.method.toUpperCase())) return true

  if (g.origin !== null) {
    let koken: URL
    try {
      koken = new URL(g.origin)
    } catch {
      return false // "null" (kum havuzu, dosya) ya da bozuk değer
    }
    // URL.origin küçük harflidir ve varsayılan kapıyı (443 / 80) yazmaz
    if ((g.ekKokler ?? []).some((k) => k !== '' && k === koken.origin)) return true
    const host = (g.host ?? '').trim().toLowerCase()
    return host !== '' && koken.host.toLowerCase() === host
  }
  if (g.secFetchSite !== null) {
    const s = g.secFetchSite.trim().toLowerCase()
    return s === 'same-origin' || s === 'none'
  }
  // İki başlık da yok: tarayıcı değil (komut satırı, zamanlayıcı). CSRF bir
  // tarayıcı saldırısıdır; bu istemciler kurbanın çerezini taşıyamaz.
  return true
}
