import { NextResponse } from 'next/server'
import { apiSession } from '@/lib/auth'
import { writeAudit } from '@/lib/db'
import { gocEksikMi } from '@/lib/gocEksik'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { elleYedek, yedekAl } from '@/lib/yedek/calistir'

export const runtime = 'nodejs'
export const maxDuration = 300

// "Şimdi yedek gönder": zamanlayıcının aldığı yedeğin aynısı, elle. Dilimlerin yedeğini etkilemez.

export async function POST() {
  const session = await apiSession(['yonetici'])
  if (!session) return NextResponse.json({ error: 'Bu işlem için yetkiniz yok.' }, { status: 403 })

  const admin = createAdminSupabase()
  try {
    const sonuc = await yedekAl(admin, elleYedek(session.email))
    if (!sonuc) return NextResponse.json({ error: 'Şu anda bir yedek alınıyor. Bitmesini bekleyin.' }, { status: 409 })
    await writeAudit(admin, [
      { actorId: session.userId, actorEmail: session.email, entityType: 'yedek', entityId: sonuc.id, action: 'YEDEK_ELLE', newValue: { sonuc: sonuc.durum, alici_sayisi: sonuc.aliciSayisi } },
    ])
    return NextResponse.json({ ok: sonuc.durum !== 'hata', durum: sonuc.durum, aliciSayisi: sonuc.aliciSayisi, hata: sonuc.hata })
  } catch (e) {
    if (gocEksikMi('api/admin/yedek', e)) return NextResponse.json({ error: 'Yedek için veritabanı güncellemesi gerekli (0015).' }, { status: 503 })
    console.error('api/admin/yedek:', e)
    return NextResponse.json({ error: 'Yedek alınamadı. Tekrar deneyin.' }, { status: 500 })
  }
}
