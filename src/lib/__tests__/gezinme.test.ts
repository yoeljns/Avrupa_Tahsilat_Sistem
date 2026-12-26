import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { createElement, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import {
  BOSTA_ZAMAN_ASIMI_MS,
  DURTME_GECIKMELERI_MS,
  GEZINME_BASLADI,
  bostaZamanlayici,
  durtmePlani,
  kaynakIlgili,
  type BostaOrtami,
  type Zamanlayici,
} from '@/lib/gezinme/durtme'

/** Next'in `useRouter()` kancasının döndürdüğü yönlendiricinin yerine geçer (useYenile testleri). */
const sahte = vi.hoisted(() => ({ yonlendirici: { refresh: () => {} } as { refresh: () => void } }))
vi.mock('next/navigation', () => ({ useRouter: () => sahte.yonlendirici }))

import { isaretVerVeYenile, useYenile } from '@/lib/gezinme/yenile'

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
    // Tek dürtme yetmez: kayıptan ÖNCE yapılan dürtme geçişle birlikte askıya alınır; sonra
    // yapılanın başlattığı yeniden deneme de veri hâlâ akarken yarışı yine kaybedebilir.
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

/**
 * Sahte tarayıcı: zamanlayıcılar elle ilerletilen saatle çalışır (`ilerlet` — bu sırada
 * tarayıcı MEŞGULDÜR: boşta istekleri yalnız zaman aşımları dolunca çalışır); "tarayıcı boş
 * kaldı" anı testten verilir (`bostaKal`). `bostaVar: false` → `requestIdleCallback` hiç yok
 * (Safari); `iptalVar: false` → boşta isteği yapılabilir ama geri alınamaz.
 */
function sahteTarayici({ bostaVar = true, iptalVar = true }: { bostaVar?: boolean; iptalVar?: boolean } = {}) {
  let simdi = 0
  let sira = 0
  const zamanli = new Map<number, { an: number; is: () => void }>()
  const bosta = new Map<number, { an: number; is: (sure: { didTimeout: boolean }) => void; zamanAsimi: number }>()
  const iptalEdilenBosta: number[] = []
  const ortam: BostaOrtami = {
    setTimeout: (is, ms) => {
      sira += 1
      zamanli.set(sira, { an: simdi + ms, is })
      return sira
    },
    clearTimeout: (kimlik: number) => {
      zamanli.delete(kimlik)
    },
  }
  if (bostaVar) {
    ortam.requestIdleCallback = (is, secenek) => {
      sira += 1
      bosta.set(sira, { an: simdi + secenek.timeout, is, zamanAsimi: secenek.timeout })
      return sira
    }
    if (iptalVar)
      ortam.cancelIdleCallback = (kimlik: number) => {
        if (bosta.delete(kimlik)) iptalEdilenBosta.push(kimlik)
      }
  }
  const ilerlet = (ms: number) => {
    const hedef = simdi + ms
    for (;;) {
      const vakti = [...zamanli.entries(), ...bosta.entries()].filter(([, i]) => i.an <= hedef).sort((a, b) => a[1].an - b[1].an || a[0] - b[0])[0]
      if (!vakti) break
      const [kimlik, istek] = vakti
      simdi = istek.an
      zamanli.delete(kimlik)
      bosta.delete(kimlik)
      istek.is({ didTimeout: true }) // zamanlayıcı bu değeri almaz; boşta isteği alır
    }
    simdi = hedef
  }
  /** Tarayıcı boş kaldı: bekleyen bütün boşta istekleri, istek sırasıyla çalışır. */
  const bostaKal = () => {
    for (const [kimlik, istek] of [...bosta.entries()].sort((a, b) => a[0] - b[0])) {
      if (!bosta.delete(kimlik)) continue
      istek.is({ didTimeout: false })
    }
  }
  return {
    ortam,
    simdi: () => simdi,
    ilerlet,
    bostaKal,
    zamanliBekleyen: () => zamanli.size,
    bostaBekleyen: () => bosta.size,
    bostaZamanAsimlari: () => [...bosta.values()].map((b) => b.zamanAsimi),
    iptalEdilenBosta,
  }
}

describe('gezinme bekçisi: boşta dürtme (tarayıcı zamanlayıcısı)', () => {
  it('zaman aşımı, bir sayfanın çiziminden uzundur ama dürtmeyi sonsuza dek erteletmez', () => {
    // Kısa olursa çok yavaş cihazda süre çizimin ortasında dolar ve çizim baştan başlar.
    expect(BOSTA_ZAMAN_ASIMI_MS).toBeGreaterThanOrEqual(8000)
    expect(BOSTA_ZAMAN_ASIMI_MS).toBeLessThanOrEqual(15_000)
  })

  it('gecikmesi 0 olan dürtme hemen yapılır: tarayıcının boş kalması beklenmez', () => {
    const t = sahteTarayici()
    let sayi = 0
    bostaZamanlayici(t.ortam).kur(() => (sayi += 1), 0)
    expect(sayi).toBe(0) // çağrı anında değil, bir sonraki turda
    t.ilerlet(0)
    expect(sayi).toBe(1)
    expect(t.bostaBekleyen()).toBe(0)
    expect(t.zamanliBekleyen()).toBe(0)
  })

  it('gecikmeli dürtme: gecikme dolunca "boş kalınca" istenir, tarayıcı boş kalınca yapılır', () => {
    const t = sahteTarayici()
    let sayi = 0
    bostaZamanlayici(t.ortam).kur(() => (sayi += 1), 200)
    t.ilerlet(199)
    expect(t.bostaBekleyen()).toBe(0) // gecikme dolmadan boşta isteği yapılmaz
    t.ilerlet(1)
    expect(sayi).toBe(0) // tarayıcı meşgul: dürtme bekler (süren çizimi kesmez)
    expect(t.bostaBekleyen()).toBe(1)
    expect(t.bostaZamanAsimlari()).toEqual([BOSTA_ZAMAN_ASIMI_MS])
    t.ilerlet(1500)
    expect(sayi).toBe(0)
    t.bostaKal()
    expect(sayi).toBe(1)
    expect(t.bostaBekleyen()).toBe(0)
    t.bostaKal() // ikinci kez çalışmaz
    expect(sayi).toBe(1)
  })

  it('zaman aşımı değeri değiştirilebilir ve tarayıcıya aynen iletilir', () => {
    const t = sahteTarayici()
    bostaZamanlayici(t.ortam, 750).kur(() => {}, 60)
    t.ilerlet(60)
    expect(t.bostaZamanAsimlari()).toEqual([750])
  })

  it('iptal: gecikme dolmadan → zamanlayıcı silinir; boşta beklerken → boşta isteği silinir', () => {
    const t = sahteTarayici()
    let sayi = 0
    const z = bostaZamanlayici(t.ortam)
    const erken = z.kur(() => (sayi += 1), 200)
    z.iptal(erken)
    expect(t.zamanliBekleyen()).toBe(0)
    t.ilerlet(10_000)
    t.bostaKal()
    expect(sayi).toBe(0)

    const gec = z.kur(() => (sayi += 1), 200)
    t.ilerlet(200)
    expect(t.bostaBekleyen()).toBe(1)
    z.iptal(gec)
    expect(t.bostaBekleyen()).toBe(0)
    expect(t.iptalEdilenBosta).toHaveLength(1)
    t.bostaKal()
    t.ilerlet(10_000)
    expect(sayi).toBe(0)

    // yapılmış ya da zaten iptal edilmiş dürtmeyi iptal etmek zararsızdır
    z.iptal(gec)
    z.iptal(erken)
    const yapilan = z.kur(() => (sayi += 1), 0)
    t.ilerlet(0)
    z.iptal(yapilan)
    expect(sayi).toBe(1)
  })

  it('boşta bekleyenler tek istekte birleşir ve TEK dürtme yapılır; ilk bekleyenin süresi geçerlidir', () => {
    const t = sahteTarayici()
    const anlar: number[] = []
    const durt = () => anlar.push(t.simdi())
    const z = bostaZamanlayici(t.ortam, 1000)
    z.kur(durt, 60)
    z.kur(durt, 200)
    z.kur(durt, 500)
    t.ilerlet(600)
    expect(t.bostaBekleyen()).toBe(1)
    t.bostaKal()
    expect(anlar).toEqual([600])
    expect(t.bostaBekleyen()).toBe(0)
    // boşalınca istek de kapanır: sonraki dürtme yeni bir istek açar
    z.kur(durt, 100)
    t.ilerlet(100)
    expect(t.bostaBekleyen()).toBe(1)
    t.ilerlet(999)
    expect(anlar).toEqual([600])
    t.ilerlet(1) // tarayıcı hiç boş kalmadı: süre dolunca YİNE DE dürtülür
    expect(anlar).toEqual([600, 1700])
    expect(t.bostaBekleyen()).toBe(0)
  })

  it('farklı işler birleşmez: her biri bir kez yapılır', () => {
    const t = sahteTarayici()
    const yapilan: string[] = []
    const z = bostaZamanlayici(t.ortam)
    z.kur(() => yapilan.push('a'), 60)
    z.kur(() => yapilan.push('b'), 60)
    t.ilerlet(60)
    t.bostaKal()
    expect(yapilan).toEqual(['a', 'b'])
  })

  it('iptal, ortak istekte yalnız kendi dürtmesini düşürür; istek son bekleyenle birlikte geri alınır', () => {
    const t = sahteTarayici()
    const yapilan: string[] = []
    const z = bostaZamanlayici(t.ortam)
    const a = z.kur(() => yapilan.push('a'), 60)
    const b = z.kur(() => yapilan.push('b'), 60)
    t.ilerlet(60)
    z.iptal(a)
    expect(t.bostaBekleyen()).toBe(1)
    expect(t.iptalEdilenBosta).toHaveLength(0)
    t.bostaKal()
    expect(yapilan).toEqual(['b'])

    const c = z.kur(() => yapilan.push('c'), 60)
    const d = z.kur(() => yapilan.push('d'), 60)
    t.ilerlet(60)
    z.iptal(c)
    z.iptal(d)
    expect(t.bostaBekleyen()).toBe(0)
    expect(t.iptalEdilenBosta).toHaveLength(1)
    z.iptal(b) // yapılmış dürtmenin iptali yeni istekleri etkilemez
    z.kur(() => yapilan.push('e'), 60)
    t.ilerlet(60)
    z.iptal(a)
    z.iptal(d)
    expect(t.bostaBekleyen()).toBe(1)
    t.bostaKal()
    expect(yapilan).toEqual(['b', 'e'])
  })

  it('requestIdleCallback yoksa (Safari) bütün dürtmeler düz zamanlayıcıyla, vaktinde yapılır', () => {
    const t = sahteTarayici({ bostaVar: false })
    const anlar: number[] = []
    let gecen = 0
    const plan = durtmePlani(() => anlar.push(gecen), bostaZamanlayici(t.ortam), [0, 60, 200])
    plan.tetikle()
    for (const adim of [0, 60, 140, 5000]) {
      gecen += adim
      t.ilerlet(adim)
    }
    expect(anlar).toEqual([0, 60, 200])
    plan.tetikle()
    plan.durdur()
    t.ilerlet(10_000)
    expect(anlar).toHaveLength(3)
  })

  it('cancelIdleCallback yoksa: iptal hata vermez, sahipsiz kalan istek dürtmez, sonradan kurulan dürtme kaybolmaz', () => {
    const t = sahteTarayici({ iptalVar: false })
    let sayi = 0
    const z = bostaZamanlayici(t.ortam)
    const a = z.kur(() => (sayi += 1), 60)
    t.ilerlet(60)
    z.iptal(a)
    expect(t.bostaBekleyen()).toBe(1) // istek geri alınamadı
    t.bostaKal()
    expect(sayi).toBe(0)

    const b = z.kur(() => (sayi += 1), 60)
    t.ilerlet(60)
    z.iptal(b)
    z.kur(() => (sayi += 1), 60) // yeni dürtme, sahipsiz istek hâlâ beklerken
    t.ilerlet(60)
    t.bostaKal()
    expect(sayi).toBe(1)
  })

  it('dürtme planıyla: tarayıcı meşgulken yalnız ilk dürtme yapılır; boş kalınca bekleyenler için tek dürtme', () => {
    const t = sahteTarayici()
    let sayi = 0
    const plan = durtmePlani(() => (sayi += 1), bostaZamanlayici(t.ortam), [0, 60, 200, 500])
    plan.tetikle()
    t.ilerlet(1000) // bütün gecikmeler doldu; tarayıcı hiç boş kalmadı
    expect(sayi).toBe(1)
    expect(t.bostaBekleyen()).toBe(1)
    t.bostaKal()
    expect(sayi).toBe(2)
    t.ilerlet(60_000)
    expect(sayi).toBe(2)
  })

  it('dürtme planıyla: çizimi saniyeler süren çok yavaş cihazda çizim, bekleyen dürtmelerle kesilmez', () => {
    // Gerçek dizi ve gerçek zaman aşımı; tarayıcı 8 sn boyunca hiç boş kalmıyor.
    const t = sahteTarayici()
    const anlar: number[] = []
    const plan = durtmePlani(() => anlar.push(t.simdi()), bostaZamanlayici(t.ortam))
    plan.tetikle()
    t.ilerlet(8000)
    expect(anlar).toEqual([0])
    t.bostaKal() // çizim bitti
    expect(anlar).toEqual([0, 8000])
    // hiç boş kalmayan tarayıcıda da dürtme bir kez yapılır (sonsuza dek ertelenmez)
    plan.tetikle()
    t.ilerlet(60_000)
    expect(anlar).toEqual([0, 8000, 8000, 8000 + DURTME_GECIKMELERI_MS[1] + BOSTA_ZAMAN_ASIMI_MS])
  })

  it('dürtme planıyla: askıdaki geçişte (tarayıcı boş) her dürtme kendi vaktinde yapılır', () => {
    const t = sahteTarayici()
    const anlar: number[] = []
    let gecen = 0
    const plan = durtmePlani(() => anlar.push(gecen), bostaZamanlayici(t.ortam), [0, 60, 200])
    plan.tetikle()
    for (const adim of [0, 60, 140, 5000]) {
      gecen += adim
      t.ilerlet(adim)
      t.bostaKal() // tarayıcı boş: istek hemen karşılanır
    }
    expect(anlar).toEqual([0, 60, 200])
  })

  it('dürtme planıyla: yeni işaret boşta bekleyenleri de iptal eder (birikme yok)', () => {
    const t = sahteTarayici()
    let sayi = 0
    const plan = durtmePlani(() => (sayi += 1), bostaZamanlayici(t.ortam), [0, 60, 200])
    plan.tetikle()
    t.ilerlet(300) // ilk dürtme yapıldı; ikisi tek istekte, boşta bekliyor
    expect(sayi).toBe(1)
    expect(t.bostaBekleyen()).toBe(1)
    for (let i = 0; i < 20; i++) plan.tetikle()
    expect(t.bostaBekleyen()).toBe(0)
    expect(t.zamanliBekleyen()).toBe(3)
    t.ilerlet(300)
    t.bostaKal()
    expect(sayi).toBe(3)
    plan.durdur()
    expect(t.bostaBekleyen()).toBe(0)
    expect(t.zamanliBekleyen()).toBe(0)
  })

  it('işlevler ortam ÜZERİNDEN çağrılır (window\'dan koparılmış requestIdleCallback hata verir)', () => {
    const cagrilar: string[] = []
    let vaktiGelen: () => void = () => {}
    const ortam = {
      setTimeout(this: unknown, is: () => void) {
        cagrilar.push(this === ortam ? 'setTimeout' : 'KOPUK setTimeout')
        vaktiGelen = is // gerçek tarayıcı gibi: iş, çağrı döndükten SONRA çalışır
        return 1
      },
      clearTimeout(this: unknown) {
        cagrilar.push(this === ortam ? 'clearTimeout' : 'KOPUK clearTimeout')
      },
      requestIdleCallback(this: unknown) {
        cagrilar.push(this === ortam ? 'requestIdleCallback' : 'KOPUK requestIdleCallback')
        return 2
      },
      cancelIdleCallback(this: unknown) {
        cagrilar.push(this === ortam ? 'cancelIdleCallback' : 'KOPUK cancelIdleCallback')
      },
    }
    const z = bostaZamanlayici(ortam)
    const kimlik = z.kur(() => {}, 200)
    vaktiGelen() // gecikme doldu → boşta isteği
    z.iptal(kimlik)
    expect(cagrilar).toEqual(['setTimeout', 'requestIdleCallback', 'cancelIdleCallback'])
    // gecikme dolmadan iptal: yalnız zamanlayıcı silinir
    cagrilar.length = 0
    z.iptal(z.kur(() => {}, 200))
    expect(cagrilar).toEqual(['setTimeout', 'clearTimeout'])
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
    // sonraki dürtmeler tarayıcı boşken: zamanlayıcı pencereye bağlı "boşta" zamanlayıcısıdır
    expect(bilesen).toMatch(/durtmePlani\([\s\S]*?,\s*bostaZamanlayici\(window\),?\s*\)/)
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

// ---------------------------------------------------------------- kayıt sonrası yenileme

describe('kayıt sonrası yenileme: önce bekçiye işaret, sonra yenileme', () => {
  it('işaret, bekçinin dinlediği adla ve yenilemeden ÖNCE gönderilir', () => {
    const sira: string[] = []
    const hedef = new EventTarget()
    hedef.addEventListener(GEZINME_BASLADI, () => sira.push('işaret'))
    isaretVerVeYenile(hedef, { refresh: () => sira.push('yenileme') })
    expect(sira).toEqual(['işaret', 'yenileme'])
  })

  it('yenileme çağrıldığında bekçinin dürtme dizisi çoktan kuruludur', () => {
    const saat = sahteSaat()
    let durtme = 0
    const plan = durtmePlani(() => (durtme += 1), saat.zamanlayici)
    const hedef = new EventTarget()
    hedef.addEventListener(GEZINME_BASLADI, () => plan.tetikle()) // GezinmeBekcisi'nin yaptığı
    let yenilemeAnindaBekleyen = -1
    isaretVerVeYenile(hedef, { refresh: () => (yenilemeAnindaBekleyen = saat.bekleyen()) })
    expect(yenilemeAnindaBekleyen).toBe(DURTME_GECIKMELERI_MS.length)
    expect(durtme).toBe(0) // dürtmeler yenileme çağrısından SONRAKİ turlarda
    saat.ilerlet(10_000)
    expect(durtme).toBe(DURTME_GECIKMELERI_MS.length)
  })

  it('her çağrı tek işaret ve tek yenileme yapar; başka olay göndermez', () => {
    const olaylar: string[] = []
    let yenileme = 0
    const hedef = {
      dispatchEvent: (olay: Event) => {
        olaylar.push(olay.type)
        return true
      },
    }
    const yonlendirici = { refresh: () => void (yenileme += 1) }
    isaretVerVeYenile(hedef, yonlendirici)
    isaretVerVeYenile(hedef, yonlendirici)
    expect(olaylar).toEqual([GEZINME_BASLADI, GEZINME_BASLADI])
    expect(yenileme).toBe(2)
  })

  /**
   * `useYenile()` kancasının kendisini çalıştırır: React'in sunucu çizicisiyle (DOM gerekmez);
   * `useRouter()` verilen yönlendiriciyi döndürür. Bileşen İKİ kez çizilir (çizim sırasında
   * yapılan durum güncellemesi React'e bileşeni kancalarını koruyarak yeniden çizdirir);
   * kancanın her çizimde döndürdüğü işlev sırayla toplanır.
   */
  function kancayiCalistir(yonlendirici: { refresh: () => void }): Array<() => void> {
    sahte.yonlendirici = yonlendirici
    const donen: Array<() => void> = []
    const Deneme = () => {
      const [tur, setTur] = useState(0)
      donen.push(useYenile())
      if (tur === 0) setTur(1)
      return null
    }
    renderToStaticMarkup(createElement(Deneme))
    return donen
  }

  it('useYenile: yönlendiriciyi useRouter ile alır; çağrılınca pencereye işaret verir, sonra yeniler', () => {
    const sira: string[] = []
    const pencere = new EventTarget()
    pencere.addEventListener(GEZINME_BASLADI, () => sira.push('işaret'))
    const [yenile] = kancayiCalistir({ refresh: () => sira.push('yenileme') })
    expect(sira).toEqual([]) // çizim sırasında ne işaret ne yenileme

    vi.stubGlobal('window', pencere) // çağrı anında `window` yerine bu olay hedefi durur
    try {
      yenile()
    } finally {
      vi.unstubAllGlobals()
    }
    expect(sira).toEqual(['işaret', 'yenileme'])
  })

  it('useYenile: çizimden çizime aynı işlevi döndürür', () => {
    // Bir etkinin (useEffect) bağımlılığı olursa her çizimde yeniden çalıştırmasın diye.
    const donen = kancayiCalistir({ refresh: () => {} })
    expect(donen).toHaveLength(2)
    expect(donen[1]).toBe(donen[0])
  })
})

/** Sayfayı doğrudan yenileyebilen TEK dosya; başka her yer `useYenile()` kullanır. */
const YENILEME_DOSYASI = 'src/lib/gezinme/yenile.ts'

/**
 * Bir kaynaktaki doğrudan yenilemeler: `refresh` adlı üyenin her kullanımı. Çağrı
 * (`router.refresh()`, `useRouter().refresh()`, `router?.refresh()`, `router['refresh']()`),
 * çağırmadan aktarma (`onClick={router.refresh}`) ve parçalayarak alma
 * (`const { refresh } = useRouter()`). Yorumlar ve dizgiler kod değildir, sayılmaz.
 *
 * Tarama tür bilgisi kullanmaz; alıcının yönlendirici olup olmadığına ve adına bakmaz
 * (değişkenin adı `router` olmasa da yakalar). Yönlendiriciyle ilgisi olmayan bir `refresh`
 * üyesi gerekirse burada açıkça, gerekçesiyle muaf tutulur.
 */
function dogrudanYenilemeler(dosya: string, kaynak: string): string[] {
  const sf = ts.createSourceFile(dosya, kaynak, ts.ScriptTarget.Latest, true, dosya.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const bulgular: string[] = []
  const bildir = (d: ts.Node) =>
    bulgular.push(`${dosya}:${sf.getLineAndCharacterOfPosition(d.getStart(sf)).line + 1} ${d.getText(sf).replace(/\s+/g, ' ').slice(0, 80)}`)
  const adi = (d: ts.Node) => (ts.isIdentifier(d) || ts.isStringLiteralLike(d) ? d.text : null)

  const gez = (d: ts.Node) => {
    if (ts.isPropertyAccessExpression(d) && d.name.text === 'refresh') bildir(d)
    else if (ts.isElementAccessExpression(d) && ts.isStringLiteralLike(d.argumentExpression) && d.argumentExpression.text === 'refresh') bildir(d)
    else if (ts.isBindingElement(d) && ts.isObjectBindingPattern(d.parent) && adi(d.propertyName ?? d.name) === 'refresh') bildir(d)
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

describe('kayıt sonrası yenileme: kaynaklar', () => {
  const ne = (kod: string) => dogrudanYenilemeler('ornek.tsx', kod)

  it('tarama, doğrudan yenilemenin her yazılışını yakalar', () => {
    expect(ne(`router.refresh()`)).toHaveLength(1)
    expect(ne(`yonlendirici.refresh()`)).toHaveLength(1)
    expect(ne(`useRouter().refresh()`)).toHaveLength(1)
    expect(ne(`router?.refresh()`)).toHaveLength(1)
    expect(ne(`router['refresh']()`)).toHaveLength(1)
    expect(ne(`const x = <button onClick={router.refresh} />`)).toHaveLength(1)
    expect(ne(`const x = <button onClick={() => router.refresh()} />`)).toHaveLength(1)
    expect(ne(`const { refresh } = useRouter()`)).toHaveLength(1)
    expect(ne(`const { push, refresh: tazele } = useRouter()`)).toHaveLength(1)
    expect(ne(`async function kaydet() { await gonder(); router.refresh() }\nfunction sil() { router.refresh() }`)).toHaveLength(2)
    // yardımcıyla yazılmışı ve yenileme OLMAYANLAR
    expect(ne(`const yenile = useYenile(); yenile()`)).toEqual([])
    expect(ne(`router.push('/x'); router.replace('/y'); router.prefetch('/z'); router.back()`)).toEqual([])
    expect(ne(`await refreshInstallmentSides(admin, inv, harita)`)).toEqual([])
    expect(ne(`const ayar = { auth: { autoRefreshToken: false } }`)).toEqual([])
    expect(ne(`const metin = 'router.refresh()' // router.refresh()`)).toEqual([])
    expect(ne(`interface Yenileyici { refresh: () => void }`)).toEqual([])
  })

  it('hiçbir kaynak sayfayı doğrudan yenilemiyor: tek yer yenile.ts', () => {
    const dosyalar = kaynakDosyalari(join(KOK, 'src'))
    const bulgular = dosyalar.flatMap((yol) => dogrudanYenilemeler(relative(KOK, yol).split(sep).join('/'), readFileSync(yol, 'utf8')))
    expect(bulgular.filter((b) => !b.startsWith(`${YENILEME_DOSYASI}:`))).toEqual([])
    // tarama boşa dönmüyor: kaynaklar gezildi ve yardımcının kendi (tek) çağrısı görüldü
    expect(dosyalar.length).toBeGreaterThan(150)
    expect(bulgular).toHaveLength(1)
    expect(bulgular[0]).toContain('yonlendirici.refresh')
  })
})
