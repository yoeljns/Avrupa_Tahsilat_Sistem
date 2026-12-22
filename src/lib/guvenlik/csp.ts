/**
 * csp.ts — İçerik Güvenlik Politikası (Content-Security-Policy). Saf fonksiyon.
 *
 * Her sayfa yanıtına rastgele bir "nonce" üretilir; tarayıcı yalnız bu nonce'u
 * taşıyan betikleri çalıştırır. Sayfaya bir yolla metin olarak betik sızdırılsa
 * bile (XSS) çalışmaz. Uygulama hiçbir dış kaynaktan betik, yazı tipi, görsel
 * ya da veri yüklemez — her şey kendi alan adından gelir.
 */

export function nonceUret(): string {
  const bayt = new Uint8Array(18)
  crypto.getRandomValues(bayt)
  let s = ''
  for (const b of bayt) s += String.fromCharCode(b)
  return btoa(s)
}

export interface CspSecenekleri {
  nonce: string
  /** geliştirme sunucusu (next dev) sıcak yenileme için eval kullanır */
  gelistirme: boolean
  https: boolean
}

export function cspOlustur({ nonce, gelistirme, https }: CspSecenekleri): string {
  const betik = [`'self'`, `'nonce-${nonce}'`, `'strict-dynamic'`]
  if (gelistirme) betik.push(`'unsafe-eval'`)
  const satirlar = [
    `default-src 'self'`,
    `script-src ${betik.join(' ')}`,
    // React bileşenleri satır içi stil (style="…") kullanır; betik çalıştırmaz
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data: blob:`,
    `font-src 'self' data:`,
    `connect-src 'self'`,
    `worker-src 'self' blob:`,
    `manifest-src 'self'`,
    `frame-src 'none'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
  ]
  if (https) satirlar.push('upgrade-insecure-requests')
  return satirlar.join('; ')
}
