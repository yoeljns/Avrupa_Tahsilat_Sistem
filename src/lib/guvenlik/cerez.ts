import type { CookieOptions } from '@supabase/ssr'
import { TEMEL_YOL } from '@/lib/adres'

/**
 * Oturum çerezleri için sertleştirilmiş seçenekler.
 *  - httpOnly: sayfadaki betikler jetonu OKUYAMAZ. Uygulamada tarayıcı tarafı
 *    Supabase istemcisi yoktur; çerezi yalnız sunucu okur.
 *  - secure: yalnız HTTPS üzerinden gönderilir (yerel http denemesinde kapalı).
 *  - sameSite=lax: başka sitelerden gelen POST isteklerine eklenmez.
 *  - path=/tahsilat: çerez yalnız bu uygulamanın adreslerine gönderilir; alan adını
 *    paylaşan diğer projelerin sunucuları oturum jetonunu hiç görmez. Çerez yolu
 *    projeleri birbirinden KORUMAZ (tarayıcı için hepsi aynı kaynaktır; birinin betiği
 *    diğerinin adresine oturumlu istek gönderebilir): alan adına yalnız güvenilen
 *    projeler konur.
 *  - Domain yazılmaz (verilmişse atılır): çerez yalnız onu veren alan adına aittir,
 *    alt alan adlarına ve üst alan adına gitmez.
 */
export function sertCerez(secenekler: CookieOptions | undefined, https: boolean): CookieOptions {
  const kalan: CookieOptions = { ...secenekler }
  delete kalan.domain
  return { ...kalan, path: TEMEL_YOL, sameSite: 'lax', httpOnly: true, secure: https }
}

/** İstek HTTPS üzerinden mi geldi? (Vercel her zaman HTTPS'tir.) */
export function httpsMi(proto: string | null | undefined): boolean {
  return process.env.VERCEL === '1' || (proto ?? '').split(',')[0].trim().toLowerCase() === 'https'
}
