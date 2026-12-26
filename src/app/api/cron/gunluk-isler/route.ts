import { NextResponse } from 'next/server'
import { cronSecret } from '@/lib/env'
import { gocEksikMi } from '@/lib/gocEksik'
import { sonDilim, type DilimDuzeni, type GunlukAyar } from '@/lib/gunluk/dilim'
import { hatirlat } from '@/lib/gunluk/hatirlat'
import { gizliEsit } from '@/lib/guvenlik/gizli'
import { ortamDurumu } from '@/lib/ortamDogrula'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { yedekAl } from '@/lib/yedek/calistir'

export const runtime = 'nodejs'
export const maxDuration = 300
export const dynamic = 'force-dynamic'

// Günlük işler — Vercel zamanlayıcısı 5 dakikada bir çağırır (vercel.json → schedules). Saatler
// ayarlanabilir olduğu için zamanlayıcı dilimleri bilmez; uç "saati gelmiş ve yapılmamış iş var mı"
// diye bakar. Çoğu çağrı hiçbir iş yapmadan döner.
//
// Son geçen dilim için: yedek (bkz. src/lib/yedek/calistir.ts) ve açıksa hatırlatma e-postası. Dilim
// başına iş BİR kez yapılır; zamanlayıcının geç ya da çift gelen çağrısı zarar vermez. Başarısız
// yedek sonraki çağrılarda yeniden denenir (en çok 3 kez).
//
// Yalnız CRON_SECRET ile çağrılır: anahtar tanımlı değilse uç KAPALIDIR (gece hesabındaki "pencere"
// yolu burada yoktur; dışarıdan gelen biri yedek göndertemesin).

const ONBELLEKSIZ = { 'Cache-Control': 'no-store' }
const yanit = (govde: Record<string, unknown>, status = 200) => NextResponse.json(govde, { status, headers: ONBELLEKSIZ })

export async function GET(request: Request) {
  const anahtar = cronSecret()
  if (!anahtar || !gizliEsit(request.headers.get('authorization'), `Bearer ${anahtar}`)) return yanit({ error: 'Yetkisiz.' }, 401)

  // GET ile gelen zamanlanmış iş yazar: ara katmandaki kilit onu tutmaz (bkz. cron/gece-hesabi)
  if ((await ortamDurumu()).yazma === 'kilitli') return yanit({ error: 'Zamanlanmış işler canlı veriye bağlı önizlemede çalışmaz.' }, 403)

  const admin = createAdminSupabase()
  const simdi = new Date()
  try {
    const { data, error } = await admin.from('gunluk_ayar').select('dilimler, gunler, gun_baslangic, uyari_rolleri, hatirlatma_eposta').single()
    if (error) throw error
    const ayar = data as DilimDuzeni & Pick<GunlukAyar, 'uyari_rolleri' | 'hatirlatma_eposta'>
    const dilim = sonDilim(ayar, simdi)
    if (!dilim) return yanit({ ok: true, atlandi: 'Saati gelmiş dilim yok.' })

    const yedek = await yedekAl(admin, { gun: dilim.gun, dilim: dilim.saat, baslatan: 'sistem' })
    const hatirlatma = await hatirlat(admin, ayar, dilim, simdi)
    const basarisiz = yedek?.durum === 'hata' || hatirlatma === 'hata'
    return yanit({ ok: !basarisiz, dilim: `${dilim.gun} ${dilim.saat}`, yedek: yedek?.durum ?? 'yapılacak iş yok', hatirlatma }, basarisiz ? 500 : 200)
  } catch (e) {
    if (gocEksikMi('cron/gunluk-isler', e)) return yanit({ error: 'Günlük işler için veritabanı güncellemesi gerekli (0015).' }, 503)
    console.error('[gunluk-isler]', e)
    return yanit({ error: 'Günlük işler tamamlanamadı.' }, 500)
  }
}
