import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { supabaseAnonKey, supabaseUrl } from '@/lib/env'
import { httpsMi, sertCerez } from '@/lib/guvenlik/cerez'
import { cspOlustur, nonceUret } from '@/lib/guvenlik/csp'
import { ayniKokIstegi } from '@/lib/guvenlik/kokDenetimi'
import { jetonTazeMi, oturumCerezleri } from '@/lib/jeton'

// Her isteğin önünde çalışır:
//  1. Durum değiştiren (POST/PUT/PATCH/DELETE) istek başka bir siteden geliyorsa
//     reddeder (CSRF). Denetim YOLDAN BAĞIMSIZDIR: yol burada çözülmemiş haliyle
//     görünür ("/%61pi/…" gibi yüzde-kodlu bir önek "/api" sayılmaz); kural yola
//     bağlansaydı yönlendiricinin yolu nasıl çözdüğüne güvenmek gerekirdi. Sayfalar
//     POST kabul etmez; uçların tamamı /api altındadır.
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

  // --- 1) CSRF: başka kökten gelen POST/PUT/PATCH/DELETE (hangi yola olursa olsun) ---
  if (
    !ayniKokIstegi({
      method: request.method,
      origin: request.headers.get('origin'),
      secFetchSite: request.headers.get('sec-fetch-site'),
      host: request.headers.get('host') ?? request.nextUrl.host,
    })
  ) {
    return NextResponse.json(
      { error: 'İstek reddedildi: başka bir siteden gönderilmiş görünüyor. Sayfayı yenileyip yeniden deneyin.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } },
    )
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
    const yanit = NextResponse.next({ request: { headers: basliklar } })
    if (csp) yanit.headers.set('Content-Security-Policy', csp)
    return yanit
  }
  const yonlendir = (hedef: string): NextResponse => {
    const adres = request.nextUrl.clone()
    adres.pathname = hedef
    adres.search = ''
    const yanit = NextResponse.redirect(adres)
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
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)'],
}
