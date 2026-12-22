import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * denemeSiniri.ts — Giriş / şifre doğrulama denemesi sınırı (0011_guvenlik.sql).
 *
 * 15 dakikalık pencerede: aynı hesap + adres 5, aynı hesap 20, aynı adres 30
 * hatalı deneme. Sınır dolunca yeni deneme şifre sunucusuna hiç gitmez.
 * Hesabın daha önce başarıyla girdiği cihaz / adres, hesap ve adres geneli
 * sınırlardan etkilenmez (dışarıdan yapılan kilitleme saldırısı sahibini
 * dışarıda bırakamaz) — bkz. guvenlik/cihaz.ts.
 * Sayım veritabanındadır: sunucusuz ortamda her istek ayrı süreçte koşar,
 * bellekte tutulan sayaç işe yaramaz.
 */

export type DenemeTuru = 'giris' | 'sifre' | 'kurulum'
export type DenemeReddi = { izin: false; neden: 'sinir'; bekleSn: number } | { izin: false; neden: 'hata' }
/** `hesap`: e-posta verildiyse o e-postayla ETKİN profil var mı (verilmediyse null) */
export type DenemeSonucu = { izin: true; denemeId: number; hesap: boolean | null } | DenemeReddi

/** E-posta / kimlik düz metin saklanmaz (e-posta alanına yanlışlıkla şifre yazılabilir). */
export function anahtarOzeti(deger: string): string {
  return createHash('sha256').update(deger.trim().toLowerCase()).digest('hex')
}

/**
 * Denemeyi başlatır. Sınır aşıldıysa { izin: false, neden: 'sinir', bekleSn }. Aksi
 * halde deneme HATALI olarak yazılır; şifre doğruysa `denemeBasarili` ile başarılıya
 * çevrilir. `cihazOzet`: istekle gelen cihaz çerezinin özeti (yoksa null).
 *
 * Sayaç çalışmazsa (veritabanı hatası, göç eksik) deneme REDDEDİLİR ({ neden: 'hata' }):
 * sınırsız şifre denemesine kapı açmaktansa giriş kısa süre kapalı kalır. Veritabanı
 * yokken giriş zaten tamamlanamaz (profil oradan okunur).
 */
export async function denemeBaslat(
  admin: SupabaseClient,
  tur: DenemeTuru,
  anahtar: string,
  ip: string,
  cihazOzet: string | null = null,
  eposta: string | null = null,
): Promise<DenemeSonucu> {
  const { data, error } = await admin.rpc('rpc_giris_baslat', {
    p_tur: tur,
    p_anahtar: anahtarOzeti(anahtar),
    p_ip: ip,
    ...(cihazOzet ? { p_cihaz: cihazOzet } : {}),
    ...(eposta ? { p_eposta: eposta } : {}),
  })
  const d = data as { izin?: boolean; deneme_id?: number; bekle_sn?: number; hesap?: boolean | null } | null
  if (error || !d || typeof d.izin !== 'boolean' || (d.izin && typeof d.deneme_id !== 'number')) {
    console.error('[guvenlik] deneme sınırı çalışmadı:', error?.message ?? 'beklenmeyen yanıt')
    return { izin: false, neden: 'hata' }
  }
  if (!d.izin) return { izin: false, neden: 'sinir', bekleSn: Math.max(1, Math.round(d.bekle_sn ?? 60)) }
  return { izin: true, denemeId: d.deneme_id as number, hesap: typeof d.hesap === 'boolean' ? d.hesap : null }
}

export type GirisDogrulama = { durum: 'gecerli' } | { durum: 'bekle'; bekleMs: number } | { durum: 'hata' }

/**
 * Kimlik sunucusu şifreyi kabul ettikten SONRA: bu giriş denemesi başladıktan sonra
 * hesabın oturumları kapatılmış / şifresi değişmiş mi? (rpc_giris_dogrula)
 *  - 'gecerli': hayır, oturum kullanılabilir.
 *  - 'bekle'  : evet — şifre, değişimden önceki haliyle doğrulanmış olabilir. Çağıran
 *               oturumu kapatır, `bekleMs` kadar bekler ve şifreyi YENİDEN doğrulatır.
 *  - 'hata'   : denetlenemedi (güvenli taraf: giriş tamamlanmaz).
 */
export async function girisDogrula(admin: SupabaseClient, userId: string, denemeId: number): Promise<GirisDogrulama> {
  const { data, error } = await admin.rpc('rpc_giris_dogrula', { p_user_id: userId, p_deneme_id: denemeId })
  const d = data as { gecerli?: boolean; bekle_ms?: number } | null
  if (error || !d || typeof d.gecerli !== 'boolean') {
    console.error('[guvenlik] giriş doğrulanamadı:', error?.message ?? 'beklenmeyen yanıt')
    return { durum: 'hata' }
  }
  if (d.gecerli) return { durum: 'gecerli' }
  return { durum: 'bekle', bekleMs: Math.max(0, Math.round(typeof d.bekle_ms === 'number' ? d.bekle_ms : 0)) }
}

/**
 * Şifre doğrulandı: deneme başarılı sayılır, o hesabın aynı adresten / cihazdan
 * yaptığı hatalı denemeler silinir. `yeniCihazOzet`: tarayıcıya bu girişte verilen
 * yeni cihaz çerezinin özeti (kayda yazılır; sonraki girişlerde tanınır).
 */
export async function denemeBasarili(admin: SupabaseClient, denemeId: number, yeniCihazOzet: string | null = null): Promise<void> {
  const { error } = await admin.rpc('rpc_giris_bitir', {
    p_deneme_id: denemeId,
    p_basarili: true,
    ...(yeniCihazOzet ? { p_yeni_cihaz: yeniCihazOzet } : {}),
  })
  if (error) console.error('[guvenlik] deneme kapatılamadı:', error.message)
}

/** Şifre hiç DENENEMEDİ (kimlik sunucusuna ulaşılamadı): deneme sayılmasın. */
export async function denemeIptal(admin: SupabaseClient, denemeId: number): Promise<void> {
  const { error } = await admin.from('login_attempts').delete().eq('id', denemeId).eq('succeeded', false)
  if (error) console.error('[guvenlik] deneme geri alınamadı:', error.message)
}

/**
 * Bir hesabın BÜTÜN deneme kayıtlarını siler (yönetici şifreyi sıfırladığında ya da
 * hesabı pasifleştirdiğinde): kilit kalkar — kullanıcı yeni geçici şifresiyle hemen
 * girebilir — ve o hesap için tanınan cihaz / adres güveni de sıfırlanır.
 * `anahtarlar`: hesabın e-postası (giriş) ve kullanıcı kimliği (şifre doğrulama).
 */
export async function denemeleriSil(admin: SupabaseClient, anahtarlar: string[]): Promise<boolean> {
  const ozetler = anahtarlar.filter((a) => a.trim() !== '').map(anahtarOzeti)
  if (ozetler.length === 0) return true
  const { error } = await admin.from('login_attempts').delete().in('key_hash', ozetler)
  if (error) console.error('[guvenlik] deneme kayıtları silinemedi:', error.message)
  return !error
}

/**
 * Hesabın "tanınan cihaz / adres" güvenini sıfırlar (kullanıcı KENDİ şifresini
 * değiştirdiğinde): eski şifreyi bir dönem bilen birinin cihazı ve adresi artık
 * tanınmaz — yeni şifreye karşı ayrıcalıklı (hesap geneli kilitten muaf) tahmin hakkı
 * kalmaz. `koruCihazOzet`: şifreyi değiştiren tarayıcının cihaz çerezinin özeti; o
 * cihazın güveni KORUNUR (sahibi, hesabı dışarıdan kilitlenmeye çalışılırken de
 * girebilsin). Hatalı deneme kayıtlarına dokunulmaz: süren bir saldırının sayacı sıfırlanmaz.
 */
export async function guvenSifirla(admin: SupabaseClient, anahtarlar: string[], koruCihazOzet: string | null = null): Promise<boolean> {
  const ozetler = anahtarlar.filter((a) => a.trim() !== '').map(anahtarOzeti)
  if (ozetler.length === 0) return true
  let sorgu = admin.from('login_attempts').delete().in('key_hash', ozetler).eq('succeeded', true)
  if (koruCihazOzet && /^[0-9a-f]{64}$/.test(koruCihazOzet)) sorgu = sorgu.or(`device_hash.is.null,device_hash.neq.${koruCihazOzet}`)
  const { error } = await sorgu
  if (error) console.error('[guvenlik] cihaz güveni sıfırlanamadı:', error.message)
  return !error
}

/** "3 dakika" / "45 saniye" */
export function beklemeMetni(sn: number): string {
  return sn >= 60 ? `${Math.ceil(sn / 60)} dakika` : `${Math.max(1, Math.ceil(sn))} saniye`
}

/** Sınır aşıldığında dönen 429 yanıtının gövdesi ve başlığı */
export function sinirYaniti(bekleSn: number): { govde: { error: string; bekleSn: number }; basliklar: Record<string, string> } {
  return {
    govde: { error: `Çok fazla hatalı deneme yapıldı. ${beklemeMetni(bekleSn)} sonra yeniden deneyin.`, bekleSn },
    basliklar: { 'Retry-After': String(bekleSn), 'Cache-Control': 'no-store' },
  }
}

/** Reddedilen denemenin yanıtı: sınır → 429, sayaç arızası → 503. */
export function retYaniti(ret: DenemeReddi): { durum: 429 | 503; govde: { error: string; bekleSn?: number }; basliklar: Record<string, string> } {
  if (ret.neden === 'sinir') return { durum: 429, ...sinirYaniti(ret.bekleSn) }
  return {
    durum: 503,
    govde: { error: 'İşlem şu anda yapılamıyor. Biraz sonra yeniden deneyin.' },
    basliklar: { 'Retry-After': '30', 'Cache-Control': 'no-store' },
  }
}
