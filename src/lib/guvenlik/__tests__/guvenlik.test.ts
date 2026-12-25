import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { REGEX_METIN_UST, VARSAYILAN_KURALLAR, kuralDogrula, kuralEslesir, regexRiskli, type Kural } from '@/lib/engine/kurallar'
import { httpsMi, sertCerez } from '@/lib/guvenlik/cerez'
import { cspOlustur, nonceUret } from '@/lib/guvenlik/csp'
import { CIHAZ_CEREZI, CIHAZ_OMRU_SN, cihazCerezSecenekleri, cihazOzeti, cihazUret } from '@/lib/guvenlik/cihaz'
import {
  anahtarOzeti,
  beklemeMetni,
  denemeBasarili,
  denemeBaslat,
  denemeIptal,
  denemeleriSil,
  girisDogrula,
  guvenSifirla,
  retYaniti,
  sinirYaniti,
} from '@/lib/guvenlik/denemeSiniri'
import { geciciSifre } from '@/lib/guvenlik/geciciSifre'
import { gizliEsit } from '@/lib/guvenlik/gizli'
import { ipNormalle, istemciIp } from '@/lib/guvenlik/istemciIp'
import { ayniKokIstegi } from '@/lib/guvenlik/kokDenetimi'
import { KURAL_SINAMA_MS, sinamaMetinleri, yavasKuralBul } from '@/lib/guvenlik/kuralSuresi'
import { kapatmaCagrisi, oturumlariKapat } from '@/lib/guvenlik/oturumKapat'
import { isaretEslesir, isaretiGeriAl, isaretle, isaretOku, isaretUret } from '@/lib/guvenlik/sifirlamaIsareti'
import { GECICI_SIFRE_DESENI, SIFRE_EN_AZ, sifreDenetle } from '@/lib/guvenlik/sifreKurali'
import { SureAsimi, sureliCalistir } from '@/lib/guvenlik/zamanButcesi'
import { jetonIddialari, jetonOturumu } from '@/lib/jeton'

// Güvenlik katmanının saf yardımcıları (ağ ve veritabanı yok).

describe('istemci adresi', () => {
  it('IPv4 olduğu gibi; port, baştaki sıfır ve boşluk temizlenir', () => {
    expect(ipNormalle('203.0.113.7')).toBe('203.0.113.7')
    expect(ipNormalle(' 203.0.113.7 ')).toBe('203.0.113.7')
    expect(ipNormalle('203.0.113.7:51234')).toBe('203.0.113.7')
    expect(ipNormalle('203.000.113.007')).toBe('203.0.113.7')
  })
  it('IPv6 /64 ön ekine iner: aynı bloktaki adresler tek sayılır', () => {
    const a = ipNormalle('2001:db8:85a3:1:aaaa:bbbb:cccc:dddd')
    expect(a).toBe('2001:db8:85a3:1::/64')
    expect(ipNormalle('2001:0DB8:85A3:0001::1')).toBe(a)
    expect(ipNormalle('[2001:db8:85a3:1::2]:443')).toBe(a)
    expect(ipNormalle('2001:db8:85a3:2::1')).not.toBe(a)
    expect(ipNormalle('fe80::1%eth0')).toBe('fe80:0:0:0::/64')
    expect(ipNormalle('::1')).toBe('0:0:0:0::/64')
  })
  it('IPv4-eşlemeli IPv6 → IPv4', () => {
    expect(ipNormalle('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(ipNormalle('::ffff:cb00:7107')).toBe('203.0.113.7')
  })
  it('tanınmayan değer boş döner (ortak sayaca düşmez)', () => {
    for (const d of [null, undefined, '', 'unknown', '999.1.1.1', '1.2.3', 'a.b.c.d', '1:2', ':::', '2001:db8::1::2', 'x'.repeat(200), '<script>']) {
      expect(ipNormalle(d)).toBe('')
    }
  })
  it('başlıklar: önce x-real-ip, yoksa x-forwarded-for ilk öğe', () => {
    const b = (o: Record<string, string>) => ({ get: (ad: string) => o[ad] ?? null })
    expect(istemciIp(b({ 'x-real-ip': '198.51.100.4', 'x-forwarded-for': '203.0.113.7' }))).toBe('198.51.100.4')
    expect(istemciIp(b({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1, 10.0.0.2' }))).toBe('203.0.113.7')
    expect(istemciIp(b({ 'x-real-ip': 'bozuk', 'x-forwarded-for': '203.0.113.7' }))).toBe('203.0.113.7')
    expect(istemciIp(b({}))).toBe('')
  })
})

describe('aynı kök denetimi (CSRF)', () => {
  const host = 'avrupa-tahsilat-sistem.vercel.app'
  const g = (o: Partial<Parameters<typeof ayniKokIstegi>[0]>) => ayniKokIstegi({ method: 'POST', origin: null, secFetchSite: null, host, ...o })
  it('okuma istekleri her zaman geçer', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get']) {
      expect(g({ method, origin: 'https://kotu.example', secFetchSite: 'cross-site' })).toBe(true)
    }
  })
  it('Origin kendi alan adıysa geçer; başka her şey reddedilir', () => {
    expect(g({ origin: `https://${host}` })).toBe(true)
    expect(g({ origin: `https://${host.toUpperCase()}` })).toBe(true)
    expect(g({ origin: 'https://kotu.example' })).toBe(false)
    expect(g({ origin: `https://${host}.kotu.example` })).toBe(false)
    expect(g({ origin: `https://kotu-${host}` })).toBe(false)
    expect(g({ origin: `https://alt.${host}` })).toBe(false)
    expect(g({ origin: 'null' })).toBe(false)
    expect(g({ origin: '' })).toBe(false)
    expect(g({ origin: 'bozuk değer' })).toBe(false)
  })
  it('port farkı başka köktür', () => {
    expect(g({ origin: 'http://127.0.0.1:3100', host: '127.0.0.1:3100' })).toBe(true)
    expect(g({ origin: 'http://127.0.0.1:3101', host: '127.0.0.1:3100' })).toBe(false)
    expect(g({ origin: `https://${host}:8443` })).toBe(false)
  })
  it('Origin varsa Sec-Fetch-Site ona üstün gelemez', () => {
    expect(g({ origin: 'https://kotu.example', secFetchSite: 'same-origin' })).toBe(false)
  })
  it('Origin yoksa Sec-Fetch-Site belirler', () => {
    expect(g({ secFetchSite: 'same-origin' })).toBe(true)
    expect(g({ secFetchSite: 'none' })).toBe(true)
    expect(g({ secFetchSite: 'same-site' })).toBe(false)
    expect(g({ secFetchSite: 'cross-site' })).toBe(false)
  })
  it('her iki başlık da yoksa (tarayıcı değil) geçer; Host bilinmiyorsa Origin doğrulanamaz', () => {
    expect(g({})).toBe(true)
    expect(g({ method: 'DELETE' })).toBe(true)
    expect(g({ origin: `https://${host}`, host: null })).toBe(false)
    expect(g({ origin: `https://${host}`, host: '' })).toBe(false)
  })
  it('bütün durum değiştiren yöntemler denetlenir', () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'post']) {
      expect(g({ method, origin: 'https://kotu.example' })).toBe(false)
    }
  })

  // Uygulama alan adının sahibi değildir: istek başka bir projeden aktarılır, Host bu
  // yayının kendi adıdır; tarayıcının yazdığı Origin ise genel adrestir.
  describe('aktarılan istek: yayının genel kökü', () => {
    const genel = 'https://www.dayson.tech'
    const a = (o: Partial<Parameters<typeof ayniKokIstegi>[0]>) => g({ ekKokler: [genel], ...o })
    it('Origin genel kökse Host başka olsa da geçer', () => {
      expect(a({ origin: genel })).toBe(true)
      expect(a({ origin: 'https://WWW.DAYSON.TECH' })).toBe(true)
      expect(a({ origin: genel, host: null })).toBe(true)
      for (const method of ['PUT', 'PATCH', 'DELETE']) expect(a({ method, origin: genel })).toBe(true)
    })
    it('yayının kendi adı da geçmeye devam eder', () => {
      expect(a({ origin: `https://${host}` })).toBe(true)
    })
    it('genel köke yalnız BENZEYEN kökler reddedilir', () => {
      for (const origin of [
        'http://www.dayson.tech', // şema farkı
        'https://www.dayson.tech:8443', // port farkı
        'https://dayson.tech', // çıplak alan adı
        'https://alt.www.dayson.tech',
        'https://tahsilat.dayson.tech',
        'https://www.dayson.tech.kotu.example',
        'https://kotu-www.dayson.tech',
        'https://www.dayson.tech@kotu.example',
        'https://kotu.example/https://www.dayson.tech',
        'https://kotu.example',
        'null',
        '',
      ]) {
        expect(a({ origin }), origin).toBe(false)
      }
    })
    it('liste boşsa ya da verilmediyse davranış değişmez', () => {
      expect(g({ origin: genel, ekKokler: [] })).toBe(false)
      expect(g({ origin: genel })).toBe(false)
    })
    it('Origin varsa Sec-Fetch-Site yine üstün gelemez; yoksa yine o belirler', () => {
      expect(a({ origin: 'https://kotu.example', secFetchSite: 'same-origin' })).toBe(false)
      expect(a({ secFetchSite: 'same-origin' })).toBe(true)
      expect(a({ secFetchSite: 'cross-site' })).toBe(false)
      expect(a({ secFetchSite: 'same-site' })).toBe(false)
    })
    it('listedeki değer kök biçiminde değilse (yol, sonda bölü) eşleşmez: kimse yanlışlıkla izin almaz', () => {
      expect(g({ origin: genel, ekKokler: [genel + '/'] })).toBe(false)
      expect(g({ origin: genel, ekKokler: [genel + '/tahsilat'] })).toBe(false)
      expect(g({ origin: 'https://kotu.example', ekKokler: ['*'] })).toBe(false)
    })
  })
})

describe('şifre kuralları', () => {
  const email = 'vedat@avrupagroup.com'
  it('sağlam şifreler kabul edilir', () => {
    for (const s of ['Mavi-Kapi-47-Lale', 'kırmızı balık 2026 göl', 'T7#pq9LmZx2w', 'dogru-at-pil-zimba-9', 'Çiğköfte&Ayran88x']) {
      expect(sifreDenetle(s, { email }), s).toBeNull()
    }
  })
  it('kısa, harfsiz, rakamsız, boşluklu, çok uzun', () => {
    expect(sifreDenetle('Ab1!xyz', { email })).toMatch(new RegExp(`en az ${SIFRE_EN_AZ}`))
    expect(sifreDenetle('Abcdefg12', { email })).toMatch(/en az/)
    expect(sifreDenetle('84736251904', { email })).toMatch(/harf ve bir rakam/)
    expect(sifreDenetle('yalnizcaharfler', { email })).toMatch(/harf ve bir rakam/)
    expect(sifreDenetle(' Mavi-Kapi-47', { email })).toMatch(/boşluk/)
    expect(sifreDenetle('Mavi-Kapi-47 ', { email })).toMatch(/boşluk/)
    expect(sifreDenetle('a1' + 'x'.repeat(71), { email })).toMatch(/çok uzun/)
    // 72 bayt sınırı karakter değil BAYT sayar (ş = 2 bayt)
    expect(sifreDenetle('a1' + 'ş'.repeat(36), { email })).toMatch(/çok uzun/)
    expect(sifreDenetle('a1b2' + 'ş'.repeat(34), { email })).toBeNull()
  })
  it('geçici şifre biçimi yeni şifre olamaz', () => {
    const g = geciciSifre()
    expect(GECICI_SIFRE_DESENI.test(g)).toBe(true)
    expect(sifreDenetle(g, { email })).toMatch(/Geçici şifre/)
    expect(sifreDenetle('tahsilat-ab12-cd34', { email })).toMatch(/Geçici şifre/)
    // rastgele kısmı yalnız harf ya da yalnız rakam olsa da açıklama aynıdır
    expect(sifreDenetle('Tahsilat-ABCD-EFGH', { email })).toMatch(/Geçici şifre/)
    expect(sifreDenetle('Tahsilat-2345-6789', { email })).toMatch(/Geçici şifre/)
    for (let i = 0; i < 200; i++) expect(sifreDenetle(geciciSifre(), { email })).toMatch(/Geçici şifre/)
  })
  it('az çeşitli karakter', () => {
    expect(sifreDenetle('aaaaaaaaa1', { email })).toMatch(/az farklı/)
    expect(sifreDenetle('a1a1a1a1a1a1', { email })).toMatch(/az farklı/)
  })
  it('e-posta adını içeremez (büyük/küçük harf fark etmez)', () => {
    expect(sifreDenetle('Vedat-2026-x9', { email })).toMatch(/e-posta/)
    expect(sifreDenetle('xx9-VEDAT-2026', { email })).toMatch(/e-posta/)
    // iki harfli yerel ad her şifrede geçebilir: denetlenmez
    expect(sifreDenetle('Mavi-Kapi-47-yy', { email: 'yy@avrupagroup.com' })).toBeNull()
    expect(sifreDenetle('Mavi-Kapi-47-Lale', {})).toBeNull()
  })
  it('tahmini kolay kök + rakam/işaret', () => {
    for (const s of ['Avrupa2026!!', 'Tahsilat12345', 'Sifre123456', 'ŞİFRE-2026-!', 'Password2026', 'Qwerty123456', 'Galatasaray1905', '1234567890a', '1q2w3e4r5t6y', 'İstanbul34!!', 'admin1234567']) {
      expect(sifreDenetle(s, { email }), s).toMatch(/kolay tahmin/)
    }
  })
})

describe('geçici şifre', () => {
  it('biçim ve çeşitlilik', () => {
    const uretilen = new Set(Array.from({ length: 300 }, geciciSifre))
    expect(uretilen.size).toBe(300)
    for (const s of uretilen) expect(s).toMatch(/^Tahsilat-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
  })
})

describe('oturum çerezi seçenekleri', () => {
  it('HttpOnly + SameSite=Lax + yol = uygulamanın öneki her zaman; Secure yalnız HTTPS', () => {
    expect(sertCerez({ maxAge: 100, httpOnly: false, sameSite: 'none', path: '/x' }, true)).toEqual({
      maxAge: 100,
      httpOnly: true,
      sameSite: 'lax',
      path: '/tahsilat',
      secure: true,
    })
    expect(sertCerez(undefined, false)).toEqual({ httpOnly: true, sameSite: 'lax', path: '/tahsilat', secure: false })
    // kimlik kitaplığının "/" yolu da (alan adının tamamı: başka projelerin yolları) ezilir
    expect(sertCerez({ path: '/' }, true).path).toBe('/tahsilat')
    // alan adı (Domain) hiç verilmez: çerez yalnız onu veren ada gider, alt alan adlarına değil
    expect(sertCerez({ domain: '.dayson.tech', maxAge: 5 }, true)).toEqual({ maxAge: 5, httpOnly: true, sameSite: 'lax', path: '/tahsilat', secure: true })
    // çerez silme (maxAge 0) seçenekleri korunur
    expect(sertCerez({ maxAge: 0 }, true).maxAge).toBe(0)
  })
  describe('httpsMi', () => {
    afterEach(() => vi.unstubAllEnvs())
    it('başlığa göre', () => {
      vi.stubEnv('VERCEL', '')
      expect(httpsMi('https')).toBe(true)
      expect(httpsMi('HTTPS, http')).toBe(true)
      expect(httpsMi('http')).toBe(false)
      expect(httpsMi('http, https')).toBe(false)
      expect(httpsMi(null)).toBe(false)
    })
    it('Vercel üzerinde her zaman HTTPS', () => {
      vi.stubEnv('VERCEL', '1')
      expect(httpsMi(null)).toBe(true)
      expect(httpsMi('http')).toBe(true)
    })
  })
})

describe('içerik güvenlik politikası', () => {
  it('nonce: her çağrıda farklı, 144 bit, base64', () => {
    const uretilen = new Set(Array.from({ length: 200 }, nonceUret))
    expect(uretilen.size).toBe(200)
    for (const n of uretilen) expect(n).toMatch(/^[A-Za-z0-9+/]{24}$/)
  })
  it('üretim politikası: satır içi betik ve eval yok, dış kaynak yok', () => {
    const csp = cspOlustur({ nonce: 'ABC123', gelistirme: false, https: true })
    const y = Object.fromEntries(csp.split('; ').map((s) => [s.split(' ')[0], s.split(' ').slice(1)]))
    expect(y['default-src']).toEqual([`'self'`])
    expect(y['script-src']).toEqual([`'self'`, `'nonce-ABC123'`, `'strict-dynamic'`])
    expect(y['object-src']).toEqual([`'none'`])
    expect(y['frame-ancestors']).toEqual([`'none'`])
    expect(y['base-uri']).toEqual([`'self'`])
    expect(y['form-action']).toEqual([`'self'`])
    expect(y['connect-src']).toEqual([`'self'`])
    expect(y['upgrade-insecure-requests']).toEqual([])
    expect(csp).not.toMatch(/unsafe-eval/)
    expect(y['script-src']).not.toContain(`'unsafe-inline'`)
    // hiçbir yönergede dış alan adı ya da joker yok
    expect(csp).not.toMatch(/https?:|\*/)
  })
  it('geliştirmede eval açık; http üzerinde yükseltme yok', () => {
    const csp = cspOlustur({ nonce: 'N', gelistirme: true, https: false })
    expect(csp).toMatch(/script-src [^;]*'unsafe-eval'/)
    expect(csp).not.toMatch(/upgrade-insecure-requests/)
  })
})

describe('gizli değer karşılaştırma', () => {
  it('eşitlik', () => {
    expect(gizliEsit('Bearer abc', 'Bearer abc')).toBe(true)
    expect(gizliEsit('Bearer abd', 'Bearer abc')).toBe(false)
    expect(gizliEsit('Bearer abc ', 'Bearer abc')).toBe(false)
    expect(gizliEsit('a', 'a'.repeat(5000))).toBe(false)
    expect(gizliEsit('ğüşiöç', 'ğüşiöç')).toBe(true)
  })
  it('boş / eksik değer asla eşit değildir', () => {
    expect(gizliEsit('', '')).toBe(false)
    expect(gizliEsit(null, null)).toBe(false)
    expect(gizliEsit(undefined, 'x')).toBe(false)
    expect(gizliEsit('x', '')).toBe(false)
  })
})

describe('deneme sınırı (istemci tarafı)', () => {
  const sessiz = () => vi.spyOn(console, 'error').mockImplementation(() => undefined)
  afterEach(() => vi.restoreAllMocks())

  /** rpc / from çağrılarını kaydeden sahte servis istemcisi */
  function sahte(rpcYaniti: { data: unknown; error: { message: string } | null }, silmeHatasi: { message: string } | null = null) {
    const cagri: Array<{ ad: string; arg: unknown }> = []
    const silme: Array<Array<[string, unknown]>> = []
    const admin = {
      rpc: (ad: string, arg: unknown) => {
        cagri.push({ ad, arg })
        return Promise.resolve(rpcYaniti)
      },
      from: (tablo: string) => ({
        delete: () => {
          const kosullar: Array<[string, unknown]> = [['tablo', tablo]]
          silme.push(kosullar)
          const zincir = {
            eq: (alan: string, deger: unknown) => {
              kosullar.push([alan, deger])
              return zincir
            },
            in: (alan: string, degerler: unknown) => {
              kosullar.push([alan, degerler])
              return zincir
            },
            or: (ifade: string) => {
              kosullar.push(['or', ifade])
              return zincir
            },
            then: (coz: (v: { error: { message: string } | null }) => unknown) => Promise.resolve({ error: silmeHatasi }).then(coz),
          }
          return zincir
        },
      }),
    } as unknown as SupabaseClient
    return { admin, cagri, silme }
  }

  it('anahtar özeti: düz metin değil, büyük/küçük harf ve boşluk duyarsız', () => {
    const o = anahtarOzeti('Vedat@AvrupaGroup.com ')
    expect(o).toMatch(/^[0-9a-f]{64}$/)
    expect(o).toBe(anahtarOzeti('vedat@avrupagroup.com'))
    expect(o).not.toBe(anahtarOzeti('vedat@avrupagroup.co'))
  })
  it('izin verildi: deneme kimliği döner; e-posta veritabanına özet olarak gider', async () => {
    const { admin, cagri } = sahte({ data: { izin: true, deneme_id: 42 }, error: null })
    expect(await denemeBaslat(admin, 'giris', 'A@b.com', '203.0.113.7')).toEqual({ izin: true, denemeId: 42, hesap: null })
    expect(cagri).toEqual([{ ad: 'rpc_giris_baslat', arg: { p_tur: 'giris', p_anahtar: anahtarOzeti('a@b.com'), p_ip: '203.0.113.7' } }])
    expect(JSON.stringify(cagri)).not.toContain('b.com')
  })
  it('e-posta verilirse "etkin hesap var mı" bilgisi döner (yalnız kesin true / false; başka her şey null)', async () => {
    for (const [donen, beklenen] of [
      [true, true],
      [false, false],
      [null, null],
      [undefined, null],
      ['true', null],
      [1, null],
    ] as Array<[unknown, boolean | null]>) {
      const { admin, cagri } = sahte({ data: { izin: true, deneme_id: 7, hesap: donen }, error: null })
      expect(await denemeBaslat(admin, 'giris', 'a@b.com', '203.0.113.7', null, 'a@b.com'), String(donen)).toEqual({ izin: true, denemeId: 7, hesap: beklenen })
      expect((cagri[0].arg as { p_eposta?: string }).p_eposta).toBe('a@b.com')
    }
    // e-posta verilmezse parametre hiç gönderilmez (şifre doğrulama denemeleri)
    const { admin, cagri } = sahte({ data: { izin: true, deneme_id: 7 }, error: null })
    await denemeBaslat(admin, 'sifre', 'kullanici-kimligi', '203.0.113.7')
    expect(Object.keys(cagri[0].arg as object)).toEqual(['p_tur', 'p_anahtar', 'p_ip'])
  })
  it('giriş doğrulaması: geçerli / bekle / hata (yanıt beklenen biçimde değilse güvenli taraf: hata)', async () => {
    const d = async (data: unknown, error: { message: string } | null = null) => {
      const { admin, cagri } = sahte({ data, error })
      const r = await girisDogrula(admin, 'kimlik-1', 42)
      expect(cagri).toEqual([{ ad: 'rpc_giris_dogrula', arg: { p_user_id: 'kimlik-1', p_deneme_id: 42 } }])
      return r
    }
    expect(await d({ gecerli: true })).toEqual({ durum: 'gecerli' })
    expect(await d({ gecerli: false, bekle_ms: 9321.4 })).toEqual({ durum: 'bekle', bekleMs: 9321 })
    expect(await d({ gecerli: false, bekle_ms: -5 })).toEqual({ durum: 'bekle', bekleMs: 0 })
    expect(await d({ gecerli: false })).toEqual({ durum: 'bekle', bekleMs: 0 })
    expect(await d({ gecerli: false, bekle_ms: 'çok' })).toEqual({ durum: 'bekle', bekleMs: 0 })
    const gunluk = sessiz()
    expect(await d(null, { message: 'bağlantı yok' })).toEqual({ durum: 'hata' })
    expect(await d(null)).toEqual({ durum: 'hata' })
    expect(await d({ gecerli: 'evet' })).toEqual({ durum: 'hata' })
    expect(await d('beklenmeyen')).toEqual({ durum: 'hata' })
    expect(gunluk).toHaveBeenCalledTimes(4)
  })
  it('güven sıfırlama: yalnız BAŞARILI kayıtlar silinir; şifreyi değiştiren cihazınki korunur', async () => {
    const ozet = 'a'.repeat(64)
    const { admin, silme } = sahte({ data: null, error: null })
    expect(await guvenSifirla(admin, ['A@b.com', 'kimlik-1', ' '], ozet)).toBe(true)
    expect(silme).toEqual([
      [
        ['tablo', 'login_attempts'],
        ['key_hash', [anahtarOzeti('a@b.com'), anahtarOzeti('kimlik-1')]],
        ['succeeded', true],
        ['or', `device_hash.is.null,device_hash.neq.${ozet}`],
      ],
    ])
    // cihaz özeti yoksa / beklenen biçimde değilse süzgece KONMAZ (hepsi silinir)
    for (const bozuk of [null, '', 'kisa', 'A'.repeat(64), `${'a'.repeat(63)},`, `${'a'.repeat(60)}),x)`]) {
      const s2 = sahte({ data: null, error: null })
      await guvenSifirla(s2.admin, ['a@b.com'], bozuk)
      expect(s2.silme[0].map((k) => k[0]), String(bozuk)).toEqual(['tablo', 'key_hash', 'succeeded'])
    }
    // anahtar yoksa istek yapılmaz; hata günlüğe yazılır ve false döner
    const s3 = sahte({ data: null, error: null })
    expect(await guvenSifirla(s3.admin, ['', '  '])).toBe(true)
    expect(s3.silme).toEqual([])
    const gunluk = sessiz()
    expect(await guvenSifirla(sahte({ data: null, error: null }, { message: 'yazılamadı' }).admin, ['a@b.com'])).toBe(false)
    expect(gunluk).toHaveBeenCalledTimes(1)
  })
  it('cihaz çerezinin özeti varsa sayaca iletilir; yoksa parametre hiç gönderilmez', async () => {
    const { admin, cagri } = sahte({ data: { izin: true, deneme_id: 1, guven: 'cihaz' }, error: null })
    await denemeBaslat(admin, 'giris', 'a@b.com', '203.0.113.7', 'ozet-1')
    await denemeBaslat(admin, 'giris', 'a@b.com', '203.0.113.7', null)
    await denemeBaslat(admin, 'giris', 'a@b.com', '203.0.113.7', '')
    expect(cagri.map((c) => (c.arg as { p_cihaz?: string }).p_cihaz)).toEqual(['ozet-1', undefined, undefined])
    expect(cagri.map((c) => Object.keys(c.arg as object).includes('p_cihaz'))).toEqual([true, false, false])
  })
  it('sınır aşıldı: bekleme süresi (en az 1 sn)', async () => {
    expect(await denemeBaslat(sahte({ data: { izin: false, bekle_sn: 734.4 }, error: null }).admin, 'giris', 'a', '')).toEqual({ izin: false, neden: 'sinir', bekleSn: 734 })
    expect(await denemeBaslat(sahte({ data: { izin: false, bekle_sn: 0 }, error: null }).admin, 'giris', 'a', '')).toEqual({ izin: false, neden: 'sinir', bekleSn: 1 })
    expect(await denemeBaslat(sahte({ data: { izin: false }, error: null }).admin, 'giris', 'a', '')).toEqual({ izin: false, neden: 'sinir', bekleSn: 60 })
  })
  it('sayaç arızasında deneme REDDEDİLİR (sınırsız denemeye kapı açılmaz), hata günlüğe yazılır', async () => {
    const gunluk = sessiz()
    const arizalar: Array<{ data: unknown; error: { message: string } | null }> = [
      { data: null, error: { message: 'bağlantı yok' } },
      { data: 'beklenmeyen', error: null },
      { data: null, error: null },
      { data: { izin: 'evet' }, error: null },
      { data: { izin: true }, error: null }, // izin var ama deneme kimliği yok
      { data: { izin: true, deneme_id: '7' }, error: null },
    ]
    for (const a of arizalar) {
      expect(await denemeBaslat(sahte(a).admin, 'giris', 'a', ''), JSON.stringify(a)).toEqual({ izin: false, neden: 'hata' })
    }
    expect(gunluk).toHaveBeenCalledTimes(arizalar.length)
  })
  it('başarı ve iptal', async () => {
    const s = sahte({ data: null, error: null })
    await denemeBasarili(s.admin, 7)
    await denemeBasarili(s.admin, 8, 'yeni-ozet')
    expect(s.cagri).toEqual([
      { ad: 'rpc_giris_bitir', arg: { p_deneme_id: 7, p_basarili: true } },
      { ad: 'rpc_giris_bitir', arg: { p_deneme_id: 8, p_basarili: true, p_yeni_cihaz: 'yeni-ozet' } },
    ])
    await denemeIptal(s.admin, 7)
    // yalnız o deneme ve yalnız başarıya çevrilmemişse silinir
    expect(s.silme).toEqual([[['tablo', 'login_attempts'], ['id', 7], ['succeeded', false]]])
  })
  it('hesabın deneme kayıtlarını silme: e-posta ve kimlik özetleriyle; boş anahtar yok sayılır', async () => {
    const s = sahte({ data: null, error: null })
    expect(await denemeleriSil(s.admin, ['Ali@Ornek.com ', 'u-1', '', '  '])).toBe(true)
    expect(s.silme).toEqual([[['tablo', 'login_attempts'], ['key_hash', [anahtarOzeti('ali@ornek.com'), anahtarOzeti('u-1')]]]])
    expect(JSON.stringify(s.silme)).not.toContain('ornek.com')
    // silinecek anahtar yoksa veritabanına gidilmez (koşulsuz silme asla yapılmaz)
    const bos = sahte({ data: null, error: null })
    expect(await denemeleriSil(bos.admin, ['', ' '])).toBe(true)
    expect(await denemeleriSil(bos.admin, [])).toBe(true)
    expect(bos.silme).toEqual([])
    const gunluk = sessiz()
    expect(await denemeleriSil(sahte({ data: null, error: null }, { message: 'yetki yok' }).admin, ['a'])).toBe(false)
    expect(gunluk).toHaveBeenCalledTimes(1)
  })
  it('bekleme metni ve 429 yanıtı', () => {
    expect(beklemeMetni(1)).toBe('1 saniye')
    expect(beklemeMetni(0)).toBe('1 saniye')
    expect(beklemeMetni(59)).toBe('59 saniye')
    expect(beklemeMetni(60)).toBe('1 dakika')
    expect(beklemeMetni(61)).toBe('2 dakika')
    expect(beklemeMetni(900)).toBe('15 dakika')
    expect(sinirYaniti(900)).toEqual({
      govde: { error: 'Çok fazla hatalı deneme yapıldı. 15 dakika sonra yeniden deneyin.', bekleSn: 900 },
      basliklar: { 'Retry-After': '900', 'Cache-Control': 'no-store' },
    })
  })
  it('ret yanıtı: sınır → 429, sayaç arızası → 503 (ayrıntı vermeden)', () => {
    expect(retYaniti({ izin: false, neden: 'sinir', bekleSn: 45 })).toEqual({
      durum: 429,
      govde: { error: 'Çok fazla hatalı deneme yapıldı. 45 saniye sonra yeniden deneyin.', bekleSn: 45 },
      basliklar: { 'Retry-After': '45', 'Cache-Control': 'no-store' },
    })
    expect(retYaniti({ izin: false, neden: 'hata' })).toEqual({
      durum: 503,
      govde: { error: 'İşlem şu anda yapılamıyor. Biraz sonra yeniden deneyin.' },
      basliklar: { 'Retry-After': '30', 'Cache-Control': 'no-store' },
    })
  })
})

describe('bilinen cihaz çerezi', () => {
  it('değer: 256 bit rastgele, her seferinde farklı; özet 64 haneli ve düz değeri içermez', () => {
    const a = cihazUret()
    const b = cihazUret()
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(a).not.toBe(b)
    const o = cihazOzeti(a)
    expect(o).toMatch(/^[0-9a-f]{64}$/)
    expect(o).toBe(cihazOzeti(a))
    expect(o).not.toBe(cihazOzeti(b))
    expect(o).not.toContain(a)
  })
  it('beklenen biçimde olmayan çerez yok sayılır', () => {
    for (const d of [null, undefined, '', 'kisa', 'a'.repeat(31), 'a'.repeat(65), 'a'.repeat(40) + ' ', 'a'.repeat(40) + ';x=1', 'ğ'.repeat(40), '../'.repeat(15)]) {
      expect(cihazOzeti(d), String(d)).toBeNull()
    }
    expect(cihazOzeti('a'.repeat(32))).not.toBeNull()
    expect(cihazOzeti('a'.repeat(64))).not.toBeNull()
  })
  it('çerez seçenekleri: HttpOnly, SameSite=Strict, yalnız kimlik uçlarına, 90 gün; Secure yalnız HTTPS', () => {
    expect(CIHAZ_CEREZI).toBe('ats-cihaz')
    expect(cihazCerezSecenekleri(true)).toEqual({ httpOnly: true, secure: true, sameSite: 'strict', path: '/tahsilat/api/auth', maxAge: CIHAZ_OMRU_SN })
    expect(cihazCerezSecenekleri(false).secure).toBe(false)
    expect(CIHAZ_OMRU_SN).toBe(90 * 86_400)
  })
})

describe('şifre sıfırlama işareti', () => {
  afterEach(() => vi.restoreAllMocks())

  it('özet: şifreyi içermez, her seferinde farklı tuzla üretilir, yalnız doğru şifreyle eşleşir', async () => {
    const sifre = geciciSifre()
    const a = await isaretUret(sifre)
    const b = await isaretUret(sifre)
    expect(a).toMatch(/^s1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/)
    expect(a).not.toBe(b)
    expect(a).not.toContain(sifre)
    expect(a.length).toBeGreaterThanOrEqual(20) // veritabanı alt sınırı
    expect(await isaretEslesir(sifre, a)).toBe(true)
    expect(await isaretEslesir(sifre, b)).toBe(true)
    expect(await isaretEslesir(sifre + ' ', a)).toBe(false)
    expect(await isaretEslesir(sifre.toLowerCase(), a)).toBe(false)
    expect(await isaretEslesir(geciciSifre(), a)).toBe(false)
    expect(await isaretEslesir('', a)).toBe(false)
  })

  it('tanınmayan ya da bozuk işaret hiçbir şifreyle eşleşmez (kapalı taraf)', async () => {
    const sifre = 'Tahsilat-ABCD-2345'
    const [, tuz, ozet] = (await isaretUret(sifre)).split('$')
    const bozuklar = ['', 'duz-metin', sifre, ['s2', tuz, ozet].join('$'), ['s1', tuz].join('$'), ['s1', tuz, ozet, 'fazla'].join('$'), ['s1', tuz.slice(2), ozet].join('$'), ['s1', tuz, ozet.slice(4)].join('$'), 's1$$']
    for (const bozuk of bozuklar) {
      expect(await isaretEslesir(sifre, bozuk), bozuk).toBe(false)
    }
  })

  /** from('password_resets') okuma / silme ve rpc çağrılarını kaydeden sahte servis istemcisi */
  function sahte(o: { satir?: unknown; okumaHatasi?: string; rpc?: { data: unknown; error: { message: string } | null }; silmeHatasi?: string }) {
    const cagri: Array<{ ad: string; arg: Record<string, unknown> }> = []
    const kosullar: Array<[string, unknown]> = []
    const admin = {
      rpc: (ad: string, arg: Record<string, unknown>) => {
        cagri.push({ ad, arg })
        return Promise.resolve(o.rpc ?? { data: true, error: null })
      },
      from: (tablo: string) => {
        kosullar.push(['tablo', tablo])
        const zincir = {
          select: (kolonlar: string) => {
            kosullar.push(['select', kolonlar])
            return zincir
          },
          delete: () => {
            kosullar.push(['delete', true])
            return zincir
          },
          eq: (alan: string, deger: unknown) => {
            kosullar.push([alan, deger])
            return zincir
          },
          maybeSingle: () => Promise.resolve(o.okumaHatasi ? { data: null, error: { message: o.okumaHatasi } } : { data: o.satir ?? null, error: null }),
          then: (coz: (v: { error: { message: string } | null }) => unknown) => Promise.resolve({ error: o.silmeHatasi ? { message: o.silmeHatasi } : null }).then(coz),
        }
        return zincir
      },
    } as unknown as SupabaseClient
    return { admin, cagri, kosullar }
  }

  it('okuma: yok / var / hata ayrı ayrı döner (hata "yok" sayılmaz)', async () => {
    expect(await isaretOku(sahte({}).admin, 'u1')).toEqual({ durum: 'yok' })
    const dolu = sahte({ satir: { secret_hash: 's1$x$y' } })
    expect(await isaretOku(dolu.admin, 'u1')).toEqual({ durum: 'var', ozet: 's1$x$y' })
    expect(dolu.kosullar).toEqual([
      ['tablo', 'password_resets'],
      ['select', 'secret_hash'],
      ['user_id', 'u1'],
    ])
    expect(await isaretOku(sahte({ okumaHatasi: 'bağlantı yok' }).admin, 'u1')).toEqual({ durum: 'hata', mesaj: 'bağlantı yok' })
    expect(await isaretOku(sahte({ satir: { secret_hash: '' } }).admin, 'u1')).toEqual({ durum: 'yok' })
  })

  it('işaretleme: veritabanına şifrenin kendisi değil özeti gider; başarısızlık null döner', async () => {
    const sifre = geciciSifre()
    const iyi = sahte({})
    const ozet = await isaretle(iyi.admin, 'u1', sifre)
    expect(ozet).not.toBeNull()
    expect(iyi.cagri).toEqual([{ ad: 'rpc_sifirlama_isaretle', arg: { p_user_id: 'u1', p_ozet: ozet } }])
    expect(JSON.stringify(iyi.cagri)).not.toContain(sifre)
    expect(await isaretEslesir(sifre, ozet!)).toBe(true)

    const hata = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await isaretle(sahte({ rpc: { data: null, error: { message: 'kapalı' } } }).admin, 'u1', sifre)).toBeNull()
    expect(await isaretle(sahte({ rpc: { data: false, error: null } }).admin, 'u1', sifre)).toBeNull() // profil yok
    expect(hata).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(hata.mock.calls)).not.toContain(sifre)
  })

  it('geri alma: yalnız KENDİ yazdığı özeti siler (araya giren başka sıfırlamanın işaretine dokunmaz)', async () => {
    const s = sahte({})
    await isaretiGeriAl(s.admin, 'u1', 's1$tuz$ozet')
    expect(s.kosullar).toEqual([
      ['tablo', 'password_resets'],
      ['delete', true],
      ['user_id', 'u1'],
      ['secret_hash', 's1$tuz$ozet'],
    ])
    const hata = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(isaretiGeriAl(sahte({ silmeHatasi: 'kapalı' }).admin, 'u1', 'x')).resolves.toBeUndefined()
    expect(hata).toHaveBeenCalledTimes(1)
  })
})

describe('oturum kapatma çağrısı (yeniden denemeli)', () => {
  afterEach(() => vi.restoreAllMocks())

  /** Sırayla verilen yanıtları döndüren sahte servis istemcisi ('at' → istisna fırlatır) */
  function sahte(yanitlar: Array<{ data?: unknown; error?: { message: string } | null } | 'at'>) {
    const cagri: Array<{ ad: string; arg: unknown }> = []
    const admin = {
      rpc: (ad: string, arg: unknown) => {
        cagri.push({ ad, arg })
        const y = yanitlar[Math.min(cagri.length - 1, yanitlar.length - 1)]
        if (y === 'at') return Promise.reject(new Error('bağlantı koptu'))
        return Promise.resolve({ data: y.data ?? null, error: y.error ?? null })
      },
    } as unknown as SupabaseClient
    return { admin, cagri }
  }

  it('ilk denemede başarı: tek çağrı, sonuç aynen döner', async () => {
    const s = sahte([{ data: { acik: true, isaret_kalkti: true } }])
    expect(await kapatmaCagrisi(s.admin, 'rpc_sifre_degisti', { p_user_id: 'u1', p_koru: 'o1', p_ozet: null })).toEqual({ veri: { acik: true, isaret_kalkti: true }, hata: null })
    expect(s.cagri).toEqual([{ ad: 'rpc_sifre_degisti', arg: { p_user_id: 'u1', p_koru: 'o1', p_ozet: null } }])
  })

  it('geçici hata (kilit çakışması, kopan bağlantı) yeniden denenir', async () => {
    const s = sahte([{ error: { message: 'deadlock detected' } }, 'at', { data: 3 }])
    expect(await kapatmaCagrisi<number>(s.admin, 'rpc_oturumlari_kapat', { p_user_id: 'u1' })).toEqual({ veri: 3, hata: null })
    expect(s.cagri).toHaveLength(3)
  })

  it('üç denemede de olmazsa hata döner; oturumlariKapat false döner ve günlüğe yazar', async () => {
    const s = sahte([{ error: { message: 'kapalı' } }])
    expect(await kapatmaCagrisi(s.admin, 'rpc_oturumlari_kapat', { p_user_id: 'u1' })).toEqual({ veri: null, hata: 'kapalı' })
    expect(s.cagri).toHaveLength(3)

    const hata = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await oturumlariKapat(sahte([{ error: { message: 'kapalı' } }]).admin, 'u1', 'deneme')).toBe(false)
    expect(hata).toHaveBeenCalledWith('[deneme] oturumlar kapatılamadı:', 'kapalı')
    const iyi = sahte([{ data: 2 }])
    expect(await oturumlariKapat(iyi.admin, 'u1', 'deneme')).toBe(true)
    expect(iyi.cagri).toEqual([{ ad: 'rpc_oturumlari_kapat', arg: { p_user_id: 'u1' } }])
  })
})

describe('jeton iddiaları', () => {
  const jwt = (govde: unknown) => `b.${Buffer.from(JSON.stringify(govde)).toString('base64url')}.i`
  const OTURUM = '3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d'
  it('iddialar ve oturum kimliği (session_id) okunur', () => {
    expect(jetonIddialari(jwt({ sub: 'u', role: 'authenticated' }))).toEqual({ sub: 'u', role: 'authenticated' })
    expect(jetonOturumu(jwt({ sub: 'u', session_id: OTURUM }))).toBe(OTURUM)
    // veritabanındaki karşılaştırmayla aynı biçim: küçük harf
    expect(jetonOturumu(jwt({ session_id: OTURUM.toUpperCase() }))).toBe(OTURUM)
  })
  it('eksik / bozuk jeton null döner', () => {
    for (const d of [null, undefined, '', 'tek-parca', 'a.b.c', jwt('metin'), jwt([1, 2]), jwt(null)]) {
      expect(jetonIddialari(d)).toBeNull()
      expect(jetonOturumu(d)).toBeNull()
    }
    for (const session_id of [null, 7, '', 'uuid-degil', OTURUM + '0', ` ${OTURUM}`, { id: OTURUM }, `${OTURUM}' or '1'='1`]) {
      expect(jetonOturumu(jwt({ session_id })), JSON.stringify(session_id)).toBeNull()
    }
  })
})

describe('riskli düzenli ifadeler', () => {
  it('sıradan kalıplar kabul edilir (hazır kurallar dahil)', () => {
    for (const d of [
      '^\\d+$',
      'AVI\\d+|REVIZE|IRS',
      '^(IRS|AVI)\\d{6}$',
      'REV(IZE)?',
      '^[A-Z]{2,3}-\\d+$',
      '(AB)+',
      '(\\d{2})+',
      '^(?:PRJ|KNS)[-_ ]?\\d{4}',
      '(?<yil>\\d{4})-(?<no>\\d+)',
      '[(+*]+X',
      '\\(\\d+\\)+',
      'A.*B',
      '^.{3,}$',
      '(a|b)c',
      'x(?=\\d+)',
      '[^\\]]+]',
    ]) {
      expect(regexRiskli(d), d).toBe(false)
    }
  })
  it('iç içe yineleme, yinelenen seçenek ve geri başvuru reddedilir', () => {
    for (const d of [
      '(a+)+',
      '(a*)*',
      '(a+)*$',
      '(\\d+,?){2,}',
      '(a|ab)*',
      '(a|b)+',
      '((a|ab))+',
      '((a+))+',
      '(?:a+)+',
      '(?<ad>x+)+',
      '(.*,)*',
      '(a?a?)+',
      '([a-z]+\\s?)+$',
      '(a+){2}',
      '(a+)+?',
      '(\\w+)\\1',
      '(?<x>a)\\k<x>',
      '^(\\d+)*$',
      '(a{1,5}){2,}',
    ]) {
      expect(regexRiskli(d), d).toBe(true)
    }
  })
  it('kural doğrulaması riskli ifadeyi açıklamayla reddeder', () => {
    const kategoriler = [{ kod: 'A', aktif: true }]
    const k = (deger: string): Kural => ({ kategori_kod: 'A', alan: 'BELGE_NO', islec: 'REGEX', deger, sonuc: 'ATA', sira: 10, aktif: true, aciklama: null })
    expect(kuralDogrula(k('(a+)+$'), kategoriler)).toMatch(/karmaşık/)
    expect(kuralDogrula(k('^\\d+$'), kategoriler)).toBeNull()
    expect(kuralDogrula(k('AVI\\d+|REVIZE|IRS'), kategoriler)).toBeNull()
    // REGEX olmayan işleçte aynı metin düz metindir: denetlenmez
    expect(kuralDogrula({ ...k('(a+)+'), islec: 'ICERIR' }, kategoriler)).toBeNull()
  })
})

describe('süre sınırı (eşzamanlı işler)', () => {
  it('değeri ve hatayı olduğu gibi geçirir', () => {
    expect(sureliCalistir(() => 41 + 1, 1000)).toBe(42)
    const nesne = { a: [1, 2, 3] }
    expect(sureliCalistir(() => nesne, 1000)).toBe(nesne)
    class Ozel extends Error {}
    expect(() =>
      sureliCalistir(() => {
        throw new Ozel('içeriden')
      }, 1000),
    ).toThrow(Ozel)
  })
  it('bitmeyen düzenli ifadeyi keser; süreç çalışmaya devam eder', () => {
    const kalip = new RegExp('^' + '\\d*'.repeat(12) + 'X')
    const metin = '7'.repeat(40)
    const bas = Date.now()
    let hata: unknown = null
    try {
      sureliCalistir(() => kalip.test(metin), 200)
    } catch (e) {
      hata = e
    }
    const sure = Date.now() - bas
    expect(hata).toBeInstanceOf(SureAsimi)
    expect((hata as SureAsimi).sureMs).toBe(200)
    expect(sure).toBeGreaterThanOrEqual(150)
    expect(sure).toBeLessThan(3000)
    // kesintiden sonra aynı süreçte iş yapılabilir
    expect(sureliCalistir(() => /^\d+$/.test('123'), 200)).toBe(true)
  })
  it('sonsuz döngüyü de keser', () => {
    expect(() =>
      sureliCalistir(() => {
        for (;;) {
          /* bitmez */
        }
      }, 100),
    ).toThrow(SureAsimi)
  })
})

describe('düzenli ifadelerin süre denetimi', () => {
  const k = (deger: string, islec: Kural['islec'] = 'REGEX'): Kural => ({ kategori_kod: 'A', alan: 'BELGE_NO', islec, deger, sonuc: 'ATA', sira: 10, aktif: true, aciklama: null })

  it('deneme metinleri: kalıbın kendi karakterlerinden, en uzun metin boyunda, sınırlı sayıda', () => {
    const m = sinamaMetinleri('^AVI\\d+-(?:REV|X)\\s*$')
    expect(m.length).toBeGreaterThan(8)
    expect(m.length).toBeLessThanOrEqual(2 * (14 + 6))
    expect(m.every((x) => x.length <= REGEX_METIN_UST)).toBe(true)
    for (const parca of ['0', 'A', ' ', '-', 'V', 'I', 'R', 'E', 'X']) {
      expect(m.some((x) => x.startsWith(parca.repeat(50))), parca).toBe(true)
    }
    // yan yana geçen karakter çiftleri de denenir ("AV", "VI", …)
    expect(m.some((x) => x.startsWith('AVAVAV'))).toBe(true)
    // çok uzun / tekrarlı kalıpta sayı sınırlı kalır
    expect(sinamaMetinleri('abcdefghijklmnopqrstuvwxyz0123456789'.repeat(5)).length).toBeLessThanOrEqual(2 * (14 + 6))
  })
  it('sıradan kalıplar (hazır kurallar dahil) hızlıdır', () => {
    const kurallar = [
      ...VARSAYILAN_KURALLAR,
      ...['^\\d+$', 'AVI\\d+|REVIZE|IRS', '^(IRS|AVI)\\d{6}$', 'REV(IZE)?', '^[A-Z]{2,3}-\\d+$', '(AB)+', 'A.*B', 'IADE.*FATURA.*REV', '^.{3,}$', '\\d+-\\d+$', '^\\s*AVI\\s*\\d+\\s*$'].map((d) => k(d)),
    ]
    const bas = Date.now()
    expect(yavasKuralBul(kurallar)).toBeNull()
    expect(Date.now() - bas).toBeLessThan(KURAL_SINAMA_MS * 4)
  })
  it('art arda sınırsız yineleme içeren kalıbı bulur (yazım denetiminden geçse de) ve sırasını verir', () => {
    const kotuler = ['^' + '\\d*'.repeat(10) + 'X', '^' + 'a*'.repeat(12) + '$X', '^' + '(?:ab)*'.repeat(9) + 'X', '^' + '[0-9]*\\d*'.repeat(6) + '!!']
    for (const d of kotuler) {
      expect(regexRiskli(d), d).toBe(false) // yazım denetimi yakalamıyor
      expect(kuralDogrula(k(d), [{ kod: 'A', aktif: true }]), d).toBeNull()
      expect(yavasKuralBul([k('^\\d+$'), k('düz metin', 'ICERIR'), k(d)], 150), d).toBe(3)
    }
    // REGEX olmayan işleçte aynı metin düz metindir; derlenemeyen kalıp atlanır
    expect(yavasKuralBul([k(kotuler[0], 'ICERIR'), k('(')], 150)).toBeNull()
  })
  it('düzenli ifade en çok REGEX_METIN_UST karakterlik metinde denenir; diğer işleçler etkilenmez', () => {
    expect(REGEX_METIN_UST).toBe(256)
    const uzun = 'A'.repeat(300) + 'SON'
    expect(kuralEslesir(k('SON$'), uzun, '')).toBe(false)
    expect(kuralEslesir(k('^A+$'), uzun, '')).toBe(true) // ilk 256 karakter
    expect(kuralEslesir(k('SON', 'BITER'), uzun, '')).toBe(true)
    expect(kuralEslesir(k('SON', 'ICERIR'), uzun, '')).toBe(true)
    const kisa = 'A'.repeat(253) + 'SON'
    expect(kisa.length).toBe(REGEX_METIN_UST)
    expect(kuralEslesir(k('SON$'), kisa, '')).toBe(true)
  })
})
