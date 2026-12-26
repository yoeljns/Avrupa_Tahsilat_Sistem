import { NextResponse } from 'next/server'
import { apiSession } from '@/lib/auth'
import { kapsamOku } from '@/lib/borclar/istek'
import { gocEksikMi } from '@/lib/gocEksik'
import { gecikmeDokumu } from '@/lib/queries'
import { createServerSupabase } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

// Gecikme dökümü: gecikmiş borcun (vade < bugün, kalan > 0) vade ayı × firma × taraf
// toplamları. Borçlar sayfasında bir "gecikmiş" rakamına tıklanınca çağrılır; sayfa
// açılışına sorgu eklemez.
//
// Bütün roller çağırabilir. Veri KULLANICININ oturumuyla okunur (RLS): pazarlamacı
// yalnız kendisine atanmış firmaları alır. Yalnız okur.
// Parametreler: bugun (zorunlu), taraf, kategori (yinelenebilir), firma, vadeBas, vadeSon.

export async function GET(req: Request) {
  const session = await apiSession()
  if (!session) return NextResponse.json({ error: 'Oturum gerekli. Lütfen yeniden giriş yapın.' }, { status: 401 })

  const kapsam = kapsamOku(new URL(req.url).searchParams)
  if (!kapsam) return NextResponse.json({ error: 'Geçersiz istek.' }, { status: 400 })

  try {
    const veri = await gecikmeDokumu(await createServerSupabase(), kapsam)
    return NextResponse.json(veri, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    // Asıl hata sunucu günlüğüne yazılır; yanıt ham veritabanı iletisi taşımaz
    if (gocEksikMi('borclar/gecikme', e)) {
      return NextResponse.json(
        { error: 'Veritabanı güncellemesi (0012) henüz uygulanmamış; gecikme dökümü şimdilik açılamıyor.', kod: 'goc_gerekli' },
        { status: 503 },
      )
    }
    console.error('borclar/gecikme:', e)
    return NextResponse.json({ error: 'Gecikme dökümü alınamadı. Lütfen tekrar deneyin.' }, { status: 500 })
  }
}
