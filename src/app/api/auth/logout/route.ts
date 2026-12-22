import { cookies, headers } from 'next/headers'
import { NextResponse } from 'next/server'
import { oturumDurumu } from '@/lib/auth'
import { httpsMi, sertCerez } from '@/lib/guvenlik/cerez'
import { oturumlariKapat } from '@/lib/guvenlik/oturumKapat'
import { oturumCerezleri } from '@/lib/jeton'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { createServerSupabase } from '@/lib/supabase/server'

export const runtime = 'nodejs'

// ÇIKIŞ: kullanıcının BÜTÜN oturumlarını kapatır ve bu tarayıcıdaki oturum
// çerezlerini siler.
//  * Kimlik sunucusunda oturumlar sonlanır → yenileme jetonları geçersiz.
//  * Hesabın oturum sınırı ilerletilir (rpc_oturumlari_kapat) → o ana dek verilmiş
//    ERİŞİM jetonları da hemen geçersiz. Bu olmasaydı kopyalanmış bir oturum çerezi,
//    kullanıcı çıkış yaptıktan sonra da bir saate kadar kullanılabilirdi.
//  * Oturum zaten geçersizse (süresi dolmuş, başka yerden kapatılmış) ya da kimlik
//    sunucusuna ulaşılamıyorsa da çerezler silinir.
//  * Yanıttaki `tamKapandi`: bütün oturumların HEMEN kapandığı doğrulanamadıysa false
//    (veritabanına ulaşılamadı). O durumda başka bir cihazdaki oturumun kapanması bir
//    saate kadar sürebilir; arayüz kullanıcıyı bilgilendirir.
export async function POST() {
  const o = await oturumDurumu()
  const supabase = await createServerSupabase()
  // Kimin oturumları kapatılacak: profil okunabildiyse oradan. Okunamadıysa (veritabanı
  // hatası) kimlik, kimlik sunucusunun DOĞRULADIĞI jetondan alınır — çerezdeki
  // doğrulanmamış değerden değil (başkasının kimliğini yazan biri onun oturumlarını
  // kapattıramasın).
  let userId: string | null = o.durum === 'var' ? o.profil.userId : null
  if (o.durum === 'hata') {
    const { data } = await supabase.auth.getUser()
    userId = data.user?.id ?? null
  }
  const { error } = await supabase.auth.signOut()
  if (error) console.error('[cikis] kimlik sunucusunda oturum kapatılamadı:', error.message)

  // 'yok': geçerli oturum zaten yok → kapatılacak bir şey de yok
  let tamKapandi = o.durum === 'yok'
  if (userId) {
    try {
      tamKapandi = await oturumlariKapat(createAdminSupabase(), userId, 'cikis')
    } catch (e) {
      console.error('[cikis] oturum sınırı konamadı:', e instanceof Error ? e.message : e)
      tamKapandi = false
    }
  }

  // Kimlik sunucusu hata verdiyse istemci kitaplığı çerezleri bırakır: burada kesin silinir
  const depo = await cookies()
  const https = httpsMi((await headers()).get('x-forwarded-proto'))
  for (const c of oturumCerezleri(depo.getAll().map((x) => ({ name: x.name, value: x.value })))) {
    if (c.value !== '') depo.set(c.name, '', sertCerez({ maxAge: 0 }, https))
  }
  return NextResponse.json({ ok: true, tamKapandi }, { headers: { 'Cache-Control': 'no-store' } })
}
