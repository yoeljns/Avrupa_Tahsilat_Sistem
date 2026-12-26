import type { SupabaseClient } from '@supabase/supabase-js'
import { gocEksikMi } from '@/lib/gocEksik'

/**
 * alicilar.ts — Yedek e-postasını kim alır? Yedek bütün firmaların verisini taşır: kapatılmış hesap ve
 * pazarlamacı alamaz. Kural veritabanındadır (0015: rpc_yedek_alamayanlar); burada her e-postadan
 * hemen önce ve hesap kapatılırken / rolü düşerken uygulanır.
 */

/** Ayardaki alıcılardan yedeği alabilecek olanlar. Kural sorulamazsa hata verir: yanlış kişiye gitmesin. */
export async function yedekAlicilari(admin: SupabaseClient): Promise<string[]> {
  const ayar = await admin.from('gunluk_ayar').select('alicilar').single()
  if (ayar.error) throw new Error(`Yedek alıcıları okunamadı: ${ayar.error.message}`)
  const alicilar = ayar.data.alicilar as string[]
  const engel = await admin.rpc('rpc_yedek_alamayanlar', { p_adresler: alicilar })
  if (engel.error) throw new Error(`Yedek alıcıları denetlenemedi: ${engel.error.message}`)
  const alamayan = new Set(engel.data as string[])
  return alicilar.filter((a) => !alamayan.has(a))
}

/**
 * Hesabı kapatılan ya da pazarlamacı yapılan kişiyi alıcı listesinden çıkarır; yöneticiye söylenecek
 * varsa onu döndürür. Çıkarılamaması hesabın işlemini durdurmaz: o adrese yedek yine gitmez (yedekAlicilari).
 */
export async function alicidanCikar(admin: SupabaseClient, eposta: string, kim: { userId: string; email: string }, sebep: string): Promise<{ bilgi?: string; uyari?: string }> {
  const { data, error } = await admin.rpc('rpc_yedek_alicisi_cikar', { p_eposta: eposta, p_actor_id: kim.userId, p_actor_email: kim.email, p_sebep: sebep })
  if (!error) return data ? { bilgi: `${eposta} yedek e-postasının alıcılarından da çıkarıldı.` } : {}
  if (gocEksikMi('Yedek alıcısını çıkarma', error)) return {}
  console.error('[yedek] alıcı listeden çıkarılamadı:', error.message)
  return { uyari: `${eposta} yedek alıcısıysa listeden çıkarılamadı; Yönetim → Yedek ve hatırlatmalar sayfasından bakın.` }
}
