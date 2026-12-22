/**
 * sifreKurali.ts — Yeni şifre kuralları. Saf fonksiyon: hem tarayıcıda (anında
 * uyarı) hem sunucuda (asıl denetim) aynı kod çalışır.
 */

export const SIFRE_EN_AZ = 10
/** bcrypt yalnız ilk 72 baytı kullanır; daha uzunu sessizce kırpılmasın diye reddedilir */
export const SIFRE_EN_COK_BAYT = 72

/** Yöneticinin verdiği geçici şifrenin biçimi (Tahsilat-XXXX-XXXX) */
export const GECICI_SIFRE_DESENI = /^tahsilat-[a-z0-9]{4}-[a-z0-9]{4}$/i

export const SIFRE_KURALLARI = [
  `En az ${SIFRE_EN_AZ} karakter`,
  'En az bir harf ve bir rakam',
  'E-posta adınızı, şirket adını ya da “şifre”, “parola” gibi tahmin edilebilir sözcükleri içermemeli',
] as const

/** Harfleri dışında bir şey kalmayınca tahmini çok kolay olan kökler ("Avrupa2026!", "Sifre12345") */
const ZAYIF_KOKLER = new Set([
  'avrupa', 'avrupagroup', 'avrupagrup', 'avrupatahsilat', 'tahsilat', 'tahsilatsistemi', 'konsinye',
  'sifre', 'şifre', 'sifrem', 'şifrem', 'parola', 'parolam', 'password', 'passw', 'pass', 'qwerty', 'qwertyuiop', 'asdfgh',
  'asdfghjkl', 'admin', 'administrator', 'yonetici', 'yönetici', 'welcome', 'letmein', 'iloveyou', 'istanbul', 'ankara',
  'galatasaray', 'fenerbahce', 'fenerbahçe', 'besiktas', 'beşiktaş', 'trabzonspor', 'turkiye', 'türkiye', 'merhaba',
  'abc', 'abcd', 'abcde', 'abcdef', 'qwe', 'qweasd', 'qazwsx', 'zaq', 'test', 'deneme', 'a', 'aa', 'aaa', 'q', 'w',
])

function kucuk(s: string): string {
  return s.toLocaleLowerCase('tr')
}

/**
 * Şifre kurallara uyuyorsa null, uymuyorsa kullanıcıya gösterilecek Türkçe açıklama.
 * `email`: hesabın e-postası (şifre e-posta adını içeremez).
 */
export function sifreDenetle(sifre: string, baglam: { email?: string | null } = {}): string | null {
  if (sifre.length < SIFRE_EN_AZ) return `Şifre en az ${SIFRE_EN_AZ} karakter olmalı.`
  if (new TextEncoder().encode(sifre).length > SIFRE_EN_COK_BAYT) return 'Şifre çok uzun (en fazla 72 karakter).'
  if (sifre !== sifre.trim()) return 'Şifre boşlukla başlayamaz ya da bitemez.'
  // Geçici şifre biçimi öbür kurallardan ÖNCE denetlenir: rastgele kısmında hiç rakam
  // olmayan geçici şifre de (Tahsilat-ABCD-EFGH) doğru açıklamayla reddedilsin.
  if (GECICI_SIFRE_DESENI.test(sifre)) return 'Geçici şifre biçiminde bir şifre seçilemez; kendinize özel bir şifre belirleyin.'
  if (!/\p{L}/u.test(sifre) || !/\p{Nd}/u.test(sifre)) return 'Şifrede en az bir harf ve bir rakam bulunmalı.'
  if (new Set(sifre).size < 5) return 'Şifre çok az farklı karakter içeriyor.'

  const k = kucuk(sifre)
  const yerel = kucuk((baglam.email ?? '').split('@')[0] ?? '').trim()
  if (yerel.length >= 3 && k.includes(yerel)) return 'Şifre e-posta adınızı içermemeli.'

  // "sözcük + rakam/işaret" kalıbı: harfler tek başına tahmin edilebilir bir kökse reddet
  const harfler = k.replace(/[^\p{L}]/gu, '')
  if (ZAYIF_KOKLER.has(harfler)) return 'Bu şifre kolay tahmin edilir; başka bir şifre seçin.'
  // klavye/sayı dizileri: rakamlar çıkarılınca geriye kalan da zayıfsa ("1q2w3e4r5t")
  if (/^(?:0?123456789|1234567890|9876543210|0987654321)/.test(k) && harfler.length <= 2) {
    return 'Bu şifre kolay tahmin edilir; başka bir şifre seçin.'
  }
  if (/^(?:1q2w3e4r|q1w2e3r4|1qaz2wsx|zaq12wsx)/.test(k)) return 'Bu şifre kolay tahmin edilir; başka bir şifre seçin.'
  return null
}
