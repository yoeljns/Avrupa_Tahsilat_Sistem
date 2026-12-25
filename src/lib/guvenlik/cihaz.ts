import { createHash, randomBytes } from 'node:crypto'
import { tamYol } from '@/lib/adres'

/**
 * cihaz.ts — "Bilinen cihaz" çerezi (hesap kilitleme saldırısına karşı).
 *
 * Giriş denemesi sınırının hesap geneli ayağı (15 dakikada 20 hatalı deneme) kötüye
 * kullanılabilir: e-posta adresini bilen biri dışarıdan art arda yanlış şifre
 * deneyerek hesabın sahibini de dışarıda bırakabilir. Bunu önlemek için başarılı
 * her girişte tarayıcıya rastgele bir değer verilir; veritabanına YALNIZ özeti
 * yazılır (login_attempts.device_hash). Sonraki girişlerde bu çerezi taşıyan
 * tarayıcı, o hesabın genel kilidinden etkilenmez — yalnız kendi hataları sayılır
 * (bkz. 0011_guvenlik.sql, rpc_giris_baslat).
 *
 * Çerez kimlik DEĞİLDİR: oturum açmaz, hiçbir veriye erişim vermez; yalnız deneme
 * sınırının hangi ayağının uygulanacağını belirler. Yine de:
 *  - HttpOnly: sayfadaki betikler okuyamaz;
 *  - SameSite=Strict ve yalnız kimlik uçlarına (Path=/tahsilat/api/auth: giriş, şifre
 *    değişimi) gönderilir;
 *  - her başarılı girişte YENİLENİR (dışarıdan yerleştirilmiş bir değer kayda geçmez).
 */

export const CIHAZ_CEREZI = 'ats-cihaz'
/** Çerezin ömrü — veritabanındaki güven süresiyle aynı (90 gün) */
export const CIHAZ_OMRU_SN = 90 * 24 * 60 * 60
/** Tarayıcının gördüğü yol: çerez yolu çatıdan geçmez, öneki burada alır */
const CIHAZ_YOLU = tamYol('/api/auth')
const DESEN = /^[A-Za-z0-9_-]{32,64}$/

/** Yeni rastgele çerez değeri (256 bit, base64url). */
export function cihazUret(): string {
  return randomBytes(32).toString('base64url')
}

/** Çerez değerinin veritabanına giden özeti; değer beklenen biçimde değilse null. */
export function cihazOzeti(deger: string | null | undefined): string | null {
  return typeof deger === 'string' && DESEN.test(deger) ? createHash('sha256').update(deger).digest('hex') : null
}

export function cihazCerezSecenekleri(https: boolean): {
  httpOnly: true
  secure: boolean
  sameSite: 'strict'
  path: string
  maxAge: number
} {
  return { httpOnly: true, secure: https, sameSite: 'strict', path: CIHAZ_YOLU, maxAge: CIHAZ_OMRU_SN }
}
