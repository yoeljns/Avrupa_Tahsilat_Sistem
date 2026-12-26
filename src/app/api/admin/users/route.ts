import type { SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { apiSession, isSahip } from '@/lib/auth'
import { writeAudit } from '@/lib/db'
import { denemeleriSil } from '@/lib/guvenlik/denemeSiniri'
import { geciciSifre } from '@/lib/guvenlik/geciciSifre'
import { oturumlariKapat } from '@/lib/guvenlik/oturumKapat'
import { isaretiGeriAl, isaretle } from '@/lib/guvenlik/sifirlamaIsareti'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { alicidanCikar } from '@/lib/yedek/alicilar'

export const runtime = 'nodejs'

// Kullanıcı yönetimi — yalnız YÖNETİCİ.
// Tahsilat Yöneticisi rolü de buradan atanır (yy@ panelden istediği kişiye verir).
//
// GÜVENLİK:
//  * Yeni hesap ve sıfırlanan şifre GEÇİCİDİR: kullanıcı ilk girişte değiştirmek
//    zorundadır (profiles.must_change_password).
//  * Şifre sıfırlama ve pasifleştirme kullanıcının AÇIK BÜTÜN OTURUMLARINI anında
//    kapatır (rpc_oturumlari_kapat). Pasif hesap kimlik sunucusunda da yasaklanır:
//    şifresi doğru olsa bile jeton alamaz.
//  * Aynı iki işlem hesabın giriş denemesi kayıtlarını da siler: hatalı denemelerden
//    doğan kilit kalkar (kullanıcı yeni geçici şifresiyle hemen girebilir) ve hesap
//    için tanınan cihaz / adres güveni sıfırlanır.
//  * Sıra önemlidir: profil ÖNCE yazılır, şifre SONRA değişir. Tersi olsaydı profil
//    yazılamadığında şifre kimsenin görmediği bir değere dönmüş olurdu.
//  * Verilen geçici şifrenin ÖZETİ "sıfırlama işareti" olarak saklanır
//    (guvenlik/sifirlamaIsareti.ts). İşaret durdukça hesap veri göremez; giriş ve
//    şifre değişimi yalnız O geçici şifreyle yapılabilir. Böylece sıfırlamayla aynı
//    anda süren bir "şifremi değiştir" isteği geçici şifreyi ezse bile, eski şifreyi
//    bilen kişi hesabı kullanamaz (geçici şifre çalışmıyorsa yeniden sıfırlanır).
//  * Kimlik sunucusunda aynı e-postayla PROFİLSİZ bir hesap varsa (dışarıdan
//    kendi kendine açılmış kayıt) silinir ve temiz hesap açılır — o kaydı açanın
//    şifresi ya da oturumu yeni hesaba taşınmaz.
//  * Kapatılan ya da Pazarlamacı yapılan hesap yedek e-postasının alıcılarından da çıkar
//    (yedek bütün firmaların verisini taşır; yedek/alicilar.ts).

/** Kimlik sunucusundaki yasak süresi: ~100 yıl (kaldırmak için 'none') */
const YASAK_SURESI = '876000h'

const CreateBody = z.object({
  action: z.literal('create'),
  email: z.string().email('Geçerli bir e-posta girin.').max(200),
  fullName: z.string().max(120).optional(),
  role: z.enum(['yonetici', 'tahsilat_yoneticisi', 'pazarlamaci']),
})

const UpdateBody = z.object({
  action: z.literal('update'),
  userId: z.string().uuid(),
  role: z.enum(['yonetici', 'tahsilat_yoneticisi', 'pazarlamaci']).optional(),
  isActive: z.boolean().optional(),
  resetPassword: z.boolean().optional(),
})

const Body = z.discriminatedUnion('action', [CreateBody, UpdateBody])

function zatenKayitli(hata: { status?: number; code?: string; message?: string }): boolean {
  return hata.code === 'email_exists' || hata.code === 'user_already_exists' || /already (been )?registered|already exists/i.test(hata.message ?? '')
}

/** Kimlik sunucusunda e-postası verilen hesabın kimliği (yoksa null). */
async function authKullaniciBul(admin: SupabaseClient, email: string): Promise<string | null> {
  for (let sayfa = 1; sayfa <= 20; sayfa++) {
    const { data, error } = await admin.auth.admin.listUsers({ page: sayfa, perPage: 1000 })
    if (error) throw new Error(error.message)
    const bulunan = data.users.find((u) => (u.email ?? '').toLowerCase() === email)
    if (bulunan) return bulunan.id
    if (data.users.length < 1000) return null
  }
  return null
}

export async function POST(request: Request) {
  const session = await apiSession(['yonetici'])
  if (!session) return NextResponse.json({ error: 'Bu işlem yalnız yönetici tarafından yapılabilir.' }, { status: 403 })

  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Geçersiz istek.' }, { status: 400 })
  }
  const body = parsed.data
  const admin = createAdminSupabase()

  if (body.action === 'create') {
    const email = body.email.trim().toLowerCase()
    const { data: mevcutProfil, error: profilOkuHatasi } = await admin.from('profiles').select('id').eq('email', email).maybeSingle()
    if (profilOkuHatasi) return NextResponse.json({ error: 'Kullanıcılar okunamadı: ' + profilOkuHatasi.message }, { status: 500 })
    if (mevcutProfil) return NextResponse.json({ error: 'Bu e-posta ile bir kullanıcı zaten var.' }, { status: 409 })

    const password = geciciSifre()
    let created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
    if (created.error && zatenKayitli(created.error)) {
      // Kimlik sunucusunda profilsiz bir hesap var: sil ve temiz hesap aç
      let eskiId: string | null
      try {
        eskiId = await authKullaniciBul(admin, email)
      } catch (e) {
        return NextResponse.json({ error: 'Mevcut kayıt okunamadı: ' + (e instanceof Error ? e.message : '') }, { status: 500 })
      }
      if (eskiId) {
        const { data: eskiProfil } = await admin.from('profiles').select('id').eq('id', eskiId).maybeSingle()
        if (eskiProfil) return NextResponse.json({ error: 'Bu e-posta ile bir kullanıcı zaten var.' }, { status: 409 })
        const silme = await admin.auth.admin.deleteUser(eskiId)
        if (silme.error) return NextResponse.json({ error: 'Eski kayıt silinemedi: ' + silme.error.message }, { status: 500 })
        created = await admin.auth.admin.createUser({ email, password, email_confirm: true })
      }
    }
    if (created.error || !created.data.user) {
      return NextResponse.json({ error: 'Kullanıcı oluşturulamadı: ' + (created.error?.message ?? 'bilinmeyen hata') }, { status: 400 })
    }
    const { error: profileError } = await admin.from('profiles').upsert(
      {
        id: created.data.user.id,
        email,
        full_name: body.fullName ?? null,
        role: body.role,
        is_active: true,
        must_change_password: true,
        sessions_valid_after: null,
        sessions_keep_id: null,
      },
      { onConflict: 'id' },
    )
    // Geçici şifrenin özeti (sıfırlama işareti) yazılamazsa hesap açılmış sayılmaz
    const isaret = profileError ? null : await isaretle(admin, created.data.user.id, password)
    if (profileError || !isaret) {
      // Yarım hesap bırakma: az önce açılan kimlik sunucusu kaydını geri al (profil onunla birlikte silinir)
      const geriAl = await admin.auth.admin.deleteUser(created.data.user.id)
      if (geriAl.error) console.error('[kullanici] yarım kalan kayıt silinemedi:', geriAl.error.message)
      return NextResponse.json({ error: profileError ? 'Profil yazılamadı: ' + profileError.message : 'Kullanıcı oluşturulamadı. Biraz sonra yeniden deneyin.' }, { status: 500 })
    }
    await writeAudit(admin, [
      {
        actorEmail: session.email,
        entityType: 'kullanici',
        entityId: email,
        action: 'KULLANICI_OLUSTURMA',
        newValue: { role: body.role },
      },
    ])
    const yedek = body.role === 'pazarlamaci' ? await alicidanCikar(admin, email, session, 'Pazarlamacı hesabı açıldı') : {}
    return NextResponse.json({ ok: true, tempPassword: password, ...yedek })
  }

  // update
  const { data: target } = await admin.from('profiles').select('id, email, role, is_active').eq('id', body.userId).maybeSingle()
  if (!target) return NextResponse.json({ error: 'Kullanıcı bulunamadı.' }, { status: 404 })
  // Sistemin sahibinin hesabına (rol, durum, şifre) yalnız kendisi dokunabilir
  if (isSahip(target.email) && !isSahip(session.email)) {
    return NextResponse.json({ error: 'Bu hesap sistemin sahibine aittir; yalnız kendisi değiştirebilir.' }, { status: 403 })
  }
  if (target.id === session.userId && (body.isActive === false || (body.role && body.role !== 'yonetici'))) {
    return NextResponse.json({ error: 'Kendi yönetici hesabınızı pasifleştiremez veya rolünüzü düşüremezsiniz.' }, { status: 400 })
  }
  if (target.id === session.userId && body.resetPassword) {
    return NextResponse.json({ error: 'Kendi şifrenizi Hesap sayfasından değiştirin.' }, { status: 400 })
  }

  const updates: Record<string, unknown> = {}
  const audits: Array<{ action: string; field?: string; oldValue?: unknown; newValue?: unknown }> = []
  if (body.role && body.role !== target.role) {
    updates.role = body.role
    audits.push({ action: 'ROL_DEGISIKLIGI', field: 'rol', oldValue: target.role, newValue: body.role })
  }
  const pasiflesiyor = body.isActive === false && target.is_active
  const aktiflesiyor = body.isActive === true && !target.is_active
  if (pasiflesiyor || aktiflesiyor) {
    updates.is_active = aktiflesiyor
    audits.push({ action: aktiflesiyor ? 'AKTIFLESTIRME' : 'PASIFLESTIRME', field: 'aktif', oldValue: target.is_active, newValue: aktiflesiyor })
  }
  if (audits.length === 0 && !body.resetPassword) return NextResponse.json({ error: 'Değişiklik yok.' }, { status: 400 })

  // Aktifleştirme: önce kimlik sunucusundaki yasak kalkar (kalkmazsa hesap giremez → işlem durur)
  if (aktiflesiyor) {
    const ac = await admin.auth.admin.updateUserById(body.userId, { ban_duration: 'none' })
    if (ac.error) return NextResponse.json({ error: 'Hesap etkinleştirilemedi: ' + ac.error.message }, { status: 500 })
  }

  const denetimYaz = () =>
    writeAudit(
      admin,
      audits.map((a) => ({ ...a, actorEmail: session.email, entityType: 'kullanici', entityId: target.email })),
    )

  // Profil ÖNCE: rol / durum. Yazılamazsa şifreye dokunulmaz.
  if (Object.keys(updates).length > 0) {
    const { error } = await admin.from('profiles').update(updates).eq('id', body.userId)
    if (error) return NextResponse.json({ error: 'Güncellenemedi: ' + error.message }, { status: 500 })
  }

  // Şifre sıfırlama: ÖNCE işaret ("şifre değiştirmeli" + geçici şifrenin özeti; tek işlem),
  // SONRA şifre. Şifre değiştirilemezse işaret geri alınır: kullanıcı eski şifresiyle girer
  // ve değiştirmesi istenir (zararsız).
  let newPassword: string | undefined
  if (body.resetPassword) {
    newPassword = geciciSifre()
    const isaret = await isaretle(admin, body.userId, newPassword)
    if (!isaret) {
      if (audits.length > 0) await denetimYaz()
      return NextResponse.json({ error: 'Şifre sıfırlanamadı. Biraz sonra yeniden deneyin.' }, { status: 500 })
    }
    const upd = await admin.auth.admin.updateUserById(body.userId, { password: newPassword })
    if (upd.error) {
      await isaretiGeriAl(admin, body.userId, isaret)
      if (audits.length > 0) await denetimYaz()
      return NextResponse.json({ error: 'Şifre sıfırlanamadı: ' + upd.error.message }, { status: 500 })
    }
    audits.push({ action: 'SIFRE_SIFIRLAMA' })
  }

  // Şifre sıfırlama / pasifleştirme: açık bütün oturumlar HEMEN kapanır; hesabın giriş
  // denemesi kayıtları silinir (kilit kalkar, tanınan cihaz / adres güveni sıfırlanır)
  const uyarilar: string[] = []
  if (body.resetPassword || pasiflesiyor) {
    if (!(await oturumlariKapat(admin, body.userId, 'kullanici'))) {
      uyarilar.push('Açık oturumlar hemen kapatılamadı; en geç bir saat içinde kendiliğinden sona erer.')
    }
    if (!(await denemeleriSil(admin, [target.email, target.id])) && body.resetPassword) {
      uyarilar.push('Hesabın önceki hatalı giriş denemeleri silinemedi; kullanıcı kilitliyse 15 dakika beklemesi gerekebilir.')
    }
  }
  // Pasifleştirme: uygulama kapısı profildir (yukarıda kapandı); kimlik sunucusu yasağı ikinci kattır
  if (pasiflesiyor) {
    const yasak = await admin.auth.admin.updateUserById(body.userId, { ban_duration: YASAK_SURESI })
    if (yasak.error) console.error('[kullanici] kimlik sunucusu yasağı konamadı:', yasak.error.message)
  }

  await denetimYaz()
  const yedek = pasiflesiyor || updates.role === 'pazarlamaci' ? await alicidanCikar(admin, target.email, session, pasiflesiyor ? 'Hesap kapatıldı' : 'Hesap Pazarlamacı yapıldı') : {}
  if (yedek.uyari) uyarilar.push(yedek.uyari)
  return NextResponse.json({ ok: true, tempPassword: newPassword, bilgi: yedek.bilgi, ...(uyarilar.length > 0 ? { uyari: uyarilar.join(' ') } : {}) })
}
