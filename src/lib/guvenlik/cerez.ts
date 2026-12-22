import type { CookieOptions } from '@supabase/ssr'

/**
 * Oturum çerezleri için sertleştirilmiş seçenekler.
 *  - httpOnly: sayfadaki betikler jetonu OKUYAMAZ. Uygulamada tarayıcı tarafı
 *    Supabase istemcisi yoktur; çerezi yalnız sunucu okur.
 *  - secure: yalnız HTTPS üzerinden gönderilir (yerel http denemesinde kapalı).
 *  - sameSite=lax: başka sitelerden gelen POST isteklerine eklenmez.
 */
export function sertCerez(secenekler: CookieOptions | undefined, https: boolean): CookieOptions {
  return { ...secenekler, path: '/', sameSite: 'lax', httpOnly: true, secure: https }
}

/** İstek HTTPS üzerinden mi geldi? (Vercel her zaman HTTPS'tir.) */
export function httpsMi(proto: string | null | undefined): boolean {
  return process.env.VERCEL === '1' || (proto ?? '').split(',')[0].trim().toLowerCase() === 'https'
}
