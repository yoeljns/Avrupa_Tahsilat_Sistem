import type { SupabaseClient } from '@supabase/supabase-js'
import { headers } from 'next/headers'
import { YAYIN_BASLIGI, ortamDurumuHesapla, veriBeyani, yayinOrtami, type OrtamDurumu, type Veri, type Yayin } from '@/lib/ortam'
import { createAdminSupabase } from '@/lib/supabase/admin'

/**
 * ortamDogrula.ts — Ortamın doğrulanması (yalnız sunucu): ara katmanın gördüğü yayın
 * türü ve veritabanının KENDİ ortam etiketi.
 *
 * Bir veritabanı `app_settings` tablosunda `ortam = "test"` kaydını taşıyorsa test
 * veritabanıdır; taşımıyorsa canlı sayılır. Etiket yalnız iki yoldan yazılır: boş bir
 * veritabanında, "test" beyan eden yayının kurulum sihirbazı (api/setup) ya da doğrudan
 * veritabanı yöneticisi. Kurulumu tamamlanmış canlı veritabanı uygulama içinden
 * etiketlenemez.
 *
 * Etiket yalnız yayın "test verisi" BEYAN EDİYORSA okunur: üretim yayınında ve beyansız
 * önizlemede bu modül veritabanına hiç gitmez.
 */

export const ORTAM_ANAHTARI = 'ortam'

/** Veritabanının etiketi. Okunamazsa fırlatır (çağıran kapalıya düşer). */
export async function veriEtiketiOku(admin: SupabaseClient = createAdminSupabase()): Promise<Veri> {
  const { data, error } = await admin.from('app_settings').select('value').eq('key', ORTAM_ANAHTARI).maybeSingle()
  if (error) throw new Error(`Ortam etiketi okunamadı: ${error.message}`)
  return data?.value === 'test' ? 'test' : 'canli'
}

const ETIKET_OMRU_MS = 60_000
const KISA_OMUR_MS = 5_000

let sonEtiket: { bitis: number; deger: Promise<Veri | null> } | null = null

/**
 * Etiket sunucu örneği başına kısa süre bellekte tutulur. Yalnız doğrulanmış "test"
 * sonucu uzun tutulur; etiket yoksa ya da okunamadıysa (yayın o anda zaten çalışmıyor)
 * birkaç saniye sonra yeniden sorulur: kurulum sihirbazı etiketi yazınca yayın
 * kendiliğinden toparlanır.
 */
function etiketOnbellekli(): Promise<Veri | null> {
  const simdi = Date.now()
  if (sonEtiket && simdi < sonEtiket.bitis) return sonEtiket.deger
  const kisalt = () => {
    kayit.bitis = Math.min(kayit.bitis, Date.now() + KISA_OMUR_MS)
  }
  const kayit: { bitis: number; deger: Promise<Veri | null> } = {
    bitis: simdi + ETIKET_OMRU_MS,
    deger: veriEtiketiOku().then(
      (etiket) => {
        if (etiket !== 'test') kisalt()
        return etiket
      },
      (e: unknown) => {
        console.error('[ortam]', e instanceof Error ? e.message : e)
        kisalt()
        return null
      },
    ),
  }
  sonEtiket = kayit
  return kayit.deger
}

/** Testler için: bellekteki etiketi unutturur. */
export function ortamOnbelleginiTemizle(): void {
  sonEtiket = null
}

/**
 * Ara katmanın bu istek için gördüğü yayın türü (bkz. middleware.ts, YAYIN_BASLIGI).
 * Başlık yoksa, tanınmıyorsa ya da istek kapsamı dışında çağrıldıysa null: doğrulanamadı.
 */
async function araKatmanYayini(): Promise<Yayin | null> {
  try {
    const deger = (await headers()).get(YAYIN_BASLIGI)
    return deger === 'canli' || deger === 'onizleme' || deger === 'yerel' ? deger : null
  } catch {
    return null
  }
}

/**
 * Yayının ortamı. Önizlemede ara katmanın da "önizleme" gördüğü doğrulanır (yazma kilidini
 * o uygular); beyan "test" ise veritabanının etiketi okunur. Üretim yayınında ve sıradan
 * yerel çalışmada ne başlığa ne veritabanına bakılır.
 */
export async function ortamDurumu(): Promise<OrtamDurumu> {
  const yayin = yayinOrtami()
  const beyan = veriBeyani()
  const araKatman = yayin === 'onizleme' ? await araKatmanYayini() : yayin
  if (yayin === 'onizleme' && araKatman !== 'onizleme') {
    console.error(`[ortam] ara katman bu yayını önizleme olarak görmüyor (gördüğü: ${araKatman ?? 'yok'}): uygulama kapalı`)
    return ortamDurumuHesapla(yayin, beyan, null, araKatman)
  }
  const etiket = beyan === 'test' ? await etiketOnbellekli() : null
  return ortamDurumuHesapla(yayin, beyan, etiket, araKatman)
}

/**
 * Yayın çalışabilir mi? İki durumda çalışamaz (sayfalar ve uçlar kapanır, bkz. auth.ts):
 *  - önizleme yayını, ama ara katman onu önizleme olarak görmüyor (kilit doğrulanamadı);
 *  - "test verisi" beyan eden yayın, test etiketi taşımayan bir veritabanına bağlı.
 * Üretim yayınında ve sıradan yerel çalışmada hiçbir ek iş yapılmaz.
 */
export async function ortamTutarli(): Promise<boolean> {
  if (yayinOrtami() !== 'onizleme' && veriBeyani() !== 'test') return true
  return (await ortamDurumu()).tutarli
}
