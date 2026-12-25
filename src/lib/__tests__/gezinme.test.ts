import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DURTME_GECIKMELERI_MS, GEZINME_BASLADI, durtmePlani, kaynakIlgili, type Zamanlayici } from '@/lib/gezinme/durtme'

const KOK = join(__dirname, '..', '..', '..')
const oku = (yol: string) => readFileSync(join(KOK, yol), 'utf8')

/** Elle ilerletilen saat: kurulan işleri vaktinde, kuruluş sırasıyla çalıştırır. */
function sahteSaat() {
  let simdi = 0
  let sira = 0
  const isler = new Map<number, { an: number; is: () => void }>()
  const zamanlayici: Zamanlayici = {
    kur: (is, ms) => {
      sira += 1
      isler.set(sira, { an: simdi + ms, is })
      return sira
    },
    iptal: (kimlik) => {
      isler.delete(kimlik as number)
    },
  }
  const ilerlet = (ms: number) => {
    const hedef = simdi + ms
    for (;;) {
      const vakti = [...isler.entries()].filter(([, i]) => i.an <= hedef).sort((a, b) => a[1].an - b[1].an || a[0] - b[0])[0]
      if (!vakti) break
      isler.delete(vakti[0])
      simdi = vakti[1].an
      vakti[1].is()
    }
    simdi = hedef
  }
  return { zamanlayici, ilerlet, bekleyen: () => isler.size }
}

describe('gezinme bekçisi: dürtme planı', () => {
  it('varsayılan dizi hemen başlar, aralığı açılır ve birkaç saniye sürer', () => {
    expect(DURTME_GECIKMELERI_MS[0]).toBe(0)
    expect([...DURTME_GECIKMELERI_MS]).toEqual([...DURTME_GECIKMELERI_MS].sort((a, b) => a - b))
    expect(new Set(DURTME_GECIKMELERI_MS).size).toBe(DURTME_GECIKMELERI_MS.length)
    // Tek dürtme yetmez: kaybın yaşandığı çizimin içine düşen dürtme etkisizdir.
    expect(DURTME_GECIKMELERI_MS.length).toBeGreaterThanOrEqual(4)
    expect(DURTME_GECIKMELERI_MS[DURTME_GECIKMELERI_MS.length - 1]).toBeGreaterThanOrEqual(2000)
  })

  it('tetiklenmeden hiçbir şey yapmaz', () => {
    const saat = sahteSaat()
    let sayi = 0
    durtmePlani(() => (sayi += 1), saat.zamanlayici)
    saat.ilerlet(60_000)
    expect(sayi).toBe(0)
    expect(saat.bekleyen()).toBe(0)
  })

  it('her işaretten sonra dizideki anlarda dürter', () => {
    const saat = sahteSaat()
    const anlar: number[] = []
    let gecen = 0
    const plan = durtmePlani(() => anlar.push(gecen), saat.zamanlayici, [0, 60, 200])
    plan.tetikle()
    expect(anlar).toEqual([]) // işaret anında değil, bir sonraki turda
    for (const adim of [0, 59, 1, 139, 1, 5000]) {
      gecen += adim
      saat.ilerlet(adim)
    }
    expect(anlar).toEqual([0, 60, 200])
    expect(saat.bekleyen()).toBe(0)
  })

  it('yeni işaret bekleyen dürtmeleri iptal eder ve diziyi baştan kurar (birikme yok)', () => {
    const saat = sahteSaat()
    let sayi = 0
    const plan = durtmePlani(() => (sayi += 1), saat.zamanlayici, [0, 60, 200])
    plan.tetikle()
    saat.ilerlet(100) // 0 ve 60 çalıştı; 200 bekliyor
    expect(sayi).toBe(2)
    plan.tetikle()
    expect(saat.bekleyen()).toBe(3)
    saat.ilerlet(150) // yeni dizinin 0 ve 60'ı; eski dizinin 200'ü (toplam 200. ms) iptal edilmişti
    expect(sayi).toBe(4)
    saat.ilerlet(1000)
    expect(sayi).toBe(5)
    expect(saat.bekleyen()).toBe(0)
  })

  it('aynı turda gelen çok sayıda işaret tek dizi bırakır', () => {
    const saat = sahteSaat()
    let sayi = 0
    const plan = durtmePlani(() => (sayi += 1), saat.zamanlayici, [0, 60, 200])
    for (let i = 0; i < 20; i++) plan.tetikle()
    expect(saat.bekleyen()).toBe(3)
    saat.ilerlet(10_000)
    expect(sayi).toBe(3)
  })

  it('durdur bekleyen her şeyi iptal eder; sonra yeniden tetiklenebilir', () => {
    const saat = sahteSaat()
    let sayi = 0
    const plan = durtmePlani(() => (sayi += 1), saat.zamanlayici, [0, 60, 200])
    plan.tetikle()
    saat.ilerlet(10)
    plan.durdur()
    saat.ilerlet(10_000)
    expect(sayi).toBe(1)
    plan.tetikle()
    saat.ilerlet(10_000)
    expect(sayi).toBe(4)
  })
})

describe('gezinme bekçisi: hangi ağ kaynağı işaret sayılır', () => {
  const kok = 'https://www.dayson.tech'

  it('uygulamanın kendi kökünden gelen veri istekleri ve betik dosyaları', () => {
    expect(kaynakIlgili({ initiatorType: 'fetch', name: `${kok}/tahsilat/firmalar?durum=gecikmis&_rsc=abc` }, kok)).toBe(true)
    expect(kaynakIlgili({ initiatorType: 'fetch', name: `${kok}/tahsilat/api/saglik?istek=1` }, kok)).toBe(true)
    expect(kaynakIlgili({ initiatorType: 'script', name: `${kok}/tahsilat/_next/static/chunks/1255.js` }, kok)).toBe(true)
  })

  it('resim, stil, yazı tipi ve başka kökler işaret değildir', () => {
    for (const tur of ['img', 'css', 'link', 'other', 'navigation', 'xmlhttprequest', '']) {
      expect(kaynakIlgili({ initiatorType: tur, name: `${kok}/tahsilat/logo.svg` }, kok), tur).toBe(false)
    }
    expect(kaynakIlgili({ initiatorType: 'fetch', name: 'https://baska.example/tahsilat/firmalar' }, kok)).toBe(false)
    // Kök, adın yalnız BAŞINDA ve tam olarak eşleşmeli
    expect(kaynakIlgili({ initiatorType: 'fetch', name: `${kok}.kotu.example/x` }, kok)).toBe(false)
    expect(kaynakIlgili({ initiatorType: 'fetch', name: `https://kotu.example/?u=${kok}/` }, kok)).toBe(false)
  })
})

describe('gezinme bekçisi: yerinde mi', () => {
  it('kök yerleşim bekçiyi her sayfaya koyar', () => {
    const yerlesim = oku('src/app/layout.tsx')
    expect(yerlesim).toMatch(/import GezinmeBekcisi from '@\/components\/GezinmeBekcisi'/)
    expect(yerlesim).toMatch(/<body[^>]*>\s*<GezinmeBekcisi \/>/)
  })

  it('bekçi tarayıcı bileşenidir, iki işareti de dinler ve geçiş önceliğinde dürter', () => {
    const bilesen = oku('src/components/GezinmeBekcisi.tsx')
    expect(bilesen.startsWith("'use client'")).toBe(true)
    expect(bilesen).toContain('addEventListener(GEZINME_BASLADI')
    expect(bilesen).toContain('removeEventListener(GEZINME_BASLADI')
    expect(bilesen).toMatch(/new PerformanceObserver\(/)
    expect(bilesen).toMatch(/observe\(\{ type: 'resource' \}\)/)
    expect(bilesen).toMatch(/startTransition\(\(\) => setSayac\(/)
    expect(bilesen).toContain('plan.durdur()')
  })

  it('gezinme başlangıcı kancası olayı yayınlar', () => {
    // Dosyanın adı ve yeri Next'in kuralıdır: src/instrumentation-client.ts
    expect(existsSync(join(KOK, 'src/instrumentation-client.ts'))).toBe(true)
    const kanca = oku('src/instrumentation-client.ts')
    expect(kanca).toMatch(/export function onRouterTransitionStart\(/)
    expect(kanca).toContain('window.dispatchEvent(new Event(GEZINME_BASLADI))')
    expect(GEZINME_BASLADI).toMatch(/^tahsilat:/)
  })

  it('kurulu Next sürümü bu kancayı hâlâ çağırıyor (yükseltmede adı değişirse burada görülür)', () => {
    const yonlendirici = oku('node_modules/next/dist/client/components/app-router-instance.js')
    expect(yonlendirici).toContain('instrumentationHooks.onRouterTransitionStart')
    expect(yonlendirici).toMatch(/onRouterTransitionStart\(href, navigateType\)/)
    expect(yonlendirici).toMatch(/onRouterTransitionStart\(href, 'traverse'\)/)
  })
})
