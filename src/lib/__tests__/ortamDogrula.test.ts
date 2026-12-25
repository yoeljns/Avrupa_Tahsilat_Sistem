/**
 * ortamDogrula.ts — sunucunun ortam doğrulaması: ara katmanın gördüğü yayın türü (istek
 * başlığı) ve veritabanının kendi etiketi. Üretim yayınında ikisine de bakılmaz.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { YAYIN_BASLIGI } from '@/lib/ortam'

const sahte = vi.hoisted(() => ({
  /** null → istek kapsamı dışında (headers() fırlatır) */
  basliklar: {} as Record<string, string> | null,
  baslikOkuma: 0,
  /** veritabanındaki etiket değeri; Error ise okuma hatası */
  etiket: undefined as unknown,
  etiketOkuma: 0,
}))

vi.mock('next/headers', () => ({
  headers: async () => {
    sahte.baslikOkuma++
    if (sahte.basliklar === null) throw new Error('istek kapsamı dışında')
    return new Headers(sahte.basliklar)
  },
}))
vi.mock('@/lib/supabase/admin', () => ({
  createAdminSupabase: () => ({
    from: (tablo: string) => ({
      select: () => ({
        eq: (kolon: string, deger: string) => ({
          maybeSingle: async () => {
            sahte.etiketOkuma++
            expect([tablo, kolon, deger]).toEqual(['app_settings', 'key', 'ortam'])
            if (sahte.etiket instanceof Error) return { data: null, error: { message: sahte.etiket.message } }
            return { data: sahte.etiket === undefined ? null : { value: sahte.etiket }, error: null }
          },
        }),
      }),
    }),
  }),
}))

import { ortamDurumu, ortamOnbelleginiTemizle, ortamTutarli, veriEtiketiOku } from '@/lib/ortamDogrula'

function ortam(vercelOrtami: string, veri = '') {
  vi.stubEnv('VERCEL', vercelOrtami ? '1' : '')
  vi.stubEnv('VERCEL_ENV', vercelOrtami)
  vi.stubEnv('VERI_ORTAMI', veri)
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  ortamOnbelleginiTemizle()
  sahte.basliklar = {}
  sahte.baslikOkuma = 0
  sahte.etiket = undefined
  sahte.etiketOkuma = 0
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('üretim yayını ve sıradan yerel çalışma', () => {
  it('ne başlığa ne veritabanına bakılır; başlık ne derse desin açıktır', async () => {
    for (const [vercelOrtami, veri] of [
      ['production', ''],
      ['production', 'test'], // üretim "test" beyan edemez
      ['', ''],
    ] as const) {
      ortam(vercelOrtami, veri)
      for (const baslik of [undefined, 'onizleme', 'yerel', 'uydurma']) {
        sahte.basliklar = baslik ? { [YAYIN_BASLIGI]: baslik } : {}
        expect(await ortamTutarli(), `${vercelOrtami} ${baslik}`).toBe(true)
        expect(await ortamDurumu(), `${vercelOrtami} ${baslik}`).toMatchObject({ veri: 'canli', yazma: 'acik', tutarli: true, sorun: null })
      }
    }
    sahte.basliklar = null // istek kapsamı dışında bile
    expect(await ortamTutarli()).toBe(true)
    expect(sahte.baslikOkuma).toBe(0)
    expect(sahte.etiketOkuma).toBe(0)
  })
})

describe('önizleme: ara katmanın görüşü', () => {
  it('ara katman da "önizleme" diyorsa çalışır: canlı veri, yazma kilitli; veritabanına gidilmez', async () => {
    ortam('preview')
    sahte.basliklar = { [YAYIN_BASLIGI]: 'onizleme' }
    expect(await ortamDurumu()).toEqual({ yayin: 'onizleme', veri: 'canli', yazma: 'kilitli', tutarli: true, sorun: null })
    expect(await ortamTutarli()).toBe(true)
    expect(sahte.etiketOkuma).toBe(0)
  })

  it('başlık yoksa, başka bir tür ya da tanınmayan bir değer taşıyorsa yayın kapalıdır', async () => {
    ortam('preview')
    for (const baslik of [undefined, 'yerel', 'canli', 'ONIZLEME', 'onizleme,onizleme', 'preview', '']) {
      sahte.basliklar = baslik === undefined ? {} : { [YAYIN_BASLIGI]: baslik }
      expect(await ortamDurumu(), String(baslik)).toEqual({ yayin: 'onizleme', veri: 'canli', yazma: 'kilitli', tutarli: false, sorun: 'kilit' })
      expect(await ortamTutarli(), String(baslik)).toBe(false)
    }
  })

  it('başlık okunamıyorsa (istek kapsamı dışı) kapalıya düşer', async () => {
    ortam('preview')
    sahte.basliklar = null
    expect(await ortamTutarli()).toBe(false)
  })

  it('"test" beyanı kilit denetimini atlatmaz ve o durumda etiket de okunmaz', async () => {
    ortam('preview', 'test')
    sahte.etiket = 'test'
    sahte.basliklar = { [YAYIN_BASLIGI]: 'yerel' }
    expect(await ortamDurumu()).toMatchObject({ tutarli: false, sorun: 'kilit', yazma: 'kilitli' })
    expect(sahte.etiketOkuma).toBe(0)
  })
})

describe('test verisi beyanı: veritabanının kendi etiketi', () => {
  it('etiket "test" ise test verisidir; sonuç bir dakika bellekte tutulur', async () => {
    ortam('preview', 'test')
    sahte.basliklar = { [YAYIN_BASLIGI]: 'onizleme' }
    sahte.etiket = 'test'
    expect(await ortamDurumu()).toEqual({ yayin: 'onizleme', veri: 'test', yazma: 'acik', tutarli: true, sorun: null })
    expect(await ortamTutarli()).toBe(true)
    expect(await ortamTutarli()).toBe(true)
    expect(sahte.etiketOkuma).toBe(1)
    vi.advanceTimersByTime(59_000)
    await ortamTutarli()
    expect(sahte.etiketOkuma).toBe(1)
    vi.advanceTimersByTime(2_000)
    await ortamTutarli()
    expect(sahte.etiketOkuma).toBe(2)
  })

  it('yerelde de aynı kural: beyan "test" ise etiket aranır', async () => {
    ortam('', 'test')
    sahte.etiket = 'test'
    expect(await ortamDurumu()).toMatchObject({ yayin: 'yerel', veri: 'test', yazma: 'acik', tutarli: true })
    expect(sahte.baslikOkuma).toBe(0) // başlık yalnız önizlemede aranır
  })

  it('etiket yoksa ya da başka bir değerse yayın kapalıdır; kısa süre sonra yeniden sorulur', async () => {
    ortam('preview', 'test')
    sahte.basliklar = { [YAYIN_BASLIGI]: 'onizleme' }
    for (const deger of [undefined, 'canli', 'TEST', true, { ortam: 'test' }, ['test'], 1]) {
      ortamOnbelleginiTemizle()
      sahte.etiket = deger
      expect(await ortamDurumu(), JSON.stringify(deger)).toEqual({ yayin: 'onizleme', veri: 'canli', yazma: 'kilitli', tutarli: false, sorun: 'etiket' })
      expect(await ortamTutarli(), JSON.stringify(deger)).toBe(false)
    }
    // kurulum sihirbazı etiketi yazınca yayın birkaç saniye içinde kendiliğinden açılır
    ortamOnbelleginiTemizle()
    sahte.etiket = undefined
    sahte.etiketOkuma = 0
    expect(await ortamTutarli()).toBe(false)
    sahte.etiket = 'test'
    vi.advanceTimersByTime(4_000)
    expect(await ortamTutarli()).toBe(false) // henüz bellekteki sonuç
    expect(sahte.etiketOkuma).toBe(1)
    vi.advanceTimersByTime(2_000)
    expect(await ortamTutarli()).toBe(true)
    expect(sahte.etiketOkuma).toBe(2)
  })

  it('etiket okunamazsa kapalıya düşer ve kısa süre sonra yeniden dener', async () => {
    ortam('preview', 'test')
    sahte.basliklar = { [YAYIN_BASLIGI]: 'onizleme' }
    sahte.etiket = new Error('bağlantı yok')
    expect(await ortamDurumu()).toMatchObject({ tutarli: false, sorun: 'etiket' })
    await expect(veriEtiketiOku()).rejects.toThrow(/okunamadı/)
    sahte.etiket = 'test'
    vi.advanceTimersByTime(6_000)
    expect(await ortamTutarli()).toBe(true)
  })

  it('etiketin "test" olmaktan çıkması en geç bir dakikada fark edilir', async () => {
    ortam('preview', 'test')
    sahte.basliklar = { [YAYIN_BASLIGI]: 'onizleme' }
    sahte.etiket = 'test'
    expect(await ortamTutarli()).toBe(true)
    sahte.etiket = undefined
    vi.advanceTimersByTime(61_000)
    expect(await ortamTutarli()).toBe(false)
  })
})
