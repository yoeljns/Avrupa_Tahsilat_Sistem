import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { setupSecret } from '@/lib/env'
import { denemeBasarili, denemeBaslat, retYaniti } from '@/lib/guvenlik/denemeSiniri'
import { geciciSifre } from '@/lib/guvenlik/geciciSifre'
import { gizliEsit } from '@/lib/guvenlik/gizli'
import { istemciIp } from '@/lib/guvenlik/istemciIp'
import { oturumlariKapat } from '@/lib/guvenlik/oturumKapat'
import { isaretle } from '@/lib/guvenlik/sifirlamaIsareti'
import { veriBeyani } from '@/lib/ortam'
import { ORTAM_ANAHTARI, ortamOnbelleginiTemizle } from '@/lib/ortamDogrula'

export const runtime = 'nodejs'
export const maxDuration = 60

// Tek seferlik kurulum: başlangıç kullanıcılarını oluşturur.
// SETUP_SECRET ile korunur; kurulum tamamlandıysa ikinci kez çalışmaz.
//
// GÜVENLİK:
//  * "Kurulum tamamlandı" denetimi anahtardan ÖNCE yapılır: kurulum bittikten sonra
//    uç, anahtar doğru mu yanlış mı hiçbir şey söylemez (anahtar denenemez).
//  * Anahtar sabit sürede karşılaştırılır; yanlış denemeler sınırlıdır.
//  * Oluşturulan şifreler geçicidir: her kullanıcı ilk girişte değiştirmek zorundadır.

const SEED_USERS: Array<{ email: string; role: 'yonetici' | 'pazarlamaci'; fullName: string }> = [
  { email: 'yy@avrupagroup.com', role: 'yonetici', fullName: 'Yönetici' },
  { email: 'vedat@avrupagroup.com', role: 'pazarlamaci', fullName: 'Vedat' },
  { email: 'ercan@avrupagroup.com', role: 'pazarlamaci', fullName: 'Ercan' },
  { email: 'enis@avrupagroup.com', role: 'pazarlamaci', fullName: 'Enis' },
  { email: 'mehmethan@avrupagroup.com', role: 'pazarlamaci', fullName: 'Mehmethan' },
  { email: 'levent@avrupagroup.com', role: 'pazarlamaci', fullName: 'Levent' },
]

const Body = z.object({ secret: z.string().min(1).max(500) })

const ONBELLEKSIZ = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  const expected = setupSecret()
  if (!expected) {
    return NextResponse.json(
      { error: "SETUP_SECRET ortam değişkeni tanımlı değil. Vercel > Settings > Environment Variables'a ekleyip yeniden deploy edin." },
      { status: 500, headers: ONBELLEKSIZ },
    )
  }

  let admin
  try {
    admin = createAdminSupabase()
  } catch (e) {
    // Supabase env değişkenleri eksik — kullanıcıya hangi adımın atlandığını söyle
    return NextResponse.json(
      {
        error:
          (e instanceof Error ? e.message : 'Supabase yapılandırması eksik.') +
          ' Önce Vercel > Storage üzerinden Supabase bağlantısını kurun (README adım 2), sonra Redeploy yapın.',
      },
      { status: 500, headers: ONBELLEKSIZ },
    )
  }

  // 1) Kurulum zaten tamamlandıysa: anahtara BAKMADAN dur
  const { data: settings, error: settingsError } = await admin
    .from('app_settings')
    .select('value')
    .eq('key', 'setup_completed')
    .maybeSingle()

  if (settingsError) {
    console.error('[kurulum] ayarlar okunamadı:', settingsError.message)
    return NextResponse.json(
      { error: 'Veritabanına ulaşılamadı. Önce supabase/migrations klasöründeki SQL dosyalarını Supabase SQL Editor’de sırayla çalıştırdığınızdan emin olun.' },
      { status: 500, headers: ONBELLEKSIZ },
    )
  }
  if (settings?.value === true) {
    return NextResponse.json(
      { error: 'Kurulum daha önce tamamlanmış. Yeni kullanıcıları Yönetim > Kullanıcılar sayfasından ekleyebilirsiniz.' },
      { status: 409, headers: ONBELLEKSIZ },
    )
  }

  // 2) Anahtar: deneme sınırlı, sabit süreli karşılaştırma
  const parsed = Body.safeParse(await request.json().catch(() => null))
  const deneme = await denemeBaslat(admin, 'kurulum', 'kurulum-anahtari', istemciIp(request.headers))
  if (!deneme.izin) {
    const y = retYaniti(deneme)
    return NextResponse.json(y.govde, { status: y.durum, headers: y.basliklar })
  }
  if (!parsed.success || !gizliEsit(parsed.data.secret, expected)) {
    return NextResponse.json({ error: 'Kurulum anahtarı hatalı.' }, { status: 403, headers: ONBELLEKSIZ })
  }
  await denemeBasarili(admin, deneme.denemeId)

  // 3) Test veritabanı etiketi. Yayın "test verisi" beyan ediyorsa (VERI_ORTAMI=test; üretim
  //    yayını hiçbir zaman beyan etmez) bu BOŞ veritabanı test veritabanı olarak işaretlenir.
  //    Buraya yalnız kurulumu tamamlanmamış veritabanı gelir: kurulmuş bir veritabanı (canlı
  //    dahil) uygulama içinden hiçbir yolla etiketlenemez. Kullanıcılardan ÖNCE yazılır:
  //    yazılamazsa kurulum yarım kalmaz, baştan çalıştırılır.
  if (veriBeyani() === 'test') {
    const { error: etiketHatasi } = await admin
      .from('app_settings')
      .upsert({ key: ORTAM_ANAHTARI, value: 'test', updated_at: new Date().toISOString() }, { onConflict: 'key' })
    if (etiketHatasi) {
      console.error('[kurulum] test etiketi yazılamadı:', etiketHatasi.message)
      return NextResponse.json(
        { error: 'Test veritabanı etiketi yazılamadı. Biraz sonra kurulumu yeniden çalıştırın.' },
        { status: 500, headers: ONBELLEKSIZ },
      )
    }
    ortamOnbelleginiTemizle()
  }

  const results: Array<{ email: string; role: string; tempPassword: string }> = []

  for (const seed of SEED_USERS) {
    const password = geciciSifre()
    const created = await admin.auth.admin.createUser({
      email: seed.email,
      password,
      email_confirm: true,
    })

    let userId = created.data.user?.id
    if (created.error) {
      // Kullanıcı zaten varsa (yarım kalan kurulum) şifresini yenile
      const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
      const existing = list?.users.find((u) => u.email?.toLowerCase() === seed.email)
      if (!existing) {
        return NextResponse.json(
          { error: `${seed.email} oluşturulamadı: ${created.error.message}` },
          { status: 500, headers: ONBELLEKSIZ },
        )
      }
      userId = existing.id
      const upd = await admin.auth.admin.updateUserById(userId, { password, email_confirm: true })
      if (upd.error) {
        return NextResponse.json(
          { error: `${seed.email} şifresi güncellenemedi: ${upd.error.message}` },
          { status: 500, headers: ONBELLEKSIZ },
        )
      }
      // O hesapla daha önce açılmış oturum varsa kapat
      await oturumlariKapat(admin, userId, 'kurulum')
    }

    const { error: profileError } = await admin.from('profiles').upsert(
      {
        id: userId!,
        email: seed.email,
        full_name: seed.fullName,
        role: seed.role,
        is_active: true,
        must_change_password: true,
        sessions_keep_id: null,
      },
      { onConflict: 'id' },
    )
    if (profileError) {
      return NextResponse.json(
        { error: `${seed.email} profili yazılamadı: ${profileError.message}` },
        { status: 500, headers: ONBELLEKSIZ },
      )
    }
    // Geçici şifrenin özeti: hesap yalnız bu şifreyle açılıp şifresi değiştirilebilir
    if (!(await isaretle(admin, userId!, password))) {
      return NextResponse.json(
        { error: `${seed.email} için geçici şifre kaydı yazılamadı. Kurulumu yeniden çalıştırın.` },
        { status: 500, headers: ONBELLEKSIZ },
      )
    }

    results.push({ email: seed.email, role: seed.role, tempPassword: password })
  }

  // "Tamamlandı" işareti yazılamazsa kurulum BİTMİŞ SAYILMAZ: uç anahtarla yeniden
  // çağrılabilir kalırdı. Şifreler de döndürülmez — yeniden çalıştırılınca yenileri üretilir.
  let isaretHatasi: string | null = null
  for (let tur = 0; tur < 2; tur++) {
    const { error } = await admin
      .from('app_settings')
      .upsert({ key: 'setup_completed', value: true, updated_at: new Date().toISOString() }, { onConflict: 'key' })
    isaretHatasi = error ? error.message : null
    if (!error) break
  }
  if (isaretHatasi) {
    console.error('[kurulum] tamamlandı işareti yazılamadı:', isaretHatasi)
    return NextResponse.json(
      { error: 'Kullanıcılar oluşturuldu ancak kurulum tamamlandı olarak işaretlenemedi. Biraz sonra kurulumu yeniden çalıştırın (şifreler yeniden üretilir).' },
      { status: 500, headers: ONBELLEKSIZ },
    )
  }

  await admin.from('audit_log').insert({
    actor_email: 'kurulum',
    entity_type: 'sistem',
    entity_id: 'setup',
    action: 'KURULUM_TAMAMLANDI',
    new_value: { users: results.map((r) => r.email) },
  })

  return NextResponse.json({ ok: true, users: results }, { headers: ONBELLEKSIZ })
}
