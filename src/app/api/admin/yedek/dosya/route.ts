import { NextResponse } from 'next/server'
import { z } from 'zod'
import { apiSession } from '@/lib/auth'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { dosyaAkisi, type SakliDosya } from '@/lib/yedek/depo'

export const runtime = 'nodejs'
export const maxDuration = 60

// Sunucudaki yedek dosyasını indirir (yalnız yönetici). Dosyanın yeri istekten değil yedeğin kendi
// kaydından okunur: bu uçtan yalnız kayıtlı yedek dosyaları alınabilir.

const Sorgu = z.object({ id: z.guid(), ad: z.string().max(200) })

export async function GET(request: Request) {
  const session = await apiSession(['yonetici'])
  if (!session) return NextResponse.json({ error: 'Bu işlem için yetkiniz yok.' }, { status: 403 })

  const parsed = Sorgu.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) return NextResponse.json({ error: 'Geçersiz istek.' }, { status: 400 })

  const admin = createAdminSupabase()
  const { data, error } = await admin.from('yedekler').select('dosyalar, dosyalar_silindi').eq('id', parsed.data.id).maybeSingle()
  if (error) {
    console.error('api/admin/yedek/dosya:', error)
    return NextResponse.json({ error: 'Yedek okunamadı. Tekrar deneyin.' }, { status: 500 })
  }
  const dosya = (data?.dosyalar as SakliDosya[] | undefined)?.find((d) => d.ad === parsed.data.ad)
  if (!dosya) return NextResponse.json({ error: 'Yedek dosyası bulunamadı.' }, { status: 404 })
  if (data?.dosyalar_silindi) return NextResponse.json({ error: 'Saklama süresi dolduğu için bu dosya silindi.' }, { status: 410 })

  const akis = await dosyaAkisi(admin, dosya)
  if (!akis) return NextResponse.json({ error: 'Dosya sunucudan okunamadı. Tekrar deneyin.' }, { status: 502 })
  return new Response(akis, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${dosya.ad}"`,
      'Content-Length': String(dosya.boyut),
      'Cache-Control': 'no-store',
    },
  })
}
