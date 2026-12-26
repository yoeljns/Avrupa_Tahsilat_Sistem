import { NextResponse } from 'next/server'
import { apiSession, isStaffRole, oturumDurumu } from '@/lib/auth'
import { todayISO } from '@/lib/format'
import { gocEksikMi } from '@/lib/gocEksik'
import { uyariYaniti, type UyariYaniti } from '@/lib/gunluk/uyari'
import { ortamDurumu } from '@/lib/ortamDogrula'
import { gunlukIsler } from '@/lib/queries'
import { createServerSupabase } from '@/lib/supabase/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// İrsaliye uyarısının durumu: açık uygulama dakikada bir sorar (IrsaliyeUyarisi). Kural sunucudadır;
// sayfayı yenilemek ya da başka cihazdan girmek uyarıyı atlatmaz.

export async function GET() {
  const session = await apiSession(['yonetici', 'tahsilat_yoneticisi'])
  if (!session) {
    // 403 pencereyi 10 dakika susturur. Oturum yalnız o an okunamadıysa ekran bir dakika sonra yeniden sormalıdır
    const o = await oturumDurumu()
    const gecici = o.durum === 'hata' || (o.durum === 'var' && isStaffRole(o.profil.role) && !o.profil.mustChangePassword)
    if (gecici) return NextResponse.json({ error: 'Uyarı durumu okunamadı.' }, { status: 503 })
    return NextResponse.json({ error: 'Bu işlem için yetkiniz yok.' }, { status: 403 })
  }

  const kapali: UyariYaniti = { durum: 'kapali' }
  // Önizlemede yanıt yazılamaz: kapatılamayan bir pencere açılmaz
  if ((await ortamDurumu()).yazma === 'kilitli') return NextResponse.json(kapali)
  try {
    const veri = await gunlukIsler(await createServerSupabase(), todayISO())
    return NextResponse.json(veri ? uyariYaniti(veri, session.role, new Date()) : kapali)
  } catch (e) {
    if (gocEksikMi('api/uyari/durum', e)) return NextResponse.json(kapali)
    console.error('api/uyari/durum:', e)
    return NextResponse.json({ error: 'Uyarı durumu okunamadı.' }, { status: 500 })
  }
}
