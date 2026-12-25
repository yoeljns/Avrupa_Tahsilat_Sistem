import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { tamYol } from '@/lib/adres'
import { supabaseAnonKey, supabaseUrl } from '@/lib/env'
import { httpsMi, sertCerez } from '@/lib/guvenlik/cerez'
import { cspOlustur, nonceUret } from '@/lib/guvenlik/csp'
import { genelKok } from '@/lib/guvenlik/genelKok'
import { ayniKokIstegi } from '@/lib/guvenlik/kokDenetimi'
import { OTURUM_CEREZI, jetonTazeMi, oturumCerezleri } from '@/lib/jeton'
import { KILIT_ILETISI, YAYIN_BASLIGI, veriBeyani, yayinOrtami, yazmaKilitli } from '@/lib/ortam'

// Her isteğin önünde çalışır (yalnız uygulamanın kendi yolu altında, /tahsilat; yollar
// burada ÖNEKSİZ görünür: "/login", "/api/…"):
//  1. Durum değiştiren (POST/PUT/PATCH/DELETE) istek başka bir siteden geliyorsa
//     reddeder (CSRF). Denetim YOLDAN BAĞIMSIZDIR: yol burada çözülmemiş haliyle
//     görünür ("/%61pi/…" gibi yüzde-kodlu bir önek "/api" sayılmaz); kural yola
//     bağlansaydı yönlendiricinin yolu nasıl çözdüğüne güvenmek gerekirdi. Sayfalar
//     POST kabul etmez; uçların tamamı /api altındadır.
//  1b. Yazma kilidi: canlı veriye bağlı bir ÖNİZLEME yayınında durum değiştiren her
//     isteği reddeder (oturum açma ve kapama dışında). Önizleme canlı veriyi yalnız
//     okur (bkz. lib/ortam.ts). İletilen her isteğe, burada görülen yayın türü başlık
//     olarak yazılır; sunucu kendi gördüğüyle karşılaştırır (bkz. lib/ortamDogrula.ts).
//  2. Sayfalar: yanıta İçerik Güvenlik Politikası (CSP) ekler; her yanıtın kendi
//     nonce'u vardır, tarayıcı yalnız o nonce'u taşıyan betikleri çalıştırır.
//  3. Oturum çerezlerini yeniler (HttpOnly) ve oturumsuz sayfa trafiğini /login'e yollar.
// Yetki burada VERİLMEZ: jeton burada yalnız çözülür, imzası doğrulanmaz. Asıl
// denetim sayfada (requireUser), uçta (apiSession) ve veride (RLS) yapılır.

const PUBLIC_PATHS = ['/login', '/setup']

function altindaMi(yol: string, kok: string): boolean {
  return yol === kok || yol.startsWith(kok + '/')
}

export async function middleware(request: NextRequest) {
  const yol = request.nextUrl.pathname
  const isApi = altindaMi(yol, '/api')
  const isPublic = PUBLIC_PATHS.some((p) => altindaMi(yol, p))
  const https = request.nextUrl.protocol === 'https:' || httpsMi(request.headers.get('x-forwarded-proto'))
  const host = request.headers.get('host') ?? request.nextUrl.host
  // Yayının genel kökü ("https://www.dayson.tech"); önizleme ve yerel çalışmada null.
  // İstek alan adının sahibi olan projeden AKTARILMIŞ olabilir: Host o zaman bu yayının
  // kendi adıdır, kullanıcının adres çubuğundaki ad değil (bkz. guvenlik/genelKok.ts).
  const kok = genelKok(host)

  // --- 1) CSRF: başka kökten gelen POST/PUT/PATCH/DELETE (hangi yola olursa olsun) ---
  if (
    !ayniKokIstegi({
      method: request.method,
      origin: request.headers.get('origin'),
      secFetchSite: request.headers.get('sec-fetch-site'),
      host,
      ekKokler: kok ? [kok] : [],
    })
  ) {
    return NextResponse.json(
      { error: 'İstek reddedildi: başka bir siteden gönderilmiş görünüyor. Sayfayı yenileyip yeniden deneyin.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    )
  }

  // --- 1b) Yazma kilidi: önizleme canlı veriye yazmaz ---
  const yayin = yayinOrtami()
  if (yazmaKilitli({ method: request.method, yol, yayin, beyan: veriBeyani() })) {
    return NextResponse.json({ error: KILIT_ILETISI, kod: 'yazma_kilitli' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
  }

  // --- 2) CSP (yalnız sayfalar; /api dosya ve JSON yanıtlarına eklenmez) ---
  const nonce = isApi ? null : nonceUret()
  const csp = nonce ? cspOlustur({ nonce, gelistirme: process.env.NODE_ENV !== 'production', https }) : null

  /** İsteği sayfaya iletir. Next, nonce'u istek başlığındaki politikadan okur. */
  const devam = (): NextResponse => {
    const basliklar = new Headers(request.headers)
    // İstemcinin gönderdiği değerler asla sayfaya ulaşmaz
    basliklar.delete('x-nonce')
    basliklar.delete('content-security-policy')
    if (nonce && csp) {
      basliklar.set('x-nonce', nonce)
      basliklar.set('content-security-policy', csp)
    }
    // Ara katmanın gördüğü yayın türü: sunucu kendi gördüğüyle karşılaştırır (kilit
    // gerçekten uygulanıyor mu?). set(): istemcinin gönderdiği değer ezilir.
    basliklar.set(YAYIN_BASLIGI, yayin)
    const yanit = NextResponse.next({ request: { headers: basliklar } })
    if (csp) yanit.headers.set('Content-Security-Policy', csp)
    // Uç yanıtları (JSON, dosya) kişiye özeldir: aradaki hiçbir önbellek (alan adının
    // sahibi projenin aktarımı dahil) saklamasın. Kendi başlığını yazan uç onu korur.
    if (isApi) yanit.headers.set('Cache-Control', 'private, no-store')
    return yanit
  }
  // Yönlendirme adresi TAM yazılmak zorundadır (çatı ara katmandan göreli adres kabul
  // etmez). Genel kök biliniyorsa ona göre kurulur; isteğin Host'una göre kurulsaydı,
  // aktarılan istekte kullanıcı genel adresten bu yayının vercel.app adına düşerdi.
  const yonlendir = (hedef: string): NextResponse => {
    // nextUrl öneki kendisi taşır: pathname ÖNEKSİZ verilir
    const kendi = request.nextUrl.clone()
    kendi.pathname = hedef
    kendi.search = ''
    const yanit = NextResponse.redirect(kok ? new URL(tamYol(hedef), kok) : kendi)
    if (csp) yanit.headers.set('Content-Security-Policy', csp)
    return yanit
  }

  // Supabase env değişkenleri henüz bağlanmadıysa siteyi 500'e düşürme:
  // kurulum sihirbazına yönlendir, /setup ve /api kendi Türkçe mesajlarını verir.
  let url: string
  let anonKey: string
  try {
    url = supabaseUrl()
    anonKey = supabaseAnonKey()
  } catch {
    return altindaMi(yol, '/setup') || isApi ? devam() : yonlendir('/setup')
  }

  const cerezler = request.cookies.getAll().map((c) => ({ name: c.name, value: c.value }))

  // --- 3a) Oturum çerezi hiç yoksa: AĞA ÇIKMADAN karar ver ---
  if (oturumCerezleri(cerezler).length === 0) {
    return isPublic || isApi ? devam() : yonlendir('/login')
  }

  // --- 3b) Jeton hâlâ taze: Auth sunucusuna GİTME. Her sayfa geçişinden bir ağ
  //     turu düşer. (Giriş sayfası oturumu kendisi doğrular; burada /login'den
  //     yönlendirme YAPILMAZ — doğrulanmamış jetona güvenip yönlendirmek, pasif
  //     hesapta sonsuz yönlendirme döngüsüne yol açıyordu.)
  //     İstisna: uygulamanın "oturumunuz geçersiz" diyerek yolladığı giriş sayfası
  //     (/login?durum=oturum). Orada kimlik sunucusuna sorulur (3c): oturum orada
  //     da yoksa — kapatılmış ya da silinmiş — eski çerezler bu yanıtla silinir.
  //     GEÇERLİ bir oturuma dokunulmaz: bu adrese yollanan kimse çıkış yaptırılamaz.
  const gecersizBildirimi = yol === '/login' && request.nextUrl.searchParams.get('durum') === 'oturum'
  if (!gecersizBildirimi && jetonTazeMi(cerezler, Date.now())) return devam()

  // --- 3c) Jeton bitmiş/çözülemedi: doğrulama + oturum tazeleme ---
  let response = devam()
  const supabase = createServerClient(url, anonKey, {
    cookieOptions: { name: OTURUM_CEREZI },
    cookies: {
      getAll() {
        return request.cookies.getAll()
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value)
        }
        response = devam()
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, sertCerez(options, https))
        }
      },
    },
  })

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user && !isPublic && !isApi) {
    const yanit = yonlendir('/login')
    // tazeleme başarısızsa silinen oturum çerezleri yönlendirme yanıtına da taşınır
    for (const c of response.cookies.getAll()) yanit.cookies.set(c)
    return yanit
  }
  return response
}

export const config = {
  // Yollar ÖNEKSİZ yazılır; öneki çatı ekler. Kök ('/') AYRICA yazılmak zorundadır: önek
  // varken ikinci desen "/tahsilat/…" biçimine derlenir ve uygulamanın kökünü ("/tahsilat")
  // TUTMAZ; pano o zaman ara katmansız (CSP'siz, oturum tazelemesiz) sunulurdu.
  // Resim uzantısıyla kapsam dışında kalan yalnız TEK parçalı adreslerdir ("/logo.svg":
  // public/ altındaki dosyalar). Alt yolu olan hiçbir adres uzantısı yüzünden ara katmanı
  // atlayamaz: "/api/invoices/<kimlik>.png" de köken denetiminden ve yazma kilidinden geçer.
  // Denetimi: src/lib/__tests__/adres.test.ts ("ara katmanın kapsadığı adresler").
  matcher: ['/', '/((?!_next/static|_next/image|favicon.ico|[^/]+\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
}
