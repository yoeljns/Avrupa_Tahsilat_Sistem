import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { epostaGonder, epostaKurulu, type Eposta } from '../eposta'

// E-posta gönderimi: isteğin biçimi, aynı işin iki kez gönderilmemesi (Idempotency-Key), hataların
// yöneticinin anlayacağı dilde ve anahtar sızdırmadan dönmesi.

const ILETI: Eposta = { alicilar: ['a@x.test', 'b@x.test'], konu: 'Konu', metin: 'Metin', ekler: [{ ad: 'a.xlsx', icerik: Buffer.from('içerik') }] }
const istekler: { url: string; istek: RequestInit & { headers: Record<string, string>; body: string } }[] = []
let yanit: () => Promise<Response>

beforeEach(() => {
  istekler.length = 0
  yanit = async () => Response.json({ id: 'k1' })
  vi.stubEnv('RESEND_API_KEY', 'gizli-anahtar')
  vi.stubEnv('YEDEK_GONDEREN', 'Yedek <y@x.test>')
  vi.stubEnv('RESEND_BASE_URL', '')
  vi.stubEnv('VERCEL', '')
  vi.stubEnv('VERCEL_ENV', '')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', (url: string, istek: never) => {
    istekler.push({ url, istek })
    return yanit()
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('epostaGonder', () => {
  it('istek: adres, gönderen, alıcılar, ekler ve hizmetin istediği başlıklar', async () => {
    expect(await epostaGonder(ILETI, 'yedek/1')).toEqual({ ok: true, kimlik: 'k1' })
    const [{ url, istek }] = istekler
    expect([url, istek.method, istek.cache]).toEqual(['https://api.resend.com/emails', 'POST', 'no-store'])
    expect(istek.headers).toMatchObject({ Authorization: 'Bearer gizli-anahtar', 'User-Agent': 'avrupa-tahsilat' })
    expect(JSON.parse(istek.body)).toEqual({
      from: 'Yedek <y@x.test>',
      to: ['a@x.test', 'b@x.test'],
      subject: 'Konu',
      text: 'Metin',
      attachments: [{ filename: 'a.xlsx', content: Buffer.from('içerik').toString('base64') }],
    })
  })

  it('ek yoksa alan hiç gönderilmez', async () => {
    await epostaGonder({ ...ILETI, ekler: [] }, 'x')
    expect(JSON.parse(istekler[0].istek.body)).not.toHaveProperty('attachments')
  })

  it('tekrar anahtarı: aynı iş + aynı ileti aynı anahtarı taşır; alıcı, içerik ya da iş değişince değişir', async () => {
    for (const [ileti, is] of [
      [ILETI, 'yedek/1'],
      [{ ...ILETI, ekler: [{ ad: 'a.xlsx', icerik: Buffer.from('içerik') }] }, 'yedek/1'],
      [{ ...ILETI, alicilar: ['a@x.test'] }, 'yedek/1'],
      [{ ...ILETI, ekler: [{ ad: 'a.xlsx', icerik: Buffer.from('başka') }] }, 'yedek/1'],
      [ILETI, 'yedek/2'],
    ] as const)
      await epostaGonder(ileti as Eposta, is)
    const a = istekler.map((i) => i.istek.headers['Idempotency-Key'])
    expect(a[0]).toMatch(/^yedek\/1\/[0-9a-f]{32}$/)
    expect(a[1]).toBe(a[0])
    expect(new Set(a).size).toBe(4)
  })

  it.each<[number, string, RegExp]>([
    [401, 'missing_api_key', /anahtarı geçersiz \(RESEND_API_KEY\)/],
    [401, '', /anahtarı geçersiz/],
    [403, 'restricted_api_key', /anahtarı geçersiz/],
    [403, 'validation_error', /alan adı hizmette doğrulanmamış olabilir \(YEDEK_GONDEREN\)/],
    [422, 'invalid_attachment', /iletiyi kabul etmedi/],
    [400, 'validation_error', /iletiyi kabul etmedi/],
    [429, 'rate_limit_exceeded', /çok sık istek/],
    [429, 'monthly_quota_exceeded', /kotası doldu/],
    [500, 'application_error', /yanıt vermedi \(500\)/],
  ])('%i %s → anlaşılır neden; anahtar ve hizmetin iletisi yanıta girmez', async (status, name, beklenen) => {
    yanit = async () => Response.json({ name, message: 'iç ayrıntı' }, { status })
    const r = await epostaGonder(ILETI, 'x')
    expect(r.ok === false && r.hata).toMatch(beklenen)
    expect(JSON.stringify(r)).not.toMatch(/iç ayrıntı|gizli/)
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('gizli')
  })

  it('ağ kesilirse, süre dolarsa ya da yanıt okunamazsa hata döner, fırlatmaz', async () => {
    yanit = async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    }
    expect(await epostaGonder(ILETI, 'x')).toEqual({ ok: false, hata: 'E-posta hizmetine ulaşılamadı.' })
    yanit = async () => new Response('<html>', { status: 200 })
    expect(await epostaGonder(ILETI, 'x')).toMatchObject({ ok: false })
    expect(istekler[0].istek.signal).toBeInstanceOf(AbortSignal)
  })

  it('anahtar ya da gönderen eksikse kurulmamıştır ve istek çıkmaz', async () => {
    expect(epostaKurulu()).toBe(true)
    for (const eksik of ['RESEND_API_KEY', 'YEDEK_GONDEREN']) {
      const once = process.env[eksik]
      vi.stubEnv(eksik, '')
      expect(epostaKurulu(), eksik).toBe(false)
      expect(await epostaGonder(ILETI, 'x')).toMatchObject({ ok: false })
      vi.stubEnv(eksik, once)
    }
    expect(istekler).toEqual([])
  })

  it.each([
    ['satır sonu', 'gizli\nanahtar'],
    ['boşluk', 'gizli anahtar'],
    ['Türkçe harf', 'gizli-anahtarı'],
  ])('bozuk yapıştırılmış anahtar (%s): istek çıkmaz, anahtar yanıta ve günlüğe yazılmaz', async (_ad, anahtar) => {
    vi.stubEnv('RESEND_API_KEY', anahtar)
    const r = await epostaGonder(ILETI, 'x')
    expect(r.ok === false && r.hata).toMatch(/anahtarı bozuk.*\(RESEND_API_KEY\)/)
    expect(istekler).toEqual([])
    expect(JSON.stringify([r, vi.mocked(console.error).mock.calls])).not.toContain('gizli')
  })

  it('ağ hatasının iletisi günlüğe yazılmaz: istek başlıklarını taşıyabilir', async () => {
    yanit = async () => {
      throw Object.assign(new TypeError('Bearer gizli-anahtar is not legal'), { cause: { code: 'ECONNRESET', message: 'gizli' } })
    }
    expect(await epostaGonder(ILETI, 'x')).toMatchObject({ ok: false })
    expect(vi.mocked(console.error).mock.calls).toEqual([['[eposta] gönderilemedi:', 'ECONNRESET']])
  })

  it('deneme adresi yalnız yerelde geçerlidir: yayında müşteri verisi başka yere yönlendirilemez', async () => {
    vi.stubEnv('RESEND_BASE_URL', 'http://127.0.0.1:1')
    await epostaGonder(ILETI, 'x')
    for (const ortam of ['production', 'preview']) {
      vi.stubEnv('VERCEL', '1')
      vi.stubEnv('VERCEL_ENV', ortam)
      await epostaGonder(ILETI, 'x')
    }
    expect(istekler.map((i) => i.url)).toEqual(['http://127.0.0.1:1/emails', 'https://api.resend.com/emails', 'https://api.resend.com/emails'])
  })
})
