import { NextResponse } from 'next/server'
import { z } from 'zod'
import { apiSession } from '@/lib/auth'
import { gocEksikMi } from '@/lib/gocEksik'
import { createAdminSupabase } from '@/lib/supabase/admin'

export const runtime = 'nodejs'
export const maxDuration = 60

// Listeden toplu sorumlu atama. Liste (dosya ya da yapıştırılan metin) TARAYICIDA okunur ve
// eşleştirilir (src/lib/sorumlu/); buraya yalnız kullanıcının onayladığı atamalar gelir.
// Denetim ve yazma veritabanında TEK işlemdedir (0014: rpc_sorumlu_toplu_ata): ya hepsi ya
// hiçbiri. "eski" = önizlemede görünen sorumlu; arada değiştiyse hiçbir şey yazılmaz.

const eposta = z.string().trim().toLowerCase().max(200)
const Body = z.object({
  atamalar: z
    .array(z.object({ firmId: z.guid(), email: eposta.pipe(z.string().email()), eski: eposta.nullable() }))
    .min(1)
    .max(1000)
    .refine((l) => new Set(l.map((a) => a.firmId.toLowerCase())).size === l.length),
})

/** Veritabanının ret nedeni → kullanıcıya ileti (409: ekran eski veriyle açılmış) */
const RET_ILETISI: Record<string, string> = {
  veri_degisti: 'Bu sırada bazı firmaların sorumlusu değişti; hiçbir atama yapılmadı. Liste yenilendi, önizlemeye yeniden bakın.',
  firma_yok: 'Listedeki bazı firmalar artık yok; hiçbir atama yapılmadı. Liste yenilendi, önizlemeye yeniden bakın.',
  hedef_gecersiz: 'Seçilen sorumlulardan biri artık etkin bir pazarlamacı hesabı değil; hiçbir atama yapılmadı.',
}

export async function POST(request: Request) {
  const session = await apiSession(['yonetici', 'tahsilat_yoneticisi'])
  if (!session) return NextResponse.json({ error: 'Bu işlem için yetkiniz yok.' }, { status: 403 })

  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Geçersiz istek.' }, { status: 400 })

  const { data, error } = await createAdminSupabase().rpc('rpc_sorumlu_toplu_ata', {
    p_atamalar: parsed.data.atamalar.map((a) => ({ firm_id: a.firmId, email: a.email, eski: a.eski || null })),
    p_actor_id: session.userId,
    p_actor_email: session.email,
  })
  if (error) {
    if (gocEksikMi('api/admin/sorumlu/toplu', error)) {
      return NextResponse.json({ error: 'Toplu atama için veritabanı güncellemesi gerekli (0014).', kod: 'goc_gerekli' }, { status: 503 })
    }
    console.error('api/admin/sorumlu/toplu:', error)
    return NextResponse.json({ error: 'Sorumlular atanamadı; hiçbir firma değişmedi. Tekrar deneyin.' }, { status: 500 })
  }

  const sonuc = data as { ok: boolean; neden?: string; degisen?: number; ayni?: number }
  if (!sonuc.ok) {
    const kod = sonuc.neden ?? 'reddedildi'
    return NextResponse.json({ error: RET_ILETISI[kod] ?? 'Atama kabul edilmedi; hiçbir firma değişmedi.', kod }, { status: 409 })
  }
  return NextResponse.json({ ok: true, degisen: sonuc.degisen ?? 0, ayni: sonuc.ayni ?? 0 })
}
