import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { supabaseAnonKey, supabaseUrl } from '@/lib/env'
import { excelSinamasi, pdfSinamasi } from '@/lib/export/belgeSinamasi'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// SAĞLIK / HIZ KONTROLÜ (herkese açık, veri döndürmez): uygulamanın koştuğu
// bölge ve veritabanına gidiş-dönüş süresi. Yavaşlık şikâyetinde ilk bakılacak
// yer: aynı bölgedeyse HTTPS turu ~30-40 ms, okyanus aşırıysa ~100+ ms olur.
//
// ?belge=1 → belge kütüphanelerinin öz-sınaması: UYDURMA örnek veriden küçük bir
// Excel ve bir PDF dosyası üretilir, yalnız boyutları döner (gerçek veri yok).
// Yayından sonra kütüphanelerin ve yazı tipinin sunucuda yüklendiğini oturum
// açmadan doğrulamak içindir.
//
// Uç oturumsuz çağrılabildiği için ölçümler SUNUCU ÖRNEĞİ BAŞINA önbelleklenir:
// art arda gelen istekler veritabanını ve işlemciyi yormaz. BAŞARISIZ sonuç da
// (daha kısa süre) önbellekte kalır: arıza sırasında her istek yeniden denemez.
// Hata ayrıntısı dışarı verilmez (sunucu günlüğüne yazılır).

const OLCUM_OMRU_MS = 30_000
const BELGE_OMRU_MS = 5 * 60_000
const HATALI_OLCUM_OMRU_MS = 5_000
const HATALI_BELGE_OMRU_MS = 30_000

interface Olcum {
  turlar: number[]
  hata: boolean
}
type BelgeSonucu = { excel: Awaited<ReturnType<typeof excelSinamasi>>; pdf: Awaited<ReturnType<typeof pdfSinamasi>> }

let sonOlcum: Kayit<Olcum> | null = null
let sonBelge: Kayit<BelgeSonucu> | null = null

async function olc(): Promise<Olcum> {
  try {
    const supabase = createClient(supabaseUrl(), supabaseAnonKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const turlar: number[] = []
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now()
      // Oturumsuz, veri okumayan tur: yalnız süre ölçülür
      const { error } = await supabase.rpc('rpc_saglik')
      if (error) throw new Error(error.message)
      turlar.push(Math.round(performance.now() - t0))
    }
    return { turlar, hata: false }
  } catch (e) {
    console.error('[saglik] veritabanı turu başarısız:', e instanceof Error ? e.message : e)
    return { turlar: [], hata: true }
  }
}

interface Kayit<T> {
  /** bu andan sonra yeniden üretilir */
  bitis: number
  deger: Promise<T>
}

function onbellekli<T>(kayit: Kayit<T> | null, omur: number, uret: () => Promise<T>): Kayit<T> {
  const simdi = Date.now()
  return kayit && simdi < kayit.bitis ? kayit : { bitis: simdi + omur, deger: uret() }
}

export async function GET(request: Request) {
  const belgeIstendi = new URL(request.url).searchParams.get('belge') === '1'
  const bolge = process.env.VERCEL_REGION ?? 'yerel'

  const olcum = (sonOlcum = onbellekli(sonOlcum, OLCUM_OMRU_MS, olc))
  const { turlar, hata } = await olcum.deger
  // Hatalı ölçüm kısa süre tutulur: sorun geçince çabuk düzelir ama her istek yeniden denemez
  if (hata) olcum.bitis = Math.min(olcum.bitis, Date.now() + HATALI_OLCUM_OMRU_MS)

  let belge: BelgeSonucu | undefined
  if (belgeIstendi) {
    const kayit = (sonBelge = onbellekli(sonBelge, BELGE_OMRU_MS, async () => ({ excel: await excelSinamasi(), pdf: await pdfSinamasi() })))
    belge = await kayit.deger
    if (!(belge.excel.ok && belge.pdf.ok)) kayit.bitis = Math.min(kayit.bitis, Date.now() + HATALI_BELGE_OMRU_MS)
  }

  const enHizli = turlar.length > 0 ? Math.min(...turlar) : null
  return NextResponse.json(
    {
      durum: hata || (belge && !(belge.excel.ok && belge.pdf.ok)) ? 'hata' : 'ok',
      sunucu_bolgesi: bolge,
      veritabani_tur_ms: turlar,
      en_hizli_tur_ms: enHizli,
      yorum:
        enHizli === null
          ? 'Ölçüm alınamadı.'
          : enHizli < 60
            ? 'Uygulama ve veritabanı aynı bölgede (normal).'
            : 'Uygulama veritabanından uzak: her sorgu ' + enHizli + ' ms yol alıyor.',
      hata: hata ? 'Veritabanına ulaşılamadı.' : null,
      ...(belge ? { belge } : {}),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
