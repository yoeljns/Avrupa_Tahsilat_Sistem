import { NextResponse } from 'next/server'
import { apiSession } from '@/lib/auth'
import { todayISO } from '@/lib/format'
import { yayinOrtami, type Veri } from '@/lib/ortam'
import { veriEtiketiOku } from '@/lib/ortamDogrula'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { tohumYukle } from '@/lib/tohum/yukle'

export const runtime = 'nodejs'
export const maxDuration = 120

// Uydurma veri yükleme — YALNIZ test veritabanı.
//
// Dört ayrı engel, biri atlansa da diğerleri tutar:
//   1) Ara katman: canlı veriye bağlı önizlemede hiçbir yazma isteği geçmez (bkz. middleware.ts).
//   2) Yalnız yönetici.
//   3) Üretim yayınında bu uç yoktur (404).
//   4) Veritabanının KENDİ etiketi "test" olmalı. Etiket bellekten değil, her çağrıda
//      veritabanından okunur: yanlış veritabanına bağlanmış bir yayın uydurma veri yazamaz.
// Yükleme yalnız ekler ve günceller; hiçbir kaydı silmez (bkz. lib/tohum/yukle.ts).

const ONBELLEKSIZ = { 'Cache-Control': 'no-store' }

export async function POST() {
  const session = await apiSession(['yonetici'])
  if (!session) return NextResponse.json({ error: 'Bu işlem için yetkiniz yok.' }, { status: 403, headers: ONBELLEKSIZ })

  if (yayinOrtami() === 'canli') return NextResponse.json({ error: 'Bulunamadı.' }, { status: 404, headers: ONBELLEKSIZ })

  const admin = createAdminSupabase()
  let etiket: Veri
  try {
    etiket = await veriEtiketiOku(admin)
  } catch {
    return NextResponse.json({ error: 'Veritabanının ortam etiketi okunamadı. Biraz sonra yeniden deneyin.' }, { status: 503, headers: ONBELLEKSIZ })
  }
  if (etiket !== 'test') {
    return NextResponse.json(
      { error: 'Bu veritabanı test veritabanı olarak işaretli değil. Uydurma veri yalnız test veritabanına yüklenir.' },
      { status: 409, headers: ONBELLEKSIZ },
    )
  }

  try {
    const sonuc = await tohumYukle(admin, { bugun: todayISO(), actorId: session.userId, actorEmail: session.email })
    return NextResponse.json({ ok: true, sonuc }, { headers: ONBELLEKSIZ })
  } catch (e) {
    return NextResponse.json({ error: 'Uydurma veri yüklenemedi: ' + (e instanceof Error ? e.message : String(e)) }, { status: 500, headers: ONBELLEKSIZ })
  }
}
