import { createServerClient } from '@supabase/ssr'
import { cookies, headers } from 'next/headers'
import { supabaseAnonKey, supabaseUrl } from '@/lib/env'
import { httpsMi, sertCerez } from '@/lib/guvenlik/cerez'

/**
 * Oturum çerezlerine bağlı Supabase istemcisi (server component / route handler).
 * Server component bağlamında çerez YAZILAMAZ; oturum yenileme middleware'de yapılır.
 * Yazılan her oturum çerezi HttpOnly'dir (bkz. guvenlik/cerez.ts).
 */
export async function createServerSupabase() {
  const cookieStore = await cookies()
  const https = httpsMi((await headers()).get('x-forwarded-proto'))
  return createServerClient(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, sertCerez(options, https))
          }
        } catch {
          // Server component içinden çağrıldıysa yazma yok sayılır (middleware halleder).
        }
      },
    },
  })
}
