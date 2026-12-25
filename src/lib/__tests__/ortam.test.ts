import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { NextRequest } from 'next/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TEMEL_YOL } from '@/lib/adres'
import { KILIT_MUAF_YOLLAR, YAYIN_BASLIGI, ortamDurumuHesapla, seritMetni, veriBeyani, yayinOrtami, yazmaKilitli, type Veri, type Yayin } from '@/lib/ortam'
import { middleware } from '@/middleware'

describe('yayının türü', () => {
  it('üretim yayını yalnız VERCEL_ENV tam olarak "production" ise canlıdır', () => {
    expect(yayinOrtami({ VERCEL: '1', VERCEL_ENV: 'production' })).toBe('canli')
    expect(yayinOrtami({ VERCEL_ENV: ' Production ' })).toBe('canli')
  })

  it('Vercel\'deki diğer her yayın önizlemedir (kapalıya düşer)', () => {
    for (const env of [
      { VERCEL: '1', VERCEL_ENV: 'preview' },
      { VERCEL: '1', VERCEL_ENV: 'development' },
      { VERCEL: '1' }, // sistem değişkeni eksik
      { VERCEL: '1', VERCEL_ENV: '' },
      { VERCEL: '1', VERCEL_ENV: 'prod' }, // tanınmayan değer
      { VERCEL_ENV: 'preview' },
    ]) {
      expect(yayinOrtami(env), JSON.stringify(env)).toBe('onizleme')
    }
  })

  it('Vercel dışı çalışma yereldir', () => {
    expect(yayinOrtami({})).toBe('yerel')
    expect(yayinOrtami({ VERCEL: undefined, VERCEL_ENV: undefined, VERI_ORTAMI: 'test' })).toBe('yerel')
    expect(yayinOrtami({ VERCEL: ' ', VERCEL_ENV: ' ' })).toBe('yerel')
  })
})

describe('veri beyanı', () => {
  it('yalnız VERI_ORTAMI=test test verisi beyan eder', () => {
    expect(veriBeyani({ VERCEL: '1', VERCEL_ENV: 'preview', VERI_ORTAMI: 'test' })).toBe('test')
    expect(veriBeyani({ VERI_ORTAMI: ' TEST ' })).toBe('test')
    for (const deger of [undefined, '', 'canli', 'evet', '1', 'true', 'testx']) {
      expect(veriBeyani({ VERCEL: '1', VERCEL_ENV: 'preview', VERI_ORTAMI: deger }), String(deger)).toBe('canli')
    }
  })

  it('üretim yayını beyan ne olursa olsun canlı veridir', () => {
    expect(veriBeyani({ VERCEL: '1', VERCEL_ENV: 'production', VERI_ORTAMI: 'test' })).toBe('canli')
  })
})

describe('yazma kilidi', () => {
  const YAZAN = ['POST', 'PUT', 'PATCH', 'DELETE', 'post', 'Delete', 'PROPFIND', '']
  const OKUYAN = ['GET', 'HEAD', 'OPTIONS', 'get']
  const kilit = (method: string, yol: string, yayin: Yayin, beyan: Veri) => yazmaKilitli({ method, yol, yayin, beyan })

  it('canlı veriye bağlı önizlemede durum değiştiren her istek kilitlidir', () => {
    for (const method of YAZAN) {
      for (const yol of ['/api/recompute', '/api/import/irsaliye/commit', '/api/admin/users', '/api/auth/password', '/api/setup', '/', '/firmalar', '/api/yok']) {
        expect(kilit(method, yol, 'onizleme', 'canli'), `${method} ${yol}`).toBe(true)
      }
    }
  })

  it('okuyan istekler hiçbir yerde kilitli değildir', () => {
    for (const method of OKUYAN) {
      for (const yayin of ['canli', 'onizleme', 'yerel'] as const) {
        expect(kilit(method, '/api/export/borclar', yayin, 'canli'), `${method} ${yayin}`).toBe(false)
      }
    }
  })

  it('oturum açma ve kapama muaftır; yalnız TAM yazımıyla', () => {
    expect(KILIT_MUAF_YOLLAR).toEqual(['/api/auth/login', '/api/auth/logout'])
    for (const yol of KILIT_MUAF_YOLLAR) expect(kilit('POST', yol, 'onizleme', 'canli'), yol).toBe(false)
    for (const yol of ['/api/auth/login/', '/api/auth/login/x', '/api/auth/loginx', '/api/%61uth/login', '/API/auth/login', '/api/auth/password', '/tahsilat/api/auth/login']) {
      expect(kilit('POST', yol, 'onizleme', 'canli'), yol).toBe(true)
    }
  })

  it('üretim yayını, yerel çalışma ve test verisi beyan eden önizleme kilitli değildir', () => {
    for (const method of YAZAN) {
      expect(kilit(method, '/api/recompute', 'canli', 'canli'), method).toBe(false)
      expect(kilit(method, '/api/recompute', 'yerel', 'canli'), method).toBe(false)
      expect(kilit(method, '/api/recompute', 'yerel', 'test'), method).toBe(false)
      expect(kilit(method, '/api/recompute', 'onizleme', 'test'), method).toBe(false)
    }
  })
})

describe('ortamın durumu (beyan + veritabanının kendi etiketi + ara katmanın gördüğü)', () => {
  it('beyan yoksa etiket sorulmaz: önizleme kilitli, canlı ve yerel açık', () => {
    expect(ortamDurumuHesapla('canli', 'canli', null)).toEqual({ yayin: 'canli', veri: 'canli', yazma: 'acik', tutarli: true, sorun: null })
    expect(ortamDurumuHesapla('onizleme', 'canli', null)).toEqual({ yayin: 'onizleme', veri: 'canli', yazma: 'kilitli', tutarli: true, sorun: null })
    expect(ortamDurumuHesapla('yerel', 'canli', null)).toEqual({ yayin: 'yerel', veri: 'canli', yazma: 'acik', tutarli: true, sorun: null })
    // beyan yokken etiket "test" olsa da sonuç değişmez (etiket yalnız beyanı doğrular)
    expect(ortamDurumuHesapla('onizleme', 'canli', 'test').yazma).toBe('kilitli')
  })

  it('test beyanı yalnız veritabanı da "test" diyorsa geçerlidir', () => {
    expect(ortamDurumuHesapla('onizleme', 'test', 'test')).toEqual({ yayin: 'onizleme', veri: 'test', yazma: 'acik', tutarli: true, sorun: null })
    expect(ortamDurumuHesapla('yerel', 'test', 'test')).toEqual({ yayin: 'yerel', veri: 'test', yazma: 'acik', tutarli: true, sorun: null })
  })

  it('test beyan edip canlı veritabanına bağlı yayın tutarsızdır ve kapalıdır', () => {
    for (const etiket of ['canli', null] as const) {
      expect(ortamDurumuHesapla('onizleme', 'test', etiket), String(etiket)).toEqual({
        yayin: 'onizleme',
        veri: 'canli',
        yazma: 'kilitli',
        tutarli: false,
        sorun: 'etiket',
      })
    }
  })

  it('önizlemede ara katman da "önizleme" görmüyorsa (kilit uygulanmıyor olabilir) yayın kapalıdır', () => {
    for (const araKatman of ['yerel', 'canli', null] as const) {
      // beyan ve etiket ne olursa olsun: "test" beyanı da bu denetimi atlatmaz
      for (const [beyan, etiket] of [['canli', null], ['test', 'test'], ['test', 'canli']] as const) {
        expect(ortamDurumuHesapla('onizleme', beyan, etiket, araKatman), `${araKatman} ${beyan}`).toEqual({
          yayin: 'onizleme',
          veri: 'canli',
          yazma: 'kilitli',
          tutarli: false,
          sorun: 'kilit',
        })
      }
    }
    expect(ortamDurumuHesapla('onizleme', 'canli', null, 'onizleme').tutarli).toBe(true)
  })

  it('üretim yayını ve yerel çalışma ara katmanın görüşü yüzünden kapanmaz', () => {
    for (const araKatman of ['yerel', 'canli', 'onizleme', null] as const) {
      expect(ortamDurumuHesapla('canli', 'canli', null, araKatman), String(araKatman)).toMatchObject({ yazma: 'acik', tutarli: true })
      expect(ortamDurumuHesapla('yerel', 'canli', null, araKatman), String(araKatman)).toMatchObject({ yazma: 'acik', tutarli: true })
    }
  })
})

describe('ara katman: kilit ve yayın başlığı', () => {
  afterEach(() => vi.unstubAllEnvs())

  function istek(yol: string, method = 'GET', basliklar: Record<string, string> = {}): NextRequest {
    const u = new URL(`https://onizleme.example${TEMEL_YOL}${yol}`)
    return new NextRequest(u, {
      method,
      // aynı kökten gelen istek: köken denetimi geçer, kilit tek başına sınanır
      headers: { host: u.host, origin: u.origin, 'sec-fetch-site': 'same-origin', ...basliklar },
      nextConfig: { basePath: TEMEL_YOL },
    })
  }
  function ortam(vercelOrtami: string, veri = '') {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:9')
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'deneme')
    vi.stubEnv('APP_URL', '')
    vi.stubEnv('VERCEL', vercelOrtami ? '1' : '')
    vi.stubEnv('VERCEL_ENV', vercelOrtami)
    vi.stubEnv('VERI_ORTAMI', veri)
  }
  const iletilenYayin = (y: Response) => y.headers.get(`x-middleware-request-${YAYIN_BASLIGI}`)

  it('canlı veriye bağlı önizleme: yazan istek 403 "yazma_kilitli"; okuyan istek, giriş ve çıkış iletilir', async () => {
    ortam('preview')
    for (const [method, yol] of [
      ['POST', '/api/recompute'],
      ['POST', '/api/import/irsaliye/commit'],
      ['PATCH', '/api/invoices/1'],
      ['PUT', '/api/invoices/1/installments'],
      ['DELETE', '/api/admin/users'],
      ['POST', '/api/auth/password'],
      ['POST', '/api/setup'],
      ['POST', '/api/admin/tohum'],
      ['POST', '/api/auth/login/'],
      ['POST', '/firmalar'],
    ] as const) {
      const y = await middleware(istek(yol, method))
      expect(y.status, `${method} ${yol}`).toBe(403)
      expect(await y.json(), `${method} ${yol}`).toMatchObject({ kod: 'yazma_kilitli' })
      expect(y.headers.get('cache-control')).toBe('no-store')
    }
    for (const [method, yol] of [
      ['GET', '/api/saglik'],
      ['GET', '/api/export/borclar'],
      ['GET', '/login'],
      ['POST', '/api/auth/login'],
      ['POST', '/api/auth/logout'],
    ] as const) {
      const y = await middleware(istek(yol, method))
      expect(y.headers.get('x-middleware-next'), `${method} ${yol}`).toBe('1')
      expect(iletilenYayin(y), `${method} ${yol}`).toBe('onizleme')
    }
  })

  it('test verisi beyan eden önizleme, üretim yayını ve yerel çalışma: yazan istek iletilir', async () => {
    for (const [vercelOrtami, veri, beklenen] of [
      ['preview', 'test', 'onizleme'],
      ['production', '', 'canli'],
      ['production', 'test', 'canli'],
      ['', '', 'yerel'],
    ] as const) {
      ortam(vercelOrtami, veri)
      const y = await middleware(istek('/api/recompute', 'POST'))
      expect(y.headers.get('x-middleware-next'), `${vercelOrtami} ${veri}`).toBe('1')
      expect(iletilenYayin(y), `${vercelOrtami} ${veri}`).toBe(beklenen)
    }
  })

  it('istemcinin gönderdiği yayın başlığı ezilir (uydurma değer sunucuya ulaşmaz)', async () => {
    ortam('')
    const y = await middleware(istek('/api/saglik', 'GET', { [YAYIN_BASLIGI]: 'onizleme' }))
    expect(iletilenYayin(y)).toBe('yerel')
    ortam('preview')
    const z = await middleware(istek('/login', 'GET', { [YAYIN_BASLIGI]: 'canli' }))
    expect(iletilenYayin(z)).toBe('onizleme')
  })

  it('başka siteden gelen yazma isteği kilitten önce köken denetiminde durur', async () => {
    ortam('preview')
    const y = await middleware(istek('/api/recompute', 'POST', { origin: 'https://kotu.example', 'sec-fetch-site': 'cross-site' }))
    expect(y.status).toBe(403)
    expect((await y.json()).kod).toBeUndefined()
  })
})

describe('ortam şeridi', () => {
  it('üretim yayınında ve sıradan yerel çalışmada şerit yoktur', () => {
    expect(seritMetni(ortamDurumuHesapla('canli', 'canli', null))).toBeNull()
    expect(seritMetni(ortamDurumuHesapla('yerel', 'canli', null))).toBeNull()
  })

  it('önizleme, test verisi ve yapılandırma hatası ayrı ayrı duyurulur', () => {
    expect(seritMetni(ortamDurumuHesapla('onizleme', 'canli', null))).toMatchObject({ ton: 'uyari', baslik: 'ÖNİZLEME' })
    expect(seritMetni(ortamDurumuHesapla('onizleme', 'test', 'test'))).toMatchObject({ ton: 'bilgi', baslik: 'TEST VERİSİ' })
    expect(seritMetni(ortamDurumuHesapla('yerel', 'test', 'test'))).toMatchObject({ ton: 'bilgi', baslik: 'TEST VERİSİ' })
    expect(seritMetni(ortamDurumuHesapla('onizleme', 'test', 'canli'))).toMatchObject({ ton: 'hata', baslik: 'YAPILANDIRMA HATASI' })
    const kilit = seritMetni(ortamDurumuHesapla('onizleme', 'canli', null, 'yerel'))
    expect(kilit).toMatchObject({ ton: 'hata', baslik: 'YAPILANDIRMA HATASI' })
    expect(kilit?.aciklama).toContain('yazma kilidinin çalıştığı doğrulanamadı')
  })
})

describe('veritabanı etiketi: kim yazar', () => {
  const KOK = join(__dirname, '..', '..')
  const kaynaklar = (dizin: string): string[] =>
    readdirSync(dizin, { withFileTypes: true }).flatMap((g) => {
      const yol = join(dizin, g.name)
      if (g.isDirectory()) return g.name === '__tests__' ? [] : kaynaklar(yol)
      return /\.tsx?$/.test(g.name) ? [yol] : []
    })

  it('etiket anahtarını yalnız kurulum sihirbazı (yazar) ve ortamDogrula (okur) kullanır', () => {
    const kullananlar = kaynaklar(KOK)
      .filter((d) => /\bORTAM_ANAHTARI\b|key:\s*['"]ortam['"]/.test(readFileSync(d, 'utf8')))
      .map((d) => relative(KOK, d).split(sep).join('/'))
      .sort()
    expect(kullananlar).toEqual(['app/api/setup/route.ts', 'lib/ortamDogrula.ts'])
  })

  it('sihirbaz etiketi yalnız "test" beyanında yazar: kurulum tamamlanmamışsa, anahtar doğrulandıktan sonra, tamamlandı işaretinden önce', () => {
    const k = readFileSync(join(KOK, 'app', 'api', 'setup', 'route.ts'), 'utf8')
    const sira = [
      k.indexOf('settings?.value === true'), // kurulmuş veritabanı burada durur
      k.indexOf('gizliEsit('), // kurulum anahtarı
      k.indexOf("if (veriBeyani() === 'test')"),
      k.indexOf('key: ORTAM_ANAHTARI'),
      k.indexOf('ortamOnbelleginiTemizle()'),
      k.indexOf("key: 'setup_completed', value: true"),
    ]
    for (const i of sira) expect(i).toBeGreaterThan(0)
    expect([...sira].sort((a, b) => a - b)).toEqual(sira)
    expect(k.match(/ORTAM_ANAHTARI/g)?.length).toBe(2) // içe aktarma + tek yazım
  })
})
