import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { supabaseAnonKey, supabaseUrl } from '@/lib/env'
import { excelSinamasi, pdfSinamasi } from '@/lib/export/belgeSinamasi'
import { genelKok } from '@/lib/guvenlik/genelKok'
import { istemciIp } from '@/lib/guvenlik/istemciIp'
import { ortamDurumu } from '@/lib/ortamDogrula'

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
// ?istek=1 → isteğin SUNUCUDAN görünüşü: sayılan ziyaretçi adresi, alan adı ve yayının
// genel kökü. Uygulama alan adının sahibi değildir; istekler başka bir projeden
// aktarılır (bkz. lib/adres.ts). Aktarım zinciri değiştiğinde, giriş denemesi sınırının
// saydığı adresin gerçekten ziyaretçinin adresi olduğu buradan doğrulanır: aynı
// bilgisayardan genel adresle ve yayının kendi adıyla çağrılır, `adres` aynı olmalıdır.
// Yanıt yalnız isteği gönderenin KENDİ bilgisini taşır.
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

/** Başlık değeri, yanıtta gösterilecek kadar (uzun ya da boş değer kısaltılır / null) */
function kisa(deger: string | null): string | null {
  const s = (deger ?? '').trim()
  return s ? s.slice(0, 200) : null
}

function istekGorunumu(basliklar: Headers) {
  return {
    // giriş denemesi sınırının sayacağı adres (IPv6'da /64 ön eki)
    adres: istemciIp(basliklar) || null,
    alan: kisa(basliklar.get('host')),
    iletilen_alan: kisa(basliklar.get('x-forwarded-host')),
    genel_kok: genelKok(basliklar.get('host')),
    basliklar: {
      'x-real-ip': kisa(basliklar.get('x-real-ip')),
      'x-forwarded-for': kisa(basliklar.get('x-forwarded-for')),
      'x-vercel-forwarded-for': kisa(basliklar.get('x-vercel-forwarded-for')),
      'x-vercel-proxied-for': kisa(basliklar.get('x-vercel-proxied-for')),
    },
  }
}

export async function GET(request: Request) {
  const sorgu = new URL(request.url).searchParams
  const belgeIstendi = sorgu.get('belge') === '1'
  const istekIstendi = sorgu.get('istek') === '1'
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
  // Yayının türü, bağlı olduğu veri ve yazmanın açık olup olmadığı (sır taşımaz).
  // Önizleme yayınlarında "yayin: onizleme, yazma: kilitli" görülmelidir (bkz. lib/ortam.ts).
  const { yayin, veri, yazma } = await ortamDurumu()
  return NextResponse.json(
    {
      durum: hata || (belge && !(belge.excel.ok && belge.pdf.ok)) ? 'hata' : 'ok',
      ortam: { yayin, veri, yazma },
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
      ...(istekIstendi ? { istek: istekGorunumu(request.headers) } : {}),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
