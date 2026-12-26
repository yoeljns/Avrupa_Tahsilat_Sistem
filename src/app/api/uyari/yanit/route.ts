import { NextResponse } from 'next/server'
import { z } from 'zod'
import { apiSession } from '@/lib/auth'
import { createAdminSupabase } from '@/lib/supabase/admin'

export const runtime = 'nodejs'

// Uyarı penceresindeki düğme: bekleme süresi bu yanıtın anından sayılır (yalnız yanıtlayan için).
// Kim, ne zaman, hangi düğme: kaydı uyari_yanitlari tablosudur (denetim kaydına ayrıca yazılmaz).

const Body = z.object({
  dilimZamani: z.string().datetime(),
  secim: z.enum(['simdi_yukle', 'yapiliyor']),
})

export async function POST(request: Request) {
  const session = await apiSession(['yonetici', 'tahsilat_yoneticisi'])
  if (!session) return NextResponse.json({ error: 'Bu işlem için yetkiniz yok.' }, { status: 403 })

  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Geçersiz istek.' }, { status: 400 })

  const { error } = await createAdminSupabase()
    .from('uyari_yanitlari')
    .insert({ dilim_zamani: parsed.data.dilimZamani, kullanici: session.userId, eposta: session.email, secim: parsed.data.secim })
  if (error) {
    console.error('api/uyari/yanit:', error)
    return NextResponse.json({ error: 'Yanıtınız kaydedilemedi. Tekrar deneyin.' }, { status: 500 })
  }
  return NextResponse.json({ ok: true })
}
