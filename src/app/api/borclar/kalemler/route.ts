import { NextResponse } from 'next/server'
import { apiSession } from '@/lib/auth'
import { kapsamOku } from '@/lib/borclar/istek'
import { gocEksikMi } from '@/lib/gocEksik'
import { taksitKalemleri } from '@/lib/queries'
import { createServerSupabase } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

// Taksit kalemleri: bir firmanın bir vade aralığındaki taksitleri (fiş no, irsaliye
// tarihi, vade, kategori, borç, ödenen, kalan). Borçlar sayfasında bir haftaya ya da
// gecikme dökümündeki bir aya tıklanınca çağrılır.
//
// Bütün roller çağırabilir. Veri KULLANICININ oturumuyla okunur (RLS): yetki dışı
// firmada `firma` null, kalemler boş gelir. Yalnız okur.
// Parametreler: bugun ve firma (zorunlu), taraf, kategori (yinelenebilir), vadeBas,
// vadeSon, gecikmis=1 (yalnız gecikmiş kalemler).

export async function GET(req: Request) {
  const session = await apiSession()
  if (!session) return NextResponse.json({ error: 'Oturum gerekli. Lütfen yeniden giriş yapın.' }, { status: 401 })

  const kapsam = kapsamOku(new URL(req.url).searchParams)
  const firmId = kapsam?.firmId
  if (!kapsam || !firmId) return NextResponse.json({ error: 'Geçersiz istek.' }, { status: 400 })

  try {
    const veri = await taksitKalemleri(await createServerSupabase(), { ...kapsam, firmId }, kapsam.yalnizGecikmis)
    return NextResponse.json(veri, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (e) {
    // Asıl hata sunucu günlüğüne yazılır; yanıt ham veritabanı iletisi taşımaz
    if (gocEksikMi('borclar/kalemler', e)) {
      return NextResponse.json(
        { error: 'Veritabanı güncellemesi (0012) henüz uygulanmamış; kalem listesi şimdilik açılamıyor.', kod: 'goc_gerekli' },
        { status: 503 },
      )
    }
    console.error('borclar/kalemler:', e)
    return NextResponse.json({ error: 'Kalem listesi alınamadı. Lütfen tekrar deneyin.' }, { status: 500 })
  }
}
