import { CANLI_KOK, ESKI_ALAN, TEMEL_YOL } from '@/lib/adres'

/**
 * genelKok.ts — İsteğin geldiği yayının GENEL kökü (kullanıcının adres çubuğundaki
 * şema + alan adı; ör. "https://www.dayson.tech"). Saf fonksiyon.
 *
 * Neden gerekir: uygulama alan adının sahibi değildir. Alan adı sipariş projesine
 * bağlıdır; o proje "/tahsilat" altındaki istekleri bu yayına aktarır. Aktarılan
 * istekte Host başlığı bu yayının kendi vercel.app adı olabilir. İki karar bu yüzden
 * Host'a bırakılamaz:
 *  - giriş sayfasına yönlendirme (ara katman): Host'a göre kurulsaydı kullanıcı
 *    vercel.app adresine düşerdi;
 *  - köken denetimi: tarayıcının yazdığı Origin genel adrestir, Host ile aynı olmaz.
 *
 * Sonuç null ise yayının genel adresi yoktur (önizleme yayını, yerel çalışma): her şey
 * isteğin kendi adresiyle yürür.
 *
 *  1. APP_URL tanımlıysa odur. Biçimi "https://alan-adi/tahsilat" olmalıdır; başka bir
 *     yol ya da bozuk bir değer YOK SAYILIR (yanlış ayar girişi kilitlemesin).
 *  2. Canlı yayın (VERCEL_ENV=production) ya da canlı adlardan biriyle gelen istek →
 *     CANLI_KOK. Ad denetimi ikinci güvencedir: sistem değişkeni yayına verilmemiş olsa da
 *     canlı adresler doğru davranır. Vercel'de Host uydurulamaz: istek ancak o ad bu
 *     yayına bağlıysa buraya ulaşır.
 */

export interface YayinOrtami {
  APP_URL?: string
  VERCEL_ENV?: string
}

const CANLI_ALANLAR = new Set([new URL(CANLI_KOK).host, ESKI_ALAN])

/** APP_URL değerinden kök; değer boş, bozuk ya da yolu TEMEL_YOL değilse null. */
export function appUrlKoku(deger: string | null | undefined): string | null {
  const ham = (deger ?? '').trim()
  if (!ham) return null
  try {
    const u = new URL(ham)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (u.username || u.password || u.search || u.hash) return null
    if (u.pathname.replace(/\/+$/, '') !== TEMEL_YOL) return null
    return u.origin
  } catch {
    return null
  }
}

export function genelKok(
  host: string | null | undefined,
  // Değişken adları AÇIK yazılır: ara katman derlenirken yalnız böyle okunan adlar yerine konur
  ortam: YayinOrtami = { APP_URL: process.env.APP_URL, VERCEL_ENV: process.env.VERCEL_ENV },
): string | null {
  const acik = appUrlKoku(ortam.APP_URL)
  if (acik) return acik
  if (ortam.VERCEL_ENV === 'production') return CANLI_KOK
  return CANLI_ALANLAR.has((host ?? '').trim().toLowerCase()) ? CANLI_KOK : null
}
