import { NextResponse } from 'next/server'
import { z } from 'zod'
import { apiSession } from '@/lib/auth'
import { gocEksikMi } from '@/lib/gocEksik'
import { SAAT_BICIMI } from '@/lib/gunluk/dilim'
import { createAdminSupabase } from '@/lib/supabase/admin'

export const runtime = 'nodejs'

// Yedek ve hatırlatma ayarları (yalnız yönetici). Yazma ve denetim kaydı veritabanında tek işlemdedir
// (0015: rpc_gunluk_ayar_yaz). "beklenen" = ekranın gördüğü son değişiklik anı; arada başkası
// değiştirdiyse hiçbir şey yazılmaz.

const Body = z.object({
  saatler: z.array(z.string().regex(SAAT_BICIMI)).min(1).max(4),
  gunler: z.array(z.number().int().min(1).max(7)).min(1),
  bekleme_dk: z.number().int().min(1).max(240),
  ses: z.boolean(),
  uyari_rolleri: z.array(z.enum(['yonetici', 'tahsilat_yoneticisi'])),
  hatirlatma_eposta: z.boolean(),
  alicilar: z.array(z.string().trim().toLowerCase().max(200).pipe(z.string().email())).max(20),
  beklenen: z.string().datetime({ offset: true }),
})

export async function POST(request: Request) {
  const session = await apiSession(['yonetici'])
  if (!session) return NextResponse.json({ error: 'Bu işlem için yetkiniz yok.' }, { status: 403 })

  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Ayarlar geçersiz. Saatleri ve e-posta adreslerini kontrol edin.' }, { status: 400 })

  const { beklenen, ...ayar } = parsed.data
  const { data, error } = await createAdminSupabase().rpc('rpc_gunluk_ayar_yaz', {
    p_ayar: ayar,
    p_beklenen: beklenen,
    p_actor_id: session.userId,
    p_actor_email: session.email,
  })
  if (error) {
    if (gocEksikMi('api/admin/gunluk-ayar', error)) return NextResponse.json({ error: 'Bu ekran için veritabanı güncellemesi gerekli (0015).' }, { status: 503 })
    console.error('api/admin/gunluk-ayar:', error)
    return NextResponse.json({ error: 'Ayarlar kaydedilemedi. Tekrar deneyin.' }, { status: 500 })
  }
  const sonuc = data as { ok: true; degisen: string[] } | { ok: false; neden: 'degisti' } | { ok: false; neden: 'alamayan_alici'; adresler: string[] }
  if (!sonuc.ok && sonuc.neden === 'alamayan_alici') {
    return NextResponse.json({ error: `Kapatılmış ya da Pazarlamacı olan hesap yedek alamaz: ${sonuc.adresler.join(', ')}. Hiçbir şey kaydedilmedi.` }, { status: 400 })
  }
  if (!sonuc.ok) {
    return NextResponse.json({ error: 'Ayarları bu sırada başka bir yönetici değiştirdi; hiçbir şey kaydedilmedi. Sayfa yenilendi, yeniden bakın.', kod: 'degisti' }, { status: 409 })
  }
  return NextResponse.json({ ok: true, degisen: sonuc.degisen })
}
