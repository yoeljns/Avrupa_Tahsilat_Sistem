import { afterEach, describe, expect, it, vi } from 'vitest'
import { postJson } from '../istek'

const ULASILAMADI = { ok: false, error: 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.', status: 0 }

afterEach(() => void vi.unstubAllGlobals())

describe('postJson', () => {
  it('uygulamanın kendi yoluna JSON gönderir; sunucunun iletisini aynen döndürür', async () => {
    const istekler: [string, RequestInit][] = []
    let yanit = Response.json({ a: 1 })
    vi.stubGlobal('fetch', async (url: string, istek: RequestInit) => (istekler.push([url, istek]), yanit))
    expect(await postJson('/api/x', { b: 2 })).toEqual({ ok: true, data: { a: 1 } })
    expect(istekler[0]).toEqual(['/tahsilat/api/x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"b":2}' }])
    yanit = Response.json({ error: 'Neden' }, { status: 409 })
    expect(await postJson('/api/x', {})).toEqual({ ok: false, error: 'Neden', status: 409 })
    yanit = new Response('<html>', { status: 502 })
    expect(await postJson('/api/x', {})).toEqual({ ok: false, error: 'İşlem başarısız.', status: 502 })
  })

  it('süre sınırı: yanıt gelmezse bırakır, "ulaşılamadı" der', async () => {
    vi.stubGlobal('fetch', (_url: string, { signal }: RequestInit) => new Promise((_, red) => signal!.addEventListener('abort', () => red(signal!.reason))))
    expect(await postJson('/api/x', {}, { sureMs: 30 })).toEqual(ULASILAMADI)
  })

  it('ağ kesilirse fırlatmaz', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')))
    expect(await postJson('/api/x', {})).toEqual(ULASILAMADI)
  })
})
