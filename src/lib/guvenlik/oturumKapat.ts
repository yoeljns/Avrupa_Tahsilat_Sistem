import type { SupabaseClient } from '@supabase/supabase-js'

/** Yeniden denemeler arasındaki bekleme (ms): 0, 120, 240 */
const ARALIK_MS = 120
const DENEME = 3

function bekle(ms: number): Promise<void> {
  return new Promise((coz) => setTimeout(coz, ms))
}

/**
 * Servis rolüyle çağrılan, oturum kapatan bir veritabanı işlevini çalıştırır; GEÇİCİ
 * hatalarda (kimlik sunucusunun kendi işlemleriyle kilit çakışması, anlık bağlantı
 * sorunu) birkaç kez yeniden dener. İşlevler idempotenttir: yinelemek zararsızdır.
 * Dönen değer: işlevin sonucu; hiçbir denemede başarılamadıysa `hata` dolu döner.
 */
export async function kapatmaCagrisi<T>(admin: SupabaseClient, islev: string, girdi: Record<string, unknown>): Promise<{ veri: T | null; hata: string | null }> {
  let son = 'bilinmeyen hata'
  for (let tur = 0; tur < DENEME; tur++) {
    if (tur > 0) await bekle(ARALIK_MS * tur)
    try {
      const { data, error } = await admin.rpc(islev, girdi)
      if (!error) return { veri: (data ?? null) as T | null, hata: null }
      son = error.message
    } catch (e) {
      son = e instanceof Error ? e.message : String(e)
    }
  }
  return { veri: null, hata: son }
}

/**
 * Kullanıcının BÜTÜN oturumlarını hemen kapatır (rpc_oturumlari_kapat): kimlik
 * sunucusundaki oturum satırları silinir, o ana dek verilmiş erişim jetonları geçersiz olur.
 * Dönen değer: başarı (hata günlüğe yazılır).
 */
export async function oturumlariKapat(admin: SupabaseClient, userId: string, etiket: string): Promise<boolean> {
  const { hata } = await kapatmaCagrisi<number>(admin, 'rpc_oturumlari_kapat', { p_user_id: userId })
  if (hata) console.error(`[${etiket}] oturumlar kapatılamadı:`, hata)
  return !hata
}
