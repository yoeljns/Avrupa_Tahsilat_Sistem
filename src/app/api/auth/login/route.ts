import type { SupabaseClient } from '@supabase/supabase-js'
import { cookies, headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { httpsMi } from '@/lib/guvenlik/cerez'
import { CIHAZ_CEREZI, cihazCerezSecenekleri, cihazOzeti, cihazUret } from '@/lib/guvenlik/cihaz'
import { denemeBasarili, denemeBaslat, denemeIptal, girisDogrula, retYaniti } from '@/lib/guvenlik/denemeSiniri'
import { istemciIp } from '@/lib/guvenlik/istemciIp'
import { isaretEslesir, isaretOku } from '@/lib/guvenlik/sifirlamaIsareti'
import { GECICI_SIFRE_DESENI } from '@/lib/guvenlik/sifreKurali'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { createServerSupabase } from '@/lib/supabase/server'

export const runtime = 'nodejs'
// Olağan giriş bir saniyenin altındadır; şifre değişiminin hemen ardından yapılan giriş
// en çok ~10 sn bekletilir (aşağıda "yarış denetimi").
export const maxDuration = 30

const Body = z.object({
  email: z.string().min(3).max(200),
  password: z.string().min(1).max(200),
})

const ONBELLEKSIZ = { 'Cache-Control': 'no-store' }
// Hesabın var olup olmadığı, etkin olup olmadığı ya da şifrenin doğru olup olmadığı
// ele verilmez: bilinmeyen e-posta, yanlış şifre ve PASİF hesabın doğru şifresi aynı
// yanıtı (aynı en kısa sürede) alır.
const HATALI = 'E-posta veya şifre hatalı.'
const ULASILAMADI = 'Giriş hizmetine şu anda ulaşılamıyor. Biraz sonra yeniden deneyin.'

/**
 * Hatalı girişin en kısa yanıt süresi. Kimlik sunucusu var olmayan bir e-postayı
 * var olandan çok daha çabuk reddeder (şifre özeti hesaplanmaz); etkin hesabı olmayan
 * e-postada kimlik sunucusuna hiç gidilmez. Yanıt süresi sabitlenmezse hangi
 * e-postaların kayıtlı olduğu süreden anlaşılabilir.
 */
const HATALI_EN_AZ_MS = 500
/** Yarış denetiminde beklenecek en uzun süre (şifre değişiminden sonraki açılış sınırı 10 sn'dir) */
const YARIS_BEKLEME_UST_MS = 12_000
/** Sınır geçtikten sonra bırakılan pay (kimlik sunucusu ile veritabanı saatleri arasındaki küçük fark için) */
const YARIS_PAY_MS = 250
/** Oturum sınırı tam saniyeye konur (en çok 1 sn ileri); geçersiz sayılan yeni oturumdan sonra beklenen süre */
const OTURUM_SINIRI_BEKLEME_MS = 1100
const TUR_SAYISI = 2

function bekle(ms: number): Promise<void> {
  return new Promise((coz) => setTimeout(coz, ms))
}

async function enAzSur(baslangic: number): Promise<void> {
  const kalan = HATALI_EN_AZ_MS - (Date.now() - baslangic)
  if (kalan > 0) await bekle(kalan)
}

function yanit(govde: Record<string, unknown>, durum: number, ekBaslik: Record<string, string> = {}): NextResponse {
  return NextResponse.json(govde, { status: durum, headers: { ...ONBELLEKSIZ, ...ekBaslik } })
}

type Adim =
  | { tur: 'yanit'; yanit: NextResponse }
  /** Bu deneme sürerken hesabın oturumları kapatılmış / şifresi değişmiş: bekle ve şifreyi yeniden doğrulat */
  | { tur: 'bekle'; bekleMs: number }
  | { tur: 'tamam'; denemeId: number; userId: string }

/**
 * Bir giriş turu: deneme sınırı → (etkin hesap varsa) kimlik sunucusunda şifre doğrulama
 * → yarış denetimi. Başarısız her çıkışta bu turda açılmış oturum kapatılmış, çerez
 * bırakılmamış olur.
 */
async function girisTuru(
  admin: SupabaseClient,
  supabase: SupabaseClient,
  g: { email: string; password: string; ip: string; cihaz: string | null; baslangic: number },
): Promise<Adim> {
  // Deneme sınırı: şifre sunucusuna gitmeden ÖNCE. Sayaç çalışmıyorsa giriş kapalıdır.
  const deneme = await denemeBaslat(admin, 'giris', g.email, g.ip, g.cihaz, g.email)
  if (!deneme.izin) {
    const y = retYaniti(deneme)
    return { tur: 'yanit', yanit: NextResponse.json(deneme.neden === 'hata' ? { error: ULASILAMADI } : y.govde, { status: y.durum, headers: y.basliklar }) }
  }

  // Bu e-postayla ETKİN bir hesap yok: kimlik sunucusuna gidilmez. Yanıt, yanlış
  // şifreninkiyle aynıdır (aynı en kısa sürede) ve deneme hatalı sayılır. Var olmayan
  // hesaplara yağdırılan denemeler böylece kimlik sunucusunun — uygulamanın bütün
  // kullanıcılarının ortak kullandığı — istek sınırını tüketemez.
  if (deneme.hesap === false) {
    await enAzSur(g.baslangic)
    return { tur: 'yanit', yanit: yanit({ error: HATALI }, 401) }
  }

  const { data: giris, error } = await supabase.auth.signInWithPassword({ email: g.email, password: g.password })
  if (error || !giris.user) {
    const durum = error?.status
    if (durum === 429) {
      // Kimlik sunucusu istek sınırında: deneme SAYILIR (silinmez). Aksi halde sınır
      // dolduktan sonraki denemeler bedelsiz olur ve sınır hep dolu tutulabilirdi.
      return { tur: 'yanit', yanit: yanit({ error: ULASILAMADI }, 503, { 'Retry-After': '60' }) }
    }
    if (!error || durum === undefined || durum === 0 || durum >= 500) {
      // Şifre hiç DEĞERLENDİRİLEMEDİ (ağ hatası, sunucu hatası): deneme sayılmaz
      await denemeIptal(admin, deneme.denemeId)
      return { tur: 'yanit', yanit: yanit({ error: ULASILAMADI }, 503) }
    }
    await enAzSur(g.baslangic)
    return { tur: 'yanit', yanit: yanit({ error: HATALI }, 401) }
  }

  // YARIŞ DENETİMİ. Kimlik sunucusu şifreyi, bu deneme başladıktan SONRAKİ bir anda
  // doğruladı. O sırada hesabın şifresi değişmiş / oturumları kapatılmış olabilir:
  // şifre, değişimden hemen ÖNCEKİ haliyle doğrulanıp oturum değişimden SONRA açılmış
  // olabilir. Böyle bir oturum kullanılmaz: kapatılır, sınır geçene dek beklenir ve
  // şifre YENİDEN doğrulatılır (eski şifre artık reddedilir).
  const d = await girisDogrula(admin, giris.user.id, deneme.denemeId)
  if (d.durum === 'gecerli') return { tur: 'tamam', denemeId: deneme.denemeId, userId: giris.user.id }
  await supabase.auth.signOut({ scope: 'local' })
  await denemeIptal(admin, deneme.denemeId)
  if (d.durum === 'hata') return { tur: 'yanit', yanit: yanit({ error: ULASILAMADI }, 503) }
  return { tur: 'bekle', bekleMs: d.bekleMs }
}

export async function POST(request: Request) {
  const baslangic = Date.now()
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return yanit({ error: 'E-posta ve şifre gerekli.' }, 400)
  }
  const email = parsed.data.email.trim().toLowerCase()
  const password = parsed.data.password

  const admin = createAdminSupabase()
  const cerezler = await cookies()
  const supabase = await createServerSupabase()
  const girdi = { email, password, ip: istemciIp(request.headers), cihaz: cihazOzeti(cerezler.get(CIHAZ_CEREZI)?.value), baslangic }

  // En çok İKİ tur. İkinci tur yalnız şu iki durumda yapılır ve şifreyi kimlik
  // sunucusunda YENİDEN doğrulatır (var olan bir oturum "yenilenerek" geçerli kılınmaz):
  //  * yarış denetimi "bekle" dedi (şifre az önce değişti / oturumlar az önce kapatıldı),
  //  * şifre doğru ve etkin hesap var, ama yeni oturum geçersiz sayıldı (giriş sürerken
  //    başka bir cihazdan çıkış yapıldı, ya da saatler arasında küçük bir fark var).
  let denemeId = 0
  let profil: unknown = null
  for (let tur = 1; ; tur++) {
    const sonTur = tur >= TUR_SAYISI
    const adim = await girisTuru(admin, supabase, girdi)
    if (adim.tur === 'yanit') return adim.yanit
    if (adim.tur === 'bekle') {
      // İkinci turda da sınır ilerlemişse (art arda kapatmalar) kullanıcı yeniden dener
      if (sonTur) return yanit({ error: ULASILAMADI }, 503, { 'Retry-After': '15' })
      await bekle(Math.min(adim.bekleMs, YARIS_BEKLEME_UST_MS) + YARIS_PAY_MS)
      continue
    }

    // Şifre doğru. Uygulamada AKTİF profili olmayan hesap (pasifleştirilmiş ya da hiç
    // tanımlanmamış) içeri alınmaz: oturum hemen kapatılır, çerez bırakılmaz.
    const okunan = await supabase.rpc('rpc_oturum_profilim')
    if (okunan.error) {
      console.error('[giris] profil okunamadı:', okunan.error.message)
      await supabase.auth.signOut({ scope: 'local' })
      await denemeIptal(admin, adim.denemeId)
      return yanit({ error: ULASILAMADI }, 503)
    }
    if (okunan.data) {
      denemeId = adim.denemeId
      profil = okunan.data
      break
    }
    await supabase.auth.signOut({ scope: 'local' })
    if (sonTur) {
      // Deneme hatalı sayılmaya devam eder; yanıt yanlış şifreninkiyle aynıdır
      await enAzSur(baslangic)
      return yanit({ error: HATALI }, 401)
    }
    await denemeIptal(admin, adim.denemeId)
    await bekle(OTURUM_SINIRI_BEKLEME_MS)
  }

  // Bekleyen şifre sıfırlaması: hesap yalnız yöneticinin verdiği GEÇİCİ şifreyle açılır.
  // Kimlik sunucusu başka bir şifreyi kabul ediyorsa (sıfırlamayla aynı anda süren bir
  // "şifremi değiştir" isteği geçici şifreyi ezmiş demektir) giriş reddedilir; yanıt
  // yanlış şifreninkiyle aynıdır ve deneme hatalı sayılır.
  const kimlik = (profil as { userId?: unknown }).userId
  const isaret: Awaited<ReturnType<typeof isaretOku>> =
    typeof kimlik === 'string' ? await isaretOku(admin, kimlik) : { durum: 'hata', mesaj: 'profilde kullanıcı kimliği yok' }
  if (isaret.durum === 'hata') {
    console.error('[giris] sıfırlama işareti okunamadı:', isaret.mesaj)
    await supabase.auth.signOut({ scope: 'local' })
    await denemeIptal(admin, denemeId)
    return yanit({ error: ULASILAMADI }, 503)
  }
  if (isaret.durum === 'var' && !(await isaretEslesir(password, isaret.ozet))) {
    await supabase.auth.signOut({ scope: 'local' })
    await enAzSur(baslangic)
    return yanit({ error: HATALI }, 401)
  }

  // Başarılı giriş: tarayıcıya YENİ bir cihaz çerezi verilir, özeti denemeyle birlikte
  // kaydedilir. Bu hesabın genel kilidi dışarıdan doldurulsa bile bu tarayıcı girebilir.
  const yeniCihaz = cihazUret()
  await denemeBasarili(admin, denemeId, cihazOzeti(yeniCihaz))
  cerezler.set(CIHAZ_CEREZI, yeniCihaz, cihazCerezSecenekleri(httpsMi((await headers()).get('x-forwarded-proto'))))

  const p = profil as { userId?: string; mustChangePassword?: boolean }
  let sifreDegismeli = p.mustChangePassword === true
  // Yöneticinin verdiği geçici şifre (Tahsilat-XXXX-XXXX) hâlâ kullanılıyorsa
  // kullanıcı kendi şifresini belirlemek zorundadır (eski hesaplar dahil).
  if (!sifreDegismeli && typeof p.userId === 'string' && GECICI_SIFRE_DESENI.test(password)) {
    const { error: isaretHatasi } = await admin.from('profiles').update({ must_change_password: true }).eq('id', p.userId)
    if (isaretHatasi) console.error('[giris] geçici şifre işareti yazılamadı:', isaretHatasi.message)
    else sifreDegismeli = true
  }
  return yanit({ ok: true, sifreDegismeli }, 200)
}
