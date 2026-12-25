import { createClient, isAuthSessionMissingError } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { oturumDurumu } from '@/lib/auth'
import { writeAudit } from '@/lib/db'
import { supabaseAnonKey, supabaseUrl } from '@/lib/env'
import { CIHAZ_CEREZI, cihazOzeti } from '@/lib/guvenlik/cihaz'
import { denemeBasarili, denemeBaslat, denemeIptal, guvenSifirla, retYaniti } from '@/lib/guvenlik/denemeSiniri'
import { istemciIp } from '@/lib/guvenlik/istemciIp'
import { kapatmaCagrisi } from '@/lib/guvenlik/oturumKapat'
import { isaretEslesir, isaretOku } from '@/lib/guvenlik/sifirlamaIsareti'
import { sifreDenetle } from '@/lib/guvenlik/sifreKurali'
import { jetonOturumu } from '@/lib/jeton'
import { TUTARSIZ_ORTAM_ILETISI } from '@/lib/ortam'
import { ortamTutarli } from '@/lib/ortamDogrula'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { createServerSupabase } from '@/lib/supabase/server'

export const runtime = 'nodejs'

// Kullanıcının KENDİ şifresini değiştirmesi.
//  1. Mevcut şifre sorulur: açık kalmış bir oturumu ele geçiren kişi şifreyi
//     değiştirip hesabı sahiplenemez. Yanlış denemeler sınırlıdır. Mevcut şifre kimlik
//     sunucusuna da gönderilir (current_password): Supabase panelinde "şifre
//     değiştirirken mevcut şifreyi zorunlu kıl" ayarı AÇIKSA kimlik sunucusu da
//     doğrular — o zaman bu kural, uygulamayı atlayıp kimlik sunucusuna doğrudan
//     giden istekler için de geçerlidir (bkz. README, "Güvenlik").
//  2. Yeni şifre kurallara uymalıdır (guvenlik/sifreKurali.ts).
//  3. Şifre değişince kullanıcının DİĞER bütün oturumları hemen kapanır; bu oturum
//     (şifreyi değiştiren cihaz) aynı jetonla sürer. Açık kalan oturum, jetonun
//     oturum kimliğiyle (session_id) belirlenir — jeton yenilemeye gerek yoktur.
//  4. Geçici şifre işareti (must_change_password) kalkar.
//  5. Yönetici şifreyi sıfırlamışsa (bekleyen sıfırlama işareti varsa) "mevcut şifre"
//     yöneticinin verdiği geçici şifre OLMAK ZORUNDADIR; işaret de yalnız, bu istek
//     başlarken okunan işaret hâlâ aynıysa kalkar. Sıfırlamayla aynı anda süren bir
//     değişim isteği böylece hesabı yeniden kullanılır hale getiremez
//     (guvenlik/sifirlamaIsareti.ts).
//  6. Şifre değişince hesabın "tanınan cihaz / adres" güveni sıfırlanır (şifreyi
//     değiştiren tarayıcınınki hariç): eski şifreyi bilen birinin cihazı yeni şifreye
//     karşı ayrıcalıklı tahmin hakkı taşımaz.
//  7. Şifre değişirken ESKİ şifreyle süren bir giriş, oturumunu değişimden hemen sonra
//     açabilir; o oturum veritabanındaki açılış sınırıyla (rpc_sifre_degisti) geçersiz
//     kalır, giriş ucu da şifreyi yeniden doğrulatır (rpc_giris_dogrula).

const Body = z.object({
  currentPassword: z.string().min(1, 'Mevcut şifrenizi girin.').max(200),
  password: z.string().min(1, 'Yeni şifreyi girin.').max(200),
})

const ONBELLEKSIZ = { 'Cache-Control': 'no-store' }

function yanit(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: ONBELLEKSIZ })
}

/** Kimlik sunucusu şifreyi hiç DEĞERLENDİREMEDİ mi? (ağ hatası, sunucu hatası) */
function altyapiHatasi(durum: number | undefined): boolean {
  return durum === undefined || durum === 0 || durum >= 500
}

export async function POST(request: Request) {
  // Bu uç apiSession kullanmaz; ortamı tutarsız yayında o da çalışmaz (bkz. ortamDogrula.ts)
  if (!(await ortamTutarli())) return yanit(TUTARSIZ_ORTAM_ILETISI, 503)
  const o = await oturumDurumu()
  if (o.durum === 'hata') return yanit('Oturum doğrulanamadı. Biraz sonra yeniden deneyin.', 503)
  if (o.durum === 'yok') return yanit('Oturum bulunamadı. Yeniden giriş yapın.', 401)
  const session = o.profil

  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return yanit(parsed.error.issues[0]?.message ?? 'Geçersiz istek.', 400)
  const { currentPassword, password } = parsed.data

  const kuralHatasi = sifreDenetle(password, { email: session.email })
  if (kuralHatasi) return yanit(kuralHatasi, 400)
  if (password === currentPassword) return yanit('Yeni şifre mevcut şifreyle aynı olamaz.', 400)

  // --- 1) Mevcut şifreyi doğrula (deneme sınırlı; sayaç çalışmıyorsa işlem yapılmaz) ---
  const admin = createAdminSupabase()
  const deneme = await denemeBaslat(admin, 'sifre', session.userId, istemciIp(request.headers))
  if (!deneme.izin) {
    const y = retYaniti(deneme)
    return NextResponse.json(y.govde, { status: y.durum, headers: y.basliklar })
  }
  // Bekleyen sıfırlama işareti: mevcut şifre yöneticinin verdiği geçici şifre olmalı
  const isaret = await isaretOku(admin, session.userId)
  if (isaret.durum === 'hata') {
    console.error('[sifre] sıfırlama işareti okunamadı:', isaret.mesaj)
    await denemeIptal(admin, deneme.denemeId)
    return yanit('Şifre şu anda doğrulanamıyor. Biraz sonra yeniden deneyin.', 503)
  }
  if (isaret.durum === 'var' && !(await isaretEslesir(currentPassword, isaret.ozet))) {
    // Deneme hatalı sayılır (yanlış mevcut şifreyle aynı yanıt)
    return yanit('Mevcut şifre hatalı.', 403)
  }
  // Ayrı, çerezsiz bir istemci: doğrulama bu isteğin oturum çerezlerine dokunmaz
  const dogrulayici = createClient(supabaseUrl(), supabaseAnonKey(), {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const dogrulama = await dogrulayici.auth.signInWithPassword({ email: session.email, password: currentPassword })
  if (dogrulama.error) {
    // Kimlik sunucusu istek sınırında (429): deneme SAYILIR — sınır doluyken yapılan
    // denemeler bedelsiz olmasın
    if (dogrulama.error.status === 429) return yanit('Şifre şu anda doğrulanamıyor. Biraz sonra yeniden deneyin.', 503)
    if (altyapiHatasi(dogrulama.error.status)) {
      await denemeIptal(admin, deneme.denemeId)
      return yanit('Şifre şu anda doğrulanamıyor. Biraz sonra yeniden deneyin.', 503)
    }
    return yanit('Mevcut şifre hatalı.', 403)
  }
  await denemeBasarili(admin, deneme.denemeId)
  // Doğrulama için açılan geçici oturumu kapat (hata olursa aşağıda "diğer oturumlar" ile kapanır)
  await dogrulayici.auth.signOut({ scope: 'local' })

  // --- 2) Şifreyi değiştir ---
  const supabase = await createServerSupabase()
  const { error } = await supabase.auth.updateUser({ password, current_password: currentPassword })
  if (error) {
    const kod = (error as { code?: string }).code
    if (kod === 'same_password') return yanit('Yeni şifre mevcut şifreyle aynı olamaz.', 400)
    // Kimlik sunucusu mevcut şifreyi kendisi de doğruluyorsa (panel ayarı) ve şifre bu
    // arada değişmişse (ör. aynı anda başka cihazdan değiştirildi)
    if (typeof kod === 'string' && kod.startsWith('current_password')) return yanit('Mevcut şifre hatalı.', 403)
    if (kod === 'weak_password') {
      const nedenler = (error as { reasons?: string[] }).reasons ?? []
      return yanit(
        nedenler.includes('pwned')
          ? 'Bu şifre bilinen veri sızıntılarında yer alıyor; başka bir şifre seçin.'
          : 'Şifre yeterince güçlü değil; daha uzun ve tahmin edilmesi zor bir şifre seçin.',
        400,
      )
    }
    // Oturum bu arada kapatılmış (çıkış / şifre sıfırlama / pasifleştirme): kimlik sunucusu
    // "oturum yok" der; kitaplık bunu ayrı bir hata türüne çevirir.
    if (isAuthSessionMissingError(error) || error.status === 401 || error.status === 403) {
      await supabase.auth.signOut({ scope: 'local' })
      return yanit('Oturumunuz sona ermiş. Yeniden giriş yapıp tekrar deneyin.', 401)
    }
    console.error('[sifre] güncellenemedi:', error.status, kod, error.message)
    return yanit('Şifre güncellenemedi. Biraz sonra yeniden deneyin.', 500)
  }

  // --- 3) Diğer oturumları kapat (bu oturum sürer) ve geçici şifre işaretini kaldır ---
  // Tek veritabanı işlemi. Oturum kimliği, az önce doğrulanmış oturum jetonundan okunur;
  // okunamazsa (beklenmez) güvenli taraf seçilir: BÜTÜN oturumlar kapanır.
  // İşaret yalnız, bu istek başlarken okunan sıfırlama işareti hâlâ aynıysa kalkar.
  const { data: guncel } = await supabase.auth.getSession()
  const buOturum = jetonOturumu(guncel.session?.access_token)
  const { veri, hata: sonHata } = await kapatmaCagrisi<{ acik?: boolean; isaret_kalkti?: boolean }>(admin, 'rpc_sifre_degisti', {
    p_user_id: session.userId,
    p_koru: buOturum,
    p_ozet: isaret.durum === 'var' ? isaret.ozet : null,
  })
  const sonuc = sonHata ? null : (veri ?? {})

  // Tanınan cihaz / adres güveni: şifreyi değiştiren tarayıcı dışındakiler sıfırlanır
  await guvenSifirla(admin, [session.email, session.userId], cihazOzeti((await cookies()).get(CIHAZ_CEREZI)?.value))

  try {
    await writeAudit(admin, [
      { actorId: session.userId, actorEmail: session.email, entityType: 'kullanici', entityId: session.email, action: 'SIFRE_DEGISIKLIGI' },
    ])
  } catch (e) {
    console.error('[sifre] denetim kaydı yazılamadı:', e instanceof Error ? e.message : e)
  }

  if (!sonuc) {
    // Şifre değişti ama oturumlar kapatılamadı / işaret kaldırılamadı: güvenli taraf
    console.error('[sifre] değişim tamamlanamadı:', sonHata)
    await supabase.auth.signOut({ scope: 'local' })
    return yanit('Şifreniz değiştirildi ancak işlem tamamlanamadı. Yeni şifrenizle yeniden giriş yapın; giremezseniz yöneticinizden şifrenizi sıfırlamasını isteyin.', 500)
  }
  if (sonuc.isaret_kalkti !== true) {
    // Bu sırada yönetici şifreyi sıfırladı: hesap yeni geçici şifreyle açılır
    await supabase.auth.signOut({ scope: 'local' })
    return yanit('Şifreniz bu sırada yönetici tarafından sıfırlandı. Yöneticinizin verdiği geçici şifreyle giriş yapın.', 409)
  }
  if (sonuc.acik !== true) {
    // Bu oturum da kapandı (oturum kimliği okunamadı ya da aynı anda yapılan bir çıkış
    // onu kapattı): çerezi temizle, kullanıcı yeni şifresiyle girsin
    await supabase.auth.signOut({ scope: 'local' })
    return NextResponse.json({ ok: true, yenidenGiris: true }, { headers: ONBELLEKSIZ })
  }
  return NextResponse.json({ ok: true }, { headers: ONBELLEKSIZ })
}
