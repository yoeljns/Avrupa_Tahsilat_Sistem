/**
 * Uygulamanın "/tahsilat" altındaki adresi (src/lib/adres.ts): önekin kendisi, önekin
 * DIŞINDAKİ adresler (next.config.ts), yayının genel kökü (guvenlik/genelKok.ts) ve
 * kaynakların taranması: çatıdan GEÇMEYEN her adres (fetch, window.location, düz <a>,
 * düz <form>) öneki tamYol() ile almalı; çatıdan geçen hiçbir adres onu elle almamalı.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { join, relative, sep } from 'node:path'
import * as sayfaBilgisi from 'next/dist/build/analysis/get-page-static-info'
import loadCustomRoutes, { type Redirect } from 'next/dist/lib/load-custom-routes'
import { modifyRouteRegex } from 'next/dist/lib/redirect-status'
import { getMiddlewareRouteMatcher } from 'next/dist/shared/lib/router/utils/middleware-route-matcher'
import { getPathMatch } from 'next/dist/shared/lib/router/utils/path-match'
import { matchHas } from 'next/dist/shared/lib/router/utils/prepare-destination'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CANLI_KOK, ESKI_ALAN, TEMEL_YOL, tamYol } from '@/lib/adres'
import { appUrlKoku, genelKok } from '@/lib/guvenlik/genelKok'
import { NextRequest } from 'next/server'
import { config as araKatmanAyari, middleware } from '@/middleware'
import nextConfig from '../../../next.config'

const DEPO = join(__dirname, '..', '..', '..')
const YENI = `${CANLI_KOK}${TEMEL_YOL}`

describe('önek', () => {
  it('tek sabittir; çatı da onu alır', () => {
    expect(TEMEL_YOL).toBe('/tahsilat')
    expect(TEMEL_YOL).toMatch(/^\/[a-z0-9-]+$/) // tek parça: alan adındaki İLK yol
    expect(nextConfig.basePath).toBe(TEMEL_YOL)
    expect(nextConfig.assetPrefix).toBeUndefined()
    expect(nextConfig.trailingSlash).toBeUndefined()
  })

  it('canlı kök bir köktür (şema + alan adı; yol, sorgu, sonda bölü yok)', () => {
    expect(CANLI_KOK).toBe('https://www.dayson.tech')
    expect(new URL(CANLI_KOK).origin).toBe(CANLI_KOK)
    expect(ESKI_ALAN).toBe('avrupa-tahsilat-sistem.vercel.app')
    expect(new URL(`https://${ESKI_ALAN}`).host).toBe(ESKI_ALAN)
  })

  it('uygulama içi adresin önüne gelir; kök, önekin kendisidir', () => {
    expect(tamYol('/api/recompute')).toBe('/tahsilat/api/recompute')
    expect(tamYol('/login?durum=cikis')).toBe('/tahsilat/login?durum=cikis')
    expect(tamYol('/firmalar/abc#taksitler')).toBe('/tahsilat/firmalar/abc#taksitler')
    expect(tamYol('/')).toBe('/tahsilat')
    expect(tamYol('/?kategori=PESIN')).toBe('/tahsilat?kategori=PESIN')
    expect(tamYol('/#ust')).toBe('/tahsilat#ust')
  })

  it('uygulama içi olmayan adresi reddeder (başka site, göreli yol, boş değer)', () => {
    for (const yabanci of ['https://kotu.example', '//kotu.example', '//kotu.example/x', 'login', './login', '', '#bolum', '?a=1', 'javascript:alert(1)']) {
      expect(() => tamYol(yabanci), yabanci).toThrow()
    }
  })

  it('gece hesabının zamanlayıcısı ucu önekli adresinden çağırır (zamanlayıcı yönlendirme izlemez)', () => {
    const ayar = JSON.parse(readFileSync(join(DEPO, 'vercel.json'), 'utf8')) as { crons: { path: string }[] }
    expect(ayar.crons.map((c) => c.path)).toEqual([tamYol('/api/cron/gece-hesabi')])
    expect(existsSync(join(DEPO, 'src', 'app', 'api', 'cron', 'gece-hesabi', 'route.ts'))).toBe(true)
  })
})

describe('önekin dışındaki adresler', () => {
  const BASKA = ['www.dayson.tech', 'dayson.tech', 'localhost:3000', '127.0.0.1:3100', 'avrupa-tahsilat-sistem-git-dal-ekip.vercel.app']
  const BENZER = ['avrupa-tahsilat-sistemxvercel.app', `${ESKI_ALAN}.kotu.example`, `kotu-${ESKI_ALAN}`, `alt.${ESKI_ALAN}`]

  /** Çatının KENDİ eşleştirmesiyle: adres nereye yönlenir; null ise hiçbir kural tutmaz. */
  async function yonlendirme(host: string, yol: string): Promise<{ hedef: string; kalici: boolean } | null> {
    for (const kural of (await nextConfig.redirects!()) as (Redirect & { permanent: boolean })[]) {
      const onek = kural.basePath === false ? '' : TEMEL_YOL
      // Sunucunun kurduğu gibi (filesystem.js, buildCustomRoute): sonda tek "/" payı dahil
      const regexModifier = (regex: string) => modifyRouteRegex(regex, [`${TEMEL_YOL}/_next`])
      const eslesme = getPathMatch(`${onek}${kural.source}`, { strict: true, removeUnnamedParams: true, regexModifier, sensitive: false })(yol) as
        | Record<string, string | string[]>
        | false
      if (!eslesme) continue
      if (kural.has && !matchHas({ headers: { host } } as IncomingMessage, {}, kural.has)) continue
      const hedefOnek = kural.destination.startsWith('/') ? onek : ''
      return { hedef: `${hedefOnek}${kural.destination}`.replace(/:path\+?/, [eslesme.path].flat().join('/')), kalici: kural.permanent }
    }
    return null
  }

  it('eski adresin kökü yeni adrese gider', async () => {
    for (const host of [ESKI_ALAN, ESKI_ALAN.toUpperCase(), `${ESKI_ALAN}:443`]) {
      expect(await yonlendirme(host, '/'), host).toEqual({ hedef: YENI, kalici: false })
    }
  })

  it('başka her adda kök, aynı adresteki uygulamaya gider', async () => {
    for (const host of [...BASKA, ...BENZER]) expect(await yonlendirme(host, '/'), host).toEqual({ hedef: TEMEL_YOL, kalici: false })
  })

  it('eski adresteki her öneksiz yol yeni adresteki karşılığına gider; hiçbiri kalıcı değildir', async () => {
    for (const yol of ['/login', '/setup', '/firmalar/9b2e-41', '/yonetim/kullanicilar', '/api/saglik', '/api/export/borclar', '/favicon.ico', '/tahsilatx', '/tahsilat-eski/a']) {
      for (const host of [ESKI_ALAN, ESKI_ALAN.toUpperCase(), `${ESKI_ALAN}:443`]) {
        expect(await yonlendirme(host, yol), `${host}${yol}`).toEqual({ hedef: `${YENI}${yol}`, kalici: false })
        expect(await yonlendirme(host, `${yol}/`), `${host}${yol}/`).toEqual({ hedef: `${YENI}${yol}`, kalici: false })
      }
    }
  })

  it('başka adlarda ve eski ada yalnız BENZEYEN adlarda öneksiz yollara dokunulmaz (404)', async () => {
    for (const host of [...BASKA, ...BENZER]) {
      for (const yol of ['/login', '/firmalar', '/api/saglik', '/syonetim', '/syonetim/giris', '/baska-proje/a/b/', '/tahsilatx/']) {
        expect(await yonlendirme(host, yol), `${host}${yol}`).toBeNull()
      }
    }
  })

  it('döngü olamaz: önekin altı, çatının dosyaları ve /.well-known hiçbir adda yönlenmez', async () => {
    for (const yol of ['/tahsilat', '/tahsilat/', '/tahsilat/login', '/tahsilat/api/saglik', '/tahsilat/yok/', '/tahsilat/_next/static/a.js', '/_next/static/chunks/a.js', '/.well-known/acme-challenge/x']) {
      for (const host of [ESKI_ALAN, ...BASKA]) expect(await yonlendirme(host, yol), `${host}${yol}`).toBeNull()
    }
  })

  it('yol ne taşırsa taşısın hedef yeni adresin içinde kalır', async () => {
    for (const yol of ['//kotu.example', '/https://kotu.example', '/kotu.example//x', '/%2F%2Fkotu.example', '/@kotu.example', '/\\kotu.example', '/..//kotu.example']) {
      const yanit = await yonlendirme(ESKI_ALAN, yol)
      if (!yanit) continue
      expect(yanit.hedef.startsWith(`${YENI}/`), `${yol} → ${yanit.hedef}`).toBe(true)
      expect(new URL(yanit.hedef).origin, yol).toBe(CANLI_KOK)
    }
  })

  it('elle yazılan kuralların hiçbiri kalıcı değildir; kalıcı olan yalnız çatının sondaki "/" kuralıdır', async () => {
    const elle = (await nextConfig.redirects!()) as Redirect[]
    expect(elle).toHaveLength(3)
    for (const kural of elle) {
      expect(kural.permanent, kural.source).toBe(false)
      expect(kural.basePath, kural.source).toBe(false)
    }
    // sıra önemlidir: eski ada özgü kök kuralı genel kök kuralından ÖNCE gelir
    expect(elle.map((k) => [k.source, Boolean(k.has)])).toEqual([
      ['/', true],
      [expect.stringContaining(':path('), true],
      ['/', false],
    ])
    const { redirects } = await loadCustomRoutes({ ...nextConfig, trailingSlash: false, experimental: {} } as never)
    expect(redirects.filter((k) => k.permanent).every((k) => 'internal' in k)).toBe(true)
    expect(redirects.filter((k) => !('internal' in k))).toHaveLength(3)
  })

  it('güvenlik başlıkları önekin altında da dışında da gönderilir', async () => {
    const kurallar = await nextConfig.headers!()
    expect(kurallar).toHaveLength(1)
    expect(kurallar[0]).toMatchObject({ source: '/:path*', basePath: false })
    const adlar = kurallar[0].headers.map((b) => b.key.toLowerCase())
    for (const ad of ['x-frame-options', 'x-content-type-options', 'referrer-policy']) expect(adlar, ad).toContain(ad)
  })
})

/**
 * Çatının ara katman desenlerini derleyen işlevi (derleme sırasında kullandığının kendisi).
 * Modül onu dışa verir ama tür bildiriminde yoktur; yokluğu aşağıda açıkça denetlenir.
 */
const getMiddlewareMatchers = (
  sayfaBilgisi as unknown as { getMiddlewareMatchers?: (desenler: unknown, ayar: { basePath: string }) => sayfaBilgisi.MiddlewareMatcher[] }
).getMiddlewareMatchers!

describe('ara katmanın kapsadığı adresler', () => {
  it('çatının desen derleyicisi yerinde (çatı güncellenince bu test yol gösterir)', () => {
    expect(typeof getMiddlewareMatchers).toBe('function')
  })

  // Çatının KENDİ derlemesiyle (get-page-static-info.js): desenler öneki burada alır
  const tutar = getMiddlewareRouteMatcher(getMiddlewareMatchers(araKatmanAyari.matcher, { basePath: TEMEL_YOL }))
  const kapsar = (yol: string) => tutar(yol, { headers: {} } as never, {})

  it('uygulamanın KÖKÜ dahil bütün sayfalar ve uçlar (CSP, köken denetimi, oturum tazeleme)', () => {
    for (const yol of [
      '/tahsilat', // pano: önek varken genel desen kökü tutmaz; ayrı yazılmıştır
      '/tahsilat/',
      '/tahsilat/login',
      '/tahsilat/setup',
      '/tahsilat/firmalar',
      '/tahsilat/firmalar/9b2e-41',
      '/tahsilat/yonetim/denetim',
      '/tahsilat/api/saglik',
      '/tahsilat/api/auth/login',
      '/tahsilat/api/invoices/1/installments',
      '/tahsilat/api/export/rapor.xlsx',
      '/tahsilat/yok-sayfa',
      '/tahsilat/%61pi/auth/login',
    ]) {
      expect(kapsar(yol), yol).toBe(true)
    }
  })

  it('alt yolu olan hiçbir adres resim uzantısıyla ara katmanı atlayamaz (köken denetimi, yazma kilidi)', () => {
    for (const yol of [
      '/tahsilat/api/invoices/1.png',
      '/tahsilat/api/invoices/9b2e-41.svg',
      '/tahsilat/api/payments/9b2e-41.ico',
      '/tahsilat/api/recompute.webp',
      '/tahsilat/API/invoices/1.png',
      '/tahsilat/%61pi/invoices/1.jpg',
      '/tahsilat/firmalar/9b2e-41.jpeg',
      '/tahsilat/yonetim/denetim.gif',
    ]) {
      expect(kapsar(yol), yol).toBe(true)
    }
    // public/ altındaki dosyalar tek parçalıdır: kapsam dışında kalmaya devam eder
    for (const dosya of readdirSync(join(DEPO, 'public'), { withFileTypes: true })) {
      expect(dosya.isFile(), `public/${dosya.name}: alt klasördeki resim ara katmandan geçer (oturumsuz ziyaretçi girişe yollanır)`).toBe(true)
      if (/\.(svg|png|jpg|jpeg|gif|webp|ico)$/.test(dosya.name)) expect(kapsar(`/tahsilat/${dosya.name}`), dosya.name).toBe(false)
    }
  })

  it('statik dosyalar ve önekin DIŞI kapsanmaz (önekin dışı bu uygulamanın değildir)', () => {
    for (const yol of [
      '/tahsilat/_next/static/chunks/a.js',
      '/tahsilat/_next/image',
      '/tahsilat/favicon.ico',
      '/tahsilat/logo.svg',
      '/',
      '/login',
      '/api/saglik',
      '/tahsilatx',
      '/tahsilatx/login',
      '/syonetim',
      '/syonetim/giris',
    ]) {
      expect(kapsar(yol), yol).toBe(false)
    }
  })

  it('kök ayrıca yazılmamış olsaydı pano kapsam dışında kalırdı (bu yüzden listede)', () => {
    expect(araKatmanAyari.matcher).toContain('/')
    const yalnizGenel = getMiddlewareRouteMatcher(getMiddlewareMatchers(araKatmanAyari.matcher.filter((m) => m !== '/'), { basePath: TEMEL_YOL }))
    expect(yalnizGenel('/tahsilat', { headers: {} } as never, {})).toBe(false)
    expect(yalnizGenel('/tahsilat/login', { headers: {} } as never, {})).toBe(true)
  })
})

describe('yayının genel kökü', () => {
  afterEach(() => vi.unstubAllEnvs())
  const onizleme = { VERCEL_ENV: 'preview' }

  it('canlı yayında Host ne olursa olsun canlı köktür (aktarılan istekte Host bu yayının kendi adıdır)', () => {
    for (const host of [ESKI_ALAN, 'www.dayson.tech', 'avrupa-tahsilat-sistem-abc123-ekip.vercel.app', 'localhost', '', null, undefined]) {
      expect(genelKok(host, { VERCEL_ENV: 'production' }), String(host)).toBe(CANLI_KOK)
    }
  })

  it('canlı adlardan biriyle gelen istek, ortam bilinmese de canlı köktür', () => {
    for (const host of ['www.dayson.tech', 'WWW.Dayson.Tech', ' www.dayson.tech ', ESKI_ALAN, ESKI_ALAN.toUpperCase()]) {
      expect(genelKok(host, {}), host).toBe(CANLI_KOK)
      expect(genelKok(host, onizleme), host).toBe(CANLI_KOK)
    }
  })

  it('önizleme yayını ve yerel çalışma: genel kök yoktur (her şey isteğin kendi adresiyle yürür)', () => {
    for (const host of [
      'avrupa-tahsilat-sistem-git-dal-ekip.vercel.app',
      'localhost:3000',
      '127.0.0.1:3100',
      'dayson.tech', // çıplak ad www'ya yönlenir; bu yayına hiç ulaşmaz
      'www.dayson.tech:8443',
      'www.dayson.tech.kotu.example',
      'kotu-www.dayson.tech',
      `${ESKI_ALAN}.kotu.example`,
      `alt.${ESKI_ALAN}`,
      '',
      null,
      undefined,
    ]) {
      expect(genelKok(host, {}), String(host)).toBeNull()
      expect(genelKok(host, onizleme), String(host)).toBeNull()
      expect(genelKok(host, { VERCEL_ENV: 'development' }), String(host)).toBeNull()
    }
  })

  it('APP_URL verilmişse odur (uygulamanın tam adresi: kök + önek)', () => {
    expect(appUrlKoku('https://ornek.example/tahsilat')).toBe('https://ornek.example')
    expect(appUrlKoku(' https://ornek.example/tahsilat/ ')).toBe('https://ornek.example')
    expect(appUrlKoku('https://ORNEK.example:8443/tahsilat')).toBe('https://ornek.example:8443')
    expect(appUrlKoku('http://localhost:3000/tahsilat')).toBe('http://localhost:3000')
    for (const ortam of [{}, onizleme, { VERCEL_ENV: 'production' }]) {
      expect(genelKok(ESKI_ALAN, { ...ortam, APP_URL: 'https://ornek.example/tahsilat' })).toBe('https://ornek.example')
    }
  })

  it('biçimi tutmayan APP_URL yok sayılır: yanlış bir ayar girişi başka yere yollayamaz, kilitleyemez', () => {
    for (const deger of [
      '',
      '   ',
      'https://ornek.example', // önek yok
      'https://ornek.example/',
      'https://ornek.example/baska',
      'https://ornek.example/tahsilat/login',
      'https://ornek.example/tahsilatx',
      'https://ornek.example/tahsilat?a=1',
      'https://ornek.example/tahsilat#a',
      'https://kullanici:sifre@ornek.example/tahsilat',
      'ftp://ornek.example/tahsilat',
      'javascript:alert(1)',
      '//ornek.example/tahsilat',
      'ornek.example/tahsilat',
      '/tahsilat',
      'bozuk değer',
    ]) {
      expect(appUrlKoku(deger), deger).toBeNull()
      expect(genelKok(ESKI_ALAN, { APP_URL: deger, VERCEL_ENV: 'production' }), deger).toBe(CANLI_KOK)
      expect(genelKok('localhost:3000', { APP_URL: deger }), deger).toBeNull()
    }
    expect(appUrlKoku(null)).toBeNull()
    expect(appUrlKoku(undefined)).toBeNull()
  })

  it('ortam verilmezse süreç değişkenlerini okur', () => {
    vi.stubEnv('APP_URL', '')
    vi.stubEnv('VERCEL_ENV', 'preview')
    expect(genelKok('localhost:3000')).toBeNull()
    vi.stubEnv('VERCEL_ENV', 'production')
    expect(genelKok('localhost:3000')).toBe(CANLI_KOK)
    vi.stubEnv('APP_URL', 'https://ornek.example/tahsilat')
    expect(genelKok('localhost:3000')).toBe('https://ornek.example')
  })
})

// ---------------------------------------------------------------- ara katmanın yanıtları

describe('ara katmanın yanıtları (oturumsuz istek: ağa çıkılmaz)', () => {
  afterEach(() => vi.unstubAllEnvs())

  /** Çatının ara katmana verdiği istek: önek ayarıyla kurulur, yol içeride ÖNEKSİZ görünür. */
  function istek(adres: string, secenek: { method?: string; basliklar?: Record<string, string> } = {}): NextRequest {
    const u = new URL(adres)
    return new NextRequest(u, {
      method: secenek.method ?? 'GET',
      headers: { host: u.host, ...secenek.basliklar },
      nextConfig: { basePath: TEMEL_YOL },
    })
  }
  function ortam(uretim: boolean) {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:9')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'deneme')
    vi.stubEnv('APP_URL', '')
    vi.stubEnv('VERCEL_ENV', uretim ? 'production' : '')
  }
  const AKTARILAN = `https://${ESKI_ALAN}${TEMEL_YOL}` // alan adının sahibinden aktarılan isteğin sunucudaki hâli
  const devamMi = (y: Response) => y.headers.get('x-middleware-next') === '1'

  it('üretim: oturumsuz sayfa GENEL adresteki girişe yollanır (kök dahil), CSP ile', async () => {
    ortam(true)
    for (const yol of ['', '/firmalar', '/yonetim/denetim?sayfa=2', '/yok-sayfa']) {
      const y = await middleware(istek(AKTARILAN + yol))
      expect(y.status, yol).toBe(307)
      expect(y.headers.get('location'), yol).toBe(`${YENI}/login`)
      expect(y.headers.get('content-security-policy'), yol).toMatch(/'nonce-[A-Za-z0-9+/=_-]+'/)
    }
  })

  it('önizleme / yerel: yönlendirme isteğin kendi adresinde kalır', async () => {
    ortam(false)
    const y = await middleware(istek(`http://localhost:3000${TEMEL_YOL}/firmalar`))
    expect(y.status).toBe(307)
    expect(y.headers.get('location')).toBe(`http://localhost:3000${TEMEL_YOL}/login`)
    const kok = await middleware(istek(`http://localhost:3000${TEMEL_YOL}`))
    expect(kok.headers.get('location')).toBe(`http://localhost:3000${TEMEL_YOL}/login`)
  })

  it('giriş sayfası: iletilir, yanıta ve sayfaya aynı nonce gider; istemcinin gönderdiği nonce silinir', async () => {
    ortam(true)
    const y = await middleware(istek(AKTARILAN + '/login', { basliklar: { 'x-nonce': 'saldirgan', 'content-security-policy': "script-src 'unsafe-inline'" } }))
    expect(devamMi(y)).toBe(true)
    const csp = y.headers.get('content-security-policy') ?? ''
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1]
    expect(nonce).toBeTruthy()
    expect(nonce).not.toBe('saldirgan')
    expect(y.headers.get('x-middleware-request-x-nonce')).toBe(nonce)
    expect(y.headers.get('x-middleware-request-content-security-policy')).toBe(csp)
    // istemcinin gönderdiği politika sayfaya ulaşmaz: betikler için satır içi izin yok
    expect(/script-src ([^;]+)/.exec(csp)?.[1]).not.toContain('unsafe-inline')
  })

  it('uç yanıtları: CSP eklenmez, önbelleğe alınmaz (aradaki aktarım katmanı dahil)', async () => {
    ortam(true)
    for (const yol of ['/api/firmalar/kisa', '/api/export/borclar', '/api/saglik', '/api/cron/gece-hesabi', '/api']) {
      const y = await middleware(istek(AKTARILAN + yol))
      expect(devamMi(y), yol).toBe(true)
      expect(y.headers.get('cache-control'), yol).toBe('private, no-store')
      expect(y.headers.get('content-security-policy'), yol).toBeNull()
    }
    // sayfa yanıtına bu başlık YAZILMAZ (çatı sayfalar için kendi "no-store" başlığını yazar)
    expect((await middleware(istek(AKTARILAN + '/login'))).headers.get('cache-control')).toBeNull()
    // "/api" gibi BAŞLAYAN sayfa yolu uç sayılmaz
    expect((await middleware(istek(AKTARILAN + '/apix'))).status).toBe(307)
  })

  it('köken denetimi: aktarılan istekte genel adresin kökeni kabul edilir, yabancısı 403', async () => {
    ortam(true)
    const gonder = (origin: string | null, ek: Record<string, string> = {}) =>
      middleware(istek(AKTARILAN + '/api/auth/login', { method: 'POST', basliklar: { ...(origin === null ? {} : { origin }), ...ek } }))
    expect(devamMi(await gonder(CANLI_KOK))).toBe(true)
    expect(devamMi(await gonder(`https://${ESKI_ALAN}`))).toBe(true) // yayının kendi adına doğrudan gelen
    for (const kotu of ['https://kotu.example', 'http://www.dayson.tech', 'https://dayson.tech', `${CANLI_KOK}:8443`, `${CANLI_KOK}.kotu.example`, 'null']) {
      const y = await gonder(kotu)
      expect(y.status, kotu).toBe(403)
      expect(y.headers.get('cache-control'), kotu).toBe('no-store')
    }
    expect((await gonder(null, { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await gonder(null, { 'sec-fetch-site': 'same-site' })).status).toBe(403)
    expect(devamMi(await gonder(null, { 'sec-fetch-site': 'same-origin' }))).toBe(true)
    // sayfa yoluna gönderilen POST da aynı denetimden geçer (yol kurala bağlı değildir)
    expect((await middleware(istek(AKTARILAN + '/firmalar', { method: 'POST', basliklar: { origin: 'https://kotu.example' } }))).status).toBe(403)
    expect((await middleware(istek(AKTARILAN, { method: 'DELETE', basliklar: { origin: 'https://kotu.example' } }))).status).toBe(403)
  })

  it('önizleme / yerel: genel adresin kökeni KABUL EDİLMEZ (yalnız isteğin kendi adresi)', async () => {
    ortam(false)
    const gonder = (origin: string) => middleware(istek(`http://localhost:3000${TEMEL_YOL}/api/auth/login`, { method: 'POST', basliklar: { origin } }))
    expect((await gonder(CANLI_KOK)).status).toBe(403)
    expect(devamMi(await gonder('http://localhost:3000'))).toBe(true)
  })

  it('başka adla gelen çerez oturum sayılmaz: sayfa yine girişe yollanır', async () => {
    ortam(true)
    for (const ad of ['sb-abcdef-auth-token', 'sb-abcdef-auth-token.0', 'syonetim-auth-token', 'ats-oturum-eski', 'ats-oturumx']) {
      const y = await middleware(istek(AKTARILAN + '/firmalar', { basliklar: { cookie: `${ad}=base64-eyJ4IjoxfQ` } }))
      expect(y.status, ad).toBe(307)
      expect(y.headers.get('location'), ad).toBe(`${YENI}/login`)
    }
  })

  it('Supabase ayarı yokken: sayfa kurulum sihirbazına, uç kendi iletisine', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '')
    vi.stubEnv('SUPABASE_URL', '')
    vi.stubEnv('APP_URL', '')
    vi.stubEnv('VERCEL_ENV', 'production')
    const sayfa = await middleware(istek(AKTARILAN + '/firmalar'))
    expect(sayfa.status).toBe(307)
    expect(sayfa.headers.get('location')).toBe(`${YENI}/setup`)
    expect(devamMi(await middleware(istek(AKTARILAN + '/setup')))).toBe(true)
    expect(devamMi(await middleware(istek(AKTARILAN + '/api/setup')))).toBe(true)
  })
})

// ---------------------------------------------------------------- kaynaklar

interface Bulgu {
  dosya: string
  satir: number
  ne: string
}

interface Sayim {
  fetch: number
  konum: number
  duz: number
  cati: number
}

/** Tarayıcının adresini KENDİ izlediği etiketler ve adresi taşıyan nitelikleri. */
const DUZ: Record<string, string[]> = {
  a: ['href'],
  area: ['href'],
  form: ['action'],
  button: ['formAction'],
  input: ['formAction', 'src'],
  iframe: ['src'],
  img: ['src', 'srcSet'],
  embed: ['src'],
  object: ['data'],
  source: ['src', 'srcSet'],
  video: ['src', 'poster'],
  audio: ['src'],
  track: ['src'],
  link: ['href'],
  script: ['src'],
  use: ['href'],
  image: ['href'],
}
/**
 * Nitelikleri dışarıdan yayılan ({...rest}) genel bileşenler: ui/Button ve ui/Field. Bu
 * etiketlerde adres taşıyan nitelik (formAction, src) uygulamada hiç kullanılmaz; adresin
 * asıl taşıyıcısı olan etiketlerde (<a>, <form>, <img>…) yayılım kabul edilmez.
 */
const YAYILABILEN = new Set(['button', 'input'])
/** Adresi çatıya veren bileşenler ve çağrılar: önek elle EKLENMEZ. */
const CATI_ETIKETLERI = new Set(['Link'])
const CATI_CAGRILARI = new Set(['redirect', 'permanentRedirect', 'router.push', 'router.replace', 'router.prefetch'])
/** Uygulamanın dışına çıkan ya da sayfada kalan düz adresler. */
const DISARI = /^(#|https?:\/\/|mailto:|tel:)/
/**
 * SUNUCUDAN dış hizmete giden istekler: adres uygulamanın değildir, önek almaz. Dosya + ilk
 * bağımsız değişkenin tam yazılışı; aynı dosyadaki başka bir fetch yine tamYol() ister.
 */
const DIS_HIZMET: Readonly<Record<string, string>> = { 'src/lib/yedek/eposta.ts': '`${ucAdresi()}/emails`' }
/** Önekle başlayan dizgi: yalnız adres.ts yazabilir. */
const ONEKLI = new RegExp(`^${TEMEL_YOL}(?:[/?#]|$)`)
const ONEKI_YAZABILEN = new Set(['src/lib/adres.ts'])

function tara(dosya: string, kaynak: string, sayim: Sayim = { fetch: 0, konum: 0, duz: 0, cati: 0 }): Bulgu[] {
  const sf = ts.createSourceFile(dosya, kaynak, ts.ScriptTarget.Latest, true, dosya.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const bulgular: Bulgu[] = []
  const bildir = (dugum: ts.Node, ne: string) =>
    bulgular.push({ dosya, satir: sf.getLineAndCharacterOfPosition(dugum.getStart(sf)).line + 1, ne: `${ne}: ${dugum.getText(sf).slice(0, 90)}` })

  const tamYolMu = (d: ts.Node | undefined): boolean => !!d && ts.isCallExpression(d) && ts.isIdentifier(d.expression) && d.expression.text === 'tamYol'
  const dizgi = (d: ts.Node | undefined): string | null => {
    if (!d) return null
    if (ts.isStringLiteralLike(d)) return d.text
    if (ts.isTemplateExpression(d)) return d.head.text
    return null
  }
  /** İfadenin içinde önek var mı (tamYol çağrısı ya da önekle başlayan dizgi)? */
  const onekTasir = (d: ts.Node): boolean => {
    if (tamYolMu(d)) return true
    const s = dizgi(d)
    if (s !== null && ONEKLI.test(s)) return true
    return ts.forEachChild(d, (c) => (onekTasir(c) ? true : undefined)) ?? false
  }
  const onekliOlmali = (d: ts.Node | undefined, ne: string, ust: ts.Node) => {
    if (!tamYolMu(d)) bildir(ust, `${ne} öneki tamYol() ile almalı`)
  }

  const gez = (d: ts.Node) => {
    if (ts.isCallExpression(d)) {
      const cagri = d.expression.getText(sf).replace(/\s+/g, '')
      const [ilk, , ucuncu] = d.arguments
      if (/^((window|globalThis|self)\.)?fetch$/.test(cagri)) {
        sayim.fetch++
        if (!ilk || DIS_HIZMET[dosya] !== ilk.getText(sf)) onekliOlmali(ilk, 'fetch', d)
      } else if (/(^|\.)location\.(assign|replace)$/.test(cagri)) {
        sayim.konum++
        onekliOlmali(ilk, 'location', d)
      } else if (/(^|\.)history\.(pushState|replaceState)$/.test(cagri)) {
        sayim.konum++
        if (ucuncu) onekliOlmali(ucuncu, 'history', d)
      } else if (/^(window\.)?open$/.test(cagri)) {
        sayim.konum++
        const s = dizgi(ilk)
        if (!(s !== null && DISARI.test(s))) onekliOlmali(ilk, 'window.open', d)
      } else if (CATI_CAGRILARI.has(cagri)) {
        sayim.cati++
        if (ilk && onekTasir(ilk)) bildir(d, 'çatıya verilen adres öneki elle almış')
      }
    }

    if (ts.isBinaryExpression(d) && d.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
      const sol = d.left.getText(sf).replace(/\s+/g, '')
      if (/(^|\.)location(\.href)?$/.test(sol)) {
        sayim.konum++
        onekliOlmali(d.right, 'location', d)
      }
    }

    if (ts.isJsxOpeningElement(d) || ts.isJsxSelfClosingElement(d)) {
      const etiket = d.tagName.getText(sf)
      const nitelikler = d.attributes.properties
      if (etiket in DUZ) {
        sayim.duz++
        if (!YAYILABILEN.has(etiket) && nitelikler.some(ts.isJsxSpreadAttribute)) bildir(d, 'düz etiket nitelikleri yayılmış (adres doğrulanamaz)')
        for (const n of nitelikler) {
          if (!ts.isJsxAttribute(n) || !DUZ[etiket].includes(n.name.getText(sf)) || !n.initializer) continue
          const ifade = ts.isJsxExpression(n.initializer) ? n.initializer.expression : n.initializer
          const s = dizgi(ifade)
          if (s !== null && DISARI.test(s)) continue
          onekliOlmali(ifade, `<${etiket} ${n.name.getText(sf)}>`, n)
        }
      } else if (CATI_ETIKETLERI.has(etiket)) {
        sayim.cati++
        for (const n of nitelikler) {
          if (ts.isJsxAttribute(n) && n.name.getText(sf) === 'href' && n.initializer && onekTasir(n.initializer)) {
            bildir(n, `<${etiket}> adresi öneki elle almış`)
          }
        }
      }
    }

    if (!ONEKI_YAZABILEN.has(dosya)) {
      const s = ts.isStringLiteralLike(d) ? d.text : ts.isTemplateHead(d) ? d.text : null
      if (s !== null && ONEKLI.test(s)) bildir(d, 'önek elle yazılmış (TEMEL_YOL / tamYol kullanılmalı)')
    }

    ts.forEachChild(d, gez)
  }
  gez(sf)
  return bulgular
}

function kaynakDosyalari(dizin: string): string[] {
  return readdirSync(dizin, { withFileTypes: true }).flatMap((g) => {
    const yol = join(dizin, g.name)
    if (g.isDirectory()) return g.name === '__tests__' || g.name === 'node_modules' ? [] : kaynakDosyalari(yol)
    return /\.tsx?$/.test(g.name) && !/\.(test|d)\.tsx?$/.test(g.name) ? [yol] : []
  })
}

describe('kaynaklar', () => {
  const ne = (kod: string) => tara('ornek.tsx', kod).map((b) => b.ne)

  it('tarama kuralları unutulanı gerçekten yakalar', () => {
    // çatıdan geçmeyenler: önek şart
    expect(ne(`fetch('/api/x')`)).toHaveLength(1)
    expect(ne('fetch(`/api/x/${id}`, { method: "POST" })')).toHaveLength(1)
    expect(ne(`fetch(url)`)).toHaveLength(1)
    expect(ne(`window.fetch('/api/x')`)).toHaveLength(1)
    expect(ne(`window.location.assign('/login')`)).toHaveLength(1)
    expect(ne(`location.replace(hedef)`)).toHaveLength(1)
    expect(ne(`window.location.href = '/login'`)).toHaveLength(1)
    expect(ne(`window.location = '/login'`)).toHaveLength(1)
    expect(ne(`window.history.replaceState(null, '', '/firmalar')`)).toHaveLength(1)
    expect(ne(`window.open('/api/export/borclar')`)).toHaveLength(1)
    expect(ne(`const x = <a href="/login">a</a>`)).toHaveLength(1)
    expect(ne(`const x = <a href={'/login'}>a</a>`)).toHaveLength(1)
    expect(ne('const x = <a href={`/firmalar/${id}`}>a</a>')).toHaveLength(1)
    expect(ne(`const x = <a href={s.href}>a</a>`)).toHaveLength(1)
    expect(ne(`const x = <a {...p}>a</a>`)).toHaveLength(1)
    expect(ne(`const x = <button {...p} />`)).toEqual([])
    expect(ne(`const x = <button {...p} formAction="/x" />`)).toHaveLength(1)
    expect(ne(`const x = <form action="/yonetim/denetim" method="get" />`)).toHaveLength(1)
    expect(ne(`const x = <img src="/logo.svg" alt="" />`)).toHaveLength(1)
    // doğru yazılmışları
    expect(ne(`fetch(tamYol('/api/x'))`)).toEqual([])
    expect(ne('fetch(tamYol(`/api/x/${id}`), { method: "POST" })')).toEqual([])
    expect(ne(`window.location.assign(tamYol(a ? '/x' : '/'))`)).toEqual([])
    expect(ne(`const x = <a href={tamYol('/login')}>a</a>`)).toEqual([])
    expect(ne(`const x = <form action={tamYol('/yonetim/denetim')} method="get" />`)).toEqual([])
    expect(ne(`const x = <a href="#bolum">a</a>`)).toEqual([])
    expect(ne('const x = <a href={`#${b.id}`}>a</a>')).toEqual([])
    expect(ne(`const x = <a href="https://ornek.example/x">a</a>`)).toEqual([])
    expect(ne(`window.open('https://ornek.example')`)).toEqual([])
    expect(ne(`a.href = URL.createObjectURL(blob)`)).toEqual([])
    // çatıdan geçenler: önek yasak
    expect(ne(`const x = <Link href={tamYol('/x')}>a</Link>`)).toHaveLength(1)
    expect(ne(`const x = <Link href="/tahsilat/x">a</Link>`)).not.toEqual([])
    expect(ne(`router.push(tamYol('/x'))`)).toHaveLength(1)
    expect(ne(`redirect(durum ? tamYol('/login') : '/')`)).toHaveLength(1)
    expect(ne(`redirect('/tahsilat/login')`)).not.toEqual([])
    expect(ne(`const x = <Link href="/x">a</Link>; router.push('/x'); redirect('/login')`)).toEqual([])
    // dış hizmet istisnası yalnız o dosyada ve yalnız o yazılışla geçer
    const disIstek = 'fetch(`${ucAdresi()}/emails`, { method: "POST" })'
    expect(tara('src/lib/yedek/eposta.ts', disIstek)).toEqual([])
    expect(tara('src/lib/yedek/eposta.ts', 'fetch(`${ucAdresi()}/domains`)')).toHaveLength(1)
    expect(ne(disIstek)).toHaveLength(1)
    // önek elle yazılmaz ("/tahsilat-detay" gibi başka adlar önek değildir)
    expect(ne(`const y = '/tahsilat/api/x'`)).toHaveLength(1)
    expect(ne(`const y = '/tahsilat'`)).toHaveLength(1)
    expect(ne('const y = `/tahsilat/${a}`')).toHaveLength(1)
    expect(ne(`const y = '/api/export/tahsilat-detay'`)).toEqual([])
    expect(ne(`const y = '/tahsilatx'`)).toEqual([])
  })

  it('hiçbir kaynak dosyası kuralları çiğnemiyor', () => {
    const sayim: Sayim = { fetch: 0, konum: 0, duz: 0, cati: 0 }
    const dosyalar = kaynakDosyalari(join(DEPO, 'src'))
    const bulgular = dosyalar.flatMap((yol) => tara(relative(DEPO, yol).split(sep).join('/'), readFileSync(yol, 'utf8'), sayim))
    expect(bulgular.map((b) => `${b.dosya}:${b.satir} ${b.ne}`)).toEqual([])
    // tarama boşa dönmüyor: uygulamadaki bilinen kullanımlar gerçekten görüldü
    expect(dosyalar.length).toBeGreaterThan(150)
    expect(sayim.fetch).toBeGreaterThanOrEqual(14)
    expect(sayim.konum).toBeGreaterThanOrEqual(4)
    expect(sayim.duz).toBeGreaterThanOrEqual(5)
    expect(sayim.cati).toBeGreaterThanOrEqual(30)
  })
})
