import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SES_ARALIGI_MS } from '../pencere'

// Uyarı sesi: taklit tarayıcı (ses dosyası, sekmeler arası kilit, ilk tıklama)

type Kilit = (kilit: object | null) => Promise<unknown>

describe('uyarı sesi', () => {
  /** Tarayıcı çalmaya izin veriyor mu? */
  let izin = true
  let calinan = 0
  let tutuluyor = false
  /** Açılan ses dosyaları; sonuncusu şimdiki sekmenindir */
  const sesler: Ses[] = []
  const sonSes = () => sesler[sesler.length - 1]
  const kilitler = {
    request: async (_ad: string, s: { ifAvailable?: boolean }, is: Kilit) => {
      // ifAvailable olmadan istek, öteki sekme kilidi bırakana kadar bekler (sonra o da çalardı)
      if (tutuluyor && !s.ifAvailable) throw new Error('kilit beklenmemeliydi')
      if (tutuluyor) return is(null)
      tutuluyor = true
      try {
        return await is({})
      } finally {
        tutuluyor = false
      }
    },
  }
  class Ses {
    currentTime = 9
    preload = ''
    constructor(readonly adres: string) {
      sesler.push(this)
    }
    play = async () => {
      if (!izin) throw new Error('NotAllowedError')
      calinan++
    }
    pause = vi.fn()
  }
  /** Her çağrı ayrı bir sekmedir (dosyanın kendi durumu sıfırdan başlar) */
  const sekme = async () => {
    vi.resetModules()
    return import('../ses')
  }

  beforeEach(() => {
    vi.useFakeTimers()
    izin = true
    calinan = 0
    tutuluyor = false
    vi.stubGlobal('Audio', Ses)
    vi.stubGlobal('navigator', { locks: kilitler })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('iki sekmeden yalnız biri çalar, ötekine "duyuluyor" denir; sıradaki yinelemede yeniden çalar', async () => {
    const [a, b] = [await sekme(), await sekme()]
    expect(await a.sesiCal()).toBe(true)
    expect(await b.sesiCal()).toBe(true)
    expect(calinan).toBe(1)
    await vi.advanceTimersByTimeAsync(SES_ARALIGI_MS)
    expect(await b.sesiCal()).toBe(true)
    expect(calinan).toBe(2)
  })

  it('pencere kapanınca kilit de bırakılır: hemen yeniden açılan pencere sessiz kalmaz', async () => {
    const a = await sekme()
    await a.sesiCal()
    expect([sonSes().adres, sonSes().currentTime]).toEqual(['/tahsilat/uyari.wav', 0])
    a.sesiDurdur()
    expect(sonSes().pause).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(0)
    expect(await a.sesiCal()).toBe(true)
    expect(calinan).toBe(2)
  })

  it('tarayıcı izin vermezse "duyulmuyor" der ve kilidi tutmaz', async () => {
    izin = false
    const a = await sekme()
    expect(await a.sesiCal()).toBe(false)
    expect(tutuluyor).toBe(false)
  })

  it('kilit desteği olmayan tarayıcıda da çalar', async () => {
    vi.stubGlobal('navigator', {})
    const a = await sekme()
    expect(await a.sesiCal()).toBe(true)
    izin = false
    expect(await a.sesiCal()).toBe(false)
  })

  it('ilk tıklama ya da tuş sesi hazırlar: çalıp hemen durdurur, bir kez', async () => {
    // Node'un kendi EventTarget'ı yakalama aşamasındaki dinleyiciyi kaldırmıyor: küçük taklit
    const dinleyen = new Map<string, () => void>()
    const pencere = {
      addEventListener: (ad: string, is: () => void, yakala: boolean) => dinleyen.set(`${ad} ${yakala}`, is),
      removeEventListener: (ad: string, _is: unknown, yakala: boolean) => dinleyen.delete(`${ad} ${yakala}`),
    } as unknown as Window
    for (const olay of ['click true', 'keydown true']) {
      calinan = 0
      const a = await sekme()
      a.sesiHazirla(pencere)
      expect([...dinleyen.keys()].sort()).toEqual(['click true', 'keydown true'])
      dinleyen.get(olay)!()
      expect(dinleyen.size).toBe(0)
      await vi.advanceTimersByTimeAsync(0)
      expect([calinan, sonSes().currentTime]).toEqual([1, 0])
      expect(sonSes().pause).toHaveBeenCalledOnce()
    }
    const b = await sekme()
    b.sesiHazirla(pencere)()
    expect(dinleyen.size).toBe(0)
  })

  it('ilk tıklama uyarı çalarken gelirse çalan sesi durdurmaz; pencere kapanınca hazırlama yine durdurur', async () => {
    let tikla!: () => void
    const pencere = { addEventListener: (_ad: string, is: () => void) => (tikla = is), removeEventListener: () => {} } as unknown as Window
    const a = await sekme()
    a.sesiHazirla(pencere)
    // Önce hazırlama başlar, o bitmeden uyarı çalar
    tikla()
    expect(await a.sesiCal()).toBe(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(sonSes().pause).not.toHaveBeenCalled()
    a.sesiDurdur()
    expect(sonSes().pause).toHaveBeenCalledOnce()
    // Uyarı kapandıktan sonraki hazırlama eskisi gibi susar
    a.sesiHazirla(pencere)
    tikla()
    await vi.advanceTimersByTimeAsync(0)
    expect(sonSes().pause).toHaveBeenCalledTimes(2)
  })
})
