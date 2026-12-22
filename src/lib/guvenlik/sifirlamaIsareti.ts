import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * ŞİFRE SIFIRLAMA İŞARETİ
 *
 * Yönetici bir hesap açtığında ya da şifresini sıfırladığında verdiği geçici şifrenin
 * YAVAŞ ÖZETİ (scrypt; şifrenin kendisi değil) `password_resets` tablosuna yazılır ve
 * hesap "şifre değiştirmeli" işaretlenir. İşaret durdukça:
 *   - hesap hiçbir veri göremez (veritabanı kuralı),
 *   - giriş ve şifre değişimi yalnız O geçici şifreyle yapılabilir.
 *
 * Neden gerekli: şifreyi kimlik sunucusu yazar ve orada son yazan kazanır. Sıfırlamayla
 * aynı anda süren bir "şifremi değiştir" isteği geçici şifreyi ezebilir; eski şifreyi
 * bilen biri bunu bilerek deneyebilir. İşaret sayesinde böyle bir durumda bile hesabı
 * yalnız geçici şifreyi bilen kişi yeniden kullanılır hale getirebilir (zamanlamadan
 * bağımsız). Ayrıntı: supabase/migrations/0011_guvenlik.sql, 7b.
 */

// scrypt: N=2^14, r=8, p=1 → ~16 MB bellek, on milisaniyeler. Geçici şifre 40 bit
// rastgelelik taşır; özet sızsa bile kaba kuvvetle çözmek pratik değildir.
const N = 16384
const R = 8
const P = 1
const TUZ_BOYU = 16
const OZET_BOYU = 32
const SURUM = 's1'

function turet(sifre: string, tuz: Buffer): Promise<Buffer> {
  return new Promise((coz, reddet) => {
    scrypt(sifre, tuz, OZET_BOYU, { N, r: R, p: P }, (hata, anahtar) => (hata ? reddet(hata) : coz(anahtar)))
  })
}

/** Geçici şifrenin saklanacak özeti: `s1$<tuz>$<özet>` (base64url). */
export async function isaretUret(sifre: string): Promise<string> {
  const tuz = randomBytes(TUZ_BOYU)
  return `${SURUM}$${tuz.toString('base64url')}$${(await turet(sifre, tuz)).toString('base64url')}`
}

/** Verilen şifre işaretteki geçici şifre mi? Tanınmayan / bozuk işaret → false (kapalı taraf). */
export async function isaretEslesir(sifre: string, isaret: string): Promise<boolean> {
  const parca = isaret.split('$')
  if (parca.length !== 3 || parca[0] !== SURUM) return false
  const tuz = Buffer.from(parca[1], 'base64url')
  const beklenen = Buffer.from(parca[2], 'base64url')
  if (tuz.length !== TUZ_BOYU || beklenen.length !== OZET_BOYU) return false
  try {
    return timingSafeEqual(await turet(sifre, tuz), beklenen)
  } catch {
    return false
  }
}

export type IsaretOkuma = { durum: 'yok' } | { durum: 'var'; ozet: string } | { durum: 'hata'; mesaj: string }

/** Hesabın bekleyen sıfırlama işareti (servis istemcisiyle okunur). */
export async function isaretOku(admin: SupabaseClient, userId: string): Promise<IsaretOkuma> {
  const { data, error } = await admin.from('password_resets').select('secret_hash').eq('user_id', userId).maybeSingle()
  if (error) return { durum: 'hata', mesaj: error.message }
  const ozet = (data as { secret_hash?: unknown } | null)?.secret_hash
  return typeof ozet === 'string' && ozet.length > 0 ? { durum: 'var', ozet } : { durum: 'yok' }
}

/**
 * Hesabı "şifre değiştirmeli" işaretler ve geçici şifrenin özetini yazar (tek veritabanı işlemi).
 * Dönen değer: yazılan özet; başarısızsa null (hata günlüğe yazılır).
 */
export async function isaretle(admin: SupabaseClient, userId: string, geciciSifre: string): Promise<string | null> {
  const ozet = await isaretUret(geciciSifre)
  const { data, error } = await admin.rpc('rpc_sifirlama_isaretle', { p_user_id: userId, p_ozet: ozet })
  if (error || data !== true) {
    console.error('[sifirlama] işaret yazılamadı:', error?.message ?? 'profil bulunamadı')
    return null
  }
  return ozet
}

/** Yazılan işareti geri alır (şifre kimlik sunucusunda değiştirilemediyse). Başka bir sıfırlamanın işaretine dokunmaz. */
export async function isaretiGeriAl(admin: SupabaseClient, userId: string, ozet: string): Promise<void> {
  const { error } = await admin.from('password_resets').delete().eq('user_id', userId).eq('secret_hash', ozet)
  if (error) console.error('[sifirlama] işaret geri alınamadı:', error.message)
}
