/**
 * Geç gelen sayfa yanıtı ve yönlendiricinin iş kuyruğu (src/lib/gezinme/gecYanit.ts, isSirasi.ts).
 *
 * Testler Next'in KENDİ indirgeyicisi ve iş kuyruğuyla çalışır: hem hataların kurulu sürümde var
 * olduğunu, hem düzeltmenin olağan gezinmeye karışmadığını gösterir. Veriler uydurmadır.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Next'in tarayıcı kodu, sunucudan gelen akışı okuyan kütüphaneyi ister; o yalnız webpack
// paketinde bulunur. İndirgeyici onu çağırmaz: yerine zararsız bir Node modülü verilir.
await vi.hoisted(async () => {
  const { default: Module } = (await import('node:module')) as unknown as {
    default: { _resolveFilename: (istek: string, ...gerisi: unknown[]) => string }
  }
  const asil = Module._resolveFilename
  Module._resolveFilename = function (this: unknown, istek: string, ...gerisi: unknown[]) {
    return istek === 'react-server-dom-webpack/client' ? 'util' : asil.call(this, istek, ...gerisi)
  }
})

const sahte = vi.hoisted(() => ({ surum: undefined as string | undefined }))
vi.mock('next/package.json', async (asil) => {
  const { default: paket } = (await asil()) as { default: { version: string } }
  return { default: { ...paket, get version() { return sahte.surum ?? paket.version } } }
})

import { createMutableActionQueue as nextinKuyrugu } from 'next/dist/client/components/app-router-instance'
import { serverPatchReducer as nextinIndirgeyicisi } from 'next/dist/client/components/router-reducer/reducers/server-patch-reducer'
import type { AppRouterState, ReducerActions, ServerPatchAction } from 'next/dist/client/components/router-reducer/router-reducer-types'
import type { CacheNode } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import type { CacheNodeSeedData, FlightRouterState, Segment } from 'next/dist/server/app-render/types'
import { GEC_YANIT_NEXT_SURUMU, YERINE_KONANLAR } from '@/lib/gezinme/catiSurumu'
import { ayniSayfa, serverPatchReducer } from '@/lib/gezinme/gecYanit'
import { TELAFI_ARALIGI_MS, createMutableActionQueue } from '@/lib/gezinme/isSirasi'

const KOK = join(__dirname, '..', '..', '..')

// ---------------------------------------------------------------- yönlendirici durumunun küçük bir kopyası

/** Sayfa bölümünün adı: adres parametreleri de adın parçasıdır (Next'in yazdığı gibi). */
const sayfaBolumu = (parametreler?: Record<string, string>) =>
  parametreler ? `__PAGE__?${JSON.stringify(parametreler)}` : '__PAGE__'

/** Kökten sayfaya inen bölümlerden yönlendirici ağacı kurar. */
function agac(...yol: Segment[]): FlightRouterState {
  const [ilk, ...kalan] = yol
  return kalan.length === 0 ? [ilk, {}] : [ilk, { children: agac(...kalan) }]
}
/** Uygulamanın bir sayfası. Beşinci alan Next'in "kök çerçeve burada" işaretidir. */
const uygulama = (...yol: Segment[]): FlightRouterState => {
  const [kok, altlar] = agac('', '(app)', ...yol)
  return [kok, altlar, undefined, undefined, true]
}

/** Bellekteki bölüm. `navigatedAt`: verisi ne zaman istenmişti (aşağıdaki `yanit` 2 anında istenmiştir). */
function dugum(rsc: string | null, altlar: Record<string, CacheNode> = {}, navigatedAt = 1): CacheNode {
  const ortak = { prefetchRsc: null, head: null, prefetchHead: null, loading: null, navigatedAt }
  const parallelRoutes = new Map(Object.keys(altlar).length ? [['children', new Map(Object.entries(altlar))]] : [])
  return (rsc === null
    ? { ...ortak, rsc: null, lazyData: Promise.resolve('istendi'), parallelRoutes }
    : { ...ortak, rsc, lazyData: null, parallelRoutes }) as unknown as CacheNode
}
const alt = (d: CacheNode, ...anahtarlar: string[]): CacheNode =>
  anahtarlar.reduce((o, a) => o.parallelRoutes.get('children')!.get(a)!, d)
/** Bellekteki bütün içerikler, yoluyla: bir yanıtın hiçbir yere yazılmadığını göstermek için. */
const icerikler = (d: CacheNode, yol = ''): Record<string, unknown> =>
  Object.assign({ [yol]: d.rsc }, ...[...d.parallelRoutes.values()].flatMap((m) => [...m].map(([ad, a]) => icerikler(a, `${yol}/${ad}`))))

function durum(tree: FlightRouterState, adres: string, sayfalar: Record<string, CacheNode>): AppRouterState {
  return {
    tree,
    cache: dugum('kök', { '(app)': dugum('çerçeve', sayfalar) }),
    prefetchCache: new Map(),
    pushRef: { pendingPush: false, mpaNavigation: false, preserveCustomHistoryState: false },
    focusAndScrollRef: { apply: false, onlyHashChange: false, hashFragment: null, segmentPaths: [] },
    canonicalUrl: adres,
    nextUrl: adres.split('?')[0],
  }
}

/** Sunucunun tek bölüm için yanıtı: yol (`(app)` altından), o bölümden aşağısının ağacı ve içeriği. */
function yanit(previousTree: FlightRouterState, yol: Segment[], icerik: string): ServerPatchAction {
  const sonBolum = yol[yol.length - 1]
  const tohum = (t: FlightRouterState, metin: string): CacheNodeSeedData => [
    t[0],
    metin,
    Object.fromEntries(Object.entries(t[1]).map(([ad, a]) => [ad, tohum(a, metin)])),
    null,
    false,
  ]
  let altAgac = previousTree
  for (let i = 0; i < yol.length + 1; i++) altAgac = altAgac[1].children
  const segmentPath = ['(app)', ...yol].flatMap((b) => ['children', b])
  return {
    type: 'server-patch',
    navigatedAt: 2,
    previousTree,
    serverResponse: {
      flightData: [
        {
          segmentPath,
          pathToSegment: segmentPath.slice(0, -1),
          segment: sonBolum,
          tree: altAgac,
          seedData: tohum(altAgac, icerik),
          head: null,
          isHeadPartial: false,
          isRootRender: false,
        },
      ],
      canonicalUrl: undefined,
      couldBeIntercepted: false,
      prerendered: false,
      postponed: false,
      staleTime: -1,
    },
  } as unknown as ServerPatchAction
}

const FIRMALAR = uygulama('firmalar', sayfaBolumu())
const BORCLAR = uygulama('borclar', sayfaBolumu())

/** Ekranda Borçlar var; Firmalar'a tıklanmış, yanıtı beklenirken Borçlar'a dönülmüş. */
const borclardayken = () =>
  durum(BORCLAR, '/tahsilat/borclar', {
    borclar: dugum('BORÇLAR', { __PAGE__: dugum('borç tablosu') }),
    firmalar: dugum(null),
  })

/** Karta tıkla → hemen Geri → süzgeç → Pano: kartın bellekteki yeri silinmiş, yanıtı sonra geliyor. */
const silinmisKart = () => ({
  s: durum(uygulama(sayfaBolumu()), '/tahsilat', { __PAGE__: dugum('PANO'), borclar: dugum('BORÇLAR') }),
  a: yanit(uygulama('firmalar', ['id', 'F1', 'd'], sayfaBolumu()), ['firmalar', ['id', 'F1', 'd'], sayfaBolumu()], 'KART'),
})

const isle = (s: AppRouterState, a: ServerPatchAction) => serverPatchReducer(s, a) as AppRouterState
const nexteIslet = (s: AppRouterState, a: ServerPatchAction) => nextinIndirgeyicisi(s, a) as AppRouterState

// ---------------------------------------------------------------- hata hâlâ var mı

/** Firmalar açılırken kayıt bitmiş, ekranlar yenilenmiş (5); kayıttan önce istenmiş yanıt (2) sonra geliyor. */
const yenilenmisFirmalar = () =>
  durum(FIRMALAR, '/tahsilat/firmalar', { firmalar: dugum('çerçeve', { __PAGE__: dugum('YENİ RAKAM', {}, 5) }, 5) })
const eskiRakam = () => yanit(FIRMALAR, ['firmalar', sayfaBolumu()], 'ESKİ RAKAM')

describe('Next\'in kendi indirgeyicisi (düzeltmenin nedeni)', () => {
  // İlk üçü DÜŞERSE Next hatayı düzeltmiş olabilir: README → "Geç yanıt" → "Next yükseltilince".
  it('terk edilen sayfanın yanıtını, açık olan sayfanın yerine koyuyor (adres değişmeden)', () => {
    const sonuc = nexteIslet(borclardayken(), yanit(FIRMALAR, ['firmalar'], 'FİRMALAR'))
    expect(sonuc.canonicalUrl).toBe('/tahsilat/borclar')
    expect(ayniSayfa(sonuc.tree, FIRMALAR)).toBe(true) // ekranda Firmalar
  })

  it('bağdaşmayan yanıtı atıyor ama sayfayı "verisi istendi" diye bırakıyor (dönülünce iskelette kalır)', () => {
    const kart = uygulama('firmalar', ['id', 'F1', 'd'], sayfaBolumu())
    const s = durum(BORCLAR, '/tahsilat/borclar', {
      borclar: dugum('BORÇLAR'),
      firmalar: dugum('firmalar', { 'id|F1|d': dugum(null) }),
    })
    const sonuc = nexteIslet(s, yanit(kart, ['firmalar', ['id', 'F1', 'd']], 'KART'))
    const firma = alt(sonuc.cache, '(app)', 'firmalar', 'id|F1|d')
    expect(firma.rsc).toBeNull()
    expect(firma.lazyData).not.toBeNull()
  })

  it('kayıttan önce istenmiş yanıtı, yenilenmiş sayfanın üstüne yazıyor', () => {
    const sonuc = nexteIslet(yenilenmisFirmalar(), eskiRakam())
    expect(alt(sonuc.cache, '(app)', 'firmalar', '__PAGE__').rsc).toBe('ESKİ RAKAM')
  })

  it('yeri bellekten silinmiş sayfanın yanıtını bir üst bölüme yazıyor (yanıt bu yüzden belleğe konmaz)', () => {
    const { s, a } = silinmisKart()
    const oradaymisGibi = nexteIslet({ ...s, tree: a.previousTree }, a)
    expect(alt(oradaymisGibi.cache, '(app)', '__PAGE__').rsc).toBe('KART') // Pano'nun yerinde firma kartı
  })
})

// ---------------------------------------------------------------- düzeltme

describe('geç yanıt: kullanıcı hâlâ o sayfada', () => {
  it('sonuç Next\'inkiyle birebir aynıdır', () => {
    const s = durum(FIRMALAR, '/tahsilat/firmalar', { borclar: dugum('BORÇLAR'), firmalar: dugum(null) })
    const a = yanit(FIRMALAR, ['firmalar'], 'FİRMALAR')
    const sonuc = isle(s, a)
    expect(sonuc).toEqual(nexteIslet(s, a))
    expect(alt(sonuc.cache, '(app)', 'firmalar').rsc).toBe('FİRMALAR')
  })

  it('istek başarısızsa Next\'in tam sayfa yüklemesi aynen yapılır', () => {
    const s = durum(FIRMALAR, '/tahsilat/firmalar', { firmalar: dugum(null) })
    const a = yanit(FIRMALAR, ['firmalar'], '')
    a.serverResponse.flightData = 'https://ornek.test/tahsilat/firmalar'
    const sonuc = isle(s, a)
    expect(sonuc.pushRef.mpaNavigation).toBe(true)
    expect(sonuc).toEqual(nexteIslet(s, a))
  })
})

describe('geç yanıt: açık sayfada daha yeni veri var', () => {
  it('kayıttan önce istenmiş yanıt, yenilenmiş rakamın üstüne yazılmaz', () => {
    const s = yenilenmisFirmalar()
    expect(isle(s, eskiRakam())).toBe(s)
  })

  it('önceki istek başarısız olmuşsa yenilenmiş sayfa baştan yüklenmez', () => {
    const a = eskiRakam()
    a.serverResponse.flightData = 'https://ornek.test/tahsilat/firmalar'
    expect(nexteIslet(yenilenmisFirmalar(), a).pushRef.mpaNavigation).toBe(true)
    const s = yenilenmisFirmalar()
    expect(isle(s, a)).toBe(s)
  })

  it('duran veri yanıttan önce ya da aynı anda istenmişse yanıt yazılır', () => {
    for (const istendi of [1, 2]) {
      const s = durum(FIRMALAR, '/tahsilat/firmalar', { firmalar: dugum('çerçeve', { __PAGE__: dugum('ESKİ', {}, istendi) }, 5) })
      const sonuc = isle(s, yanit(FIRMALAR, ['firmalar', sayfaBolumu()], 'YENİ'))
      expect(alt(sonuc.cache, '(app)', 'firmalar', '__PAGE__').rsc).toBe('YENİ')
    }
  })

  it('sayfanın bir bölümü eksikse yanıt, duran bölümler daha yeni olsa da işlenir', () => {
    // Verisi gelmemiş sayfa bölümü; bellekte hiç olmayan sayfa bölümü (yalnız başka süzgeçteki hali var)
    for (const icerigi of [dugum('çerçeve', { __PAGE__: dugum(null, {}, 5) }, 5), dugum('çerçeve', { '__PAGE__?{"q":"x"}': dugum('x', {}, 5) }, 5)]) {
      const s = durum(FIRMALAR, '/tahsilat/firmalar', { firmalar: icerigi })
      const a = yanit(FIRMALAR, ['firmalar', sayfaBolumu()], 'TABLO')
      const sonuc = isle(s, a)
      expect(sonuc).toEqual(nexteIslet(s, a))
      expect(alt(sonuc.cache, '(app)', 'firmalar', '__PAGE__').rsc).toBe('TABLO')
    }
  })
})

describe('geç yanıt: sayfa terk edilmiş', () => {
  it('ekran, adres, geçmiş ve kaydırma değişmez; açık sayfanın içeriği aynı nesnedir', () => {
    const s = borclardayken()
    const sonuc = isle(s, yanit(FIRMALAR, ['firmalar'], 'FİRMALAR'))
    for (const ad of ['tree', 'canonicalUrl', 'nextUrl', 'pushRef', 'focusAndScrollRef', 'prefetchCache'] as const)
      expect(sonuc[ad], ad).toBe(s[ad])
    // Aynı nesne: React açık sayfayı yeniden kurmaz (yazılan metin, açık pencere, kaydırma kalır)
    expect(alt(sonuc.cache, '(app)', 'borclar')).toBe(alt(s.cache, '(app)', 'borclar'))
  })

  it('yanıt belleğe yazılmaz; sayfaya dönülünce verisi yeniden istenir', () => {
    const s = borclardayken()
    const once = icerikler(s.cache)
    const sonuc = isle(s, yanit(FIRMALAR, ['firmalar'], 'FİRMALAR'))
    expect(icerikler(sonuc.cache)).toEqual(once)
    expect(alt(sonuc.cache, '(app)', 'firmalar').lazyData).toBeNull()
  })

  it('terk edilen firma kartı iskelette kalmaz: iç içe bölümde de işaret kalkar', () => {
    const kart = uygulama('firmalar', ['id', 'F1', 'd'], sayfaBolumu())
    const s = durum(BORCLAR, '/tahsilat/borclar', {
      borclar: dugum('BORÇLAR'),
      firmalar: dugum('firmalar', { 'id|F1|d': dugum('çerçeve', { __PAGE__: dugum(null) }), 'id|F2|d': dugum(null) }),
    })
    const sonuc = isle(s, yanit(kart, ['firmalar', ['id', 'F1', 'd'], sayfaBolumu()], 'KART'))
    expect(sonuc.tree).toBe(s.tree)
    const sayfa = alt(sonuc.cache, '(app)', 'firmalar', 'id|F1|d', '__PAGE__')
    expect([sayfa.rsc, sayfa.lazyData]).toEqual([null, null])
    // Başka bir kartın süren isteğine karışılmaz
    expect(alt(sonuc.cache, '(app)', 'firmalar', 'id|F2|d').lazyData).not.toBeNull()
  })

  it('yeri bellekten silinmişse (süzgeç, yenileme) başka sayfanın yerine yazılmaz: Pano, Pano kalır', () => {
    const { s, a } = silinmisKart()
    const once = icerikler(s.cache)
    expect(icerikler(isle(s, a).cache)).toEqual(once)
  })

  it('aynı sayfanın başka süzgeci de başka sayfadır: tablo ve seçili süzgeç birlikte kalır', () => {
    const konsinye = uygulama('borclar', sayfaBolumu({ taraf: 'VADELI' }))
    const pesin = uygulama('borclar', sayfaBolumu({ taraf: 'PESIN' }))
    const s = durum(pesin, '/tahsilat/borclar?taraf=PESIN', {
      borclar: dugum('BORÇLAR', { '__PAGE__?{"taraf":"PESIN"}': dugum('peşin'), '__PAGE__?{"taraf":"VADELI"}': dugum(null) }),
    })
    const once = icerikler(s.cache)
    const sonuc = isle(s, yanit(konsinye, ['borclar', sayfaBolumu({ taraf: 'VADELI' })], 'konsinye'))
    expect(sonuc.tree).toBe(pesin)
    expect(icerikler(sonuc.cache)).toEqual(once)
    expect(alt(sonuc.cache, '(app)', 'borclar', '__PAGE__?{"taraf":"VADELI"}').lazyData).toBeNull()
  })

  it('istek başarısızsa kullanıcı o adrese atılmaz; sayfa yeniden istenebilir kalır', () => {
    const a = yanit(FIRMALAR, ['firmalar'], '')
    a.serverResponse.flightData = 'https://ornek.test/tahsilat/firmalar'
    expect(nexteIslet(borclardayken(), a).pushRef.mpaNavigation).toBe(true) // Next kullanıcıyı atardı
    const s = borclardayken()
    const sonuc = isle(s, a)
    expect(sonuc.pushRef).toBe(s.pushRef)
    expect(sonuc.canonicalUrl).toBe('/tahsilat/borclar')
    expect(alt(sonuc.cache, '(app)', 'firmalar').lazyData).toBeNull()
  })

  it('yanıt başka bir sayfaya yönlendirilmişse istenen sayfanın işareti kalkar', () => {
    const eski = uygulama('konsinye', sayfaBolumu())
    const s = durum(FIRMALAR, '/tahsilat/firmalar', { firmalar: dugum('FİRMALAR'), konsinye: dugum(null) })
    // /konsinye istenmiş, sunucu /borclar'ın içeriğini göndermiş
    const a = { ...yanit(BORCLAR, ['borclar'], 'BORÇLAR'), previousTree: eski }
    a.serverResponse = { ...a.serverResponse, canonicalUrl: new URL('https://ornek.test/tahsilat/borclar') }
    const sonuc = isle(s, a)
    expect(sonuc.canonicalUrl).toBe('/tahsilat/firmalar')
    expect(sonuc.tree).toBe(FIRMALAR)
    expect(alt(sonuc.cache, '(app)', 'konsinye').lazyData).toBeNull()
  })

  it('açık sayfa aynı isteği bekleyen ortak bir çerçevenin altındaysa çerçeve hemen yeniden istenir', () => {
    const bayiler = uygulama('yonetim', 'bayiler', sayfaBolumu())
    const kurallar = uygulama('yonetim', 'kurallar', sayfaBolumu())
    const s = durum(kurallar, '/tahsilat/yonetim/kurallar', { yonetim: dugum(null, { kurallar: dugum('KURALLAR') }) })
    const kuralSayfasi = alt(s.cache, '(app)', 'yonetim', 'kurallar')
    const sonuc = isle(s, yanit(bayiler, ['yonetim'], 'YÖNETİM ÇERÇEVESİ'))
    expect(sonuc.cache).not.toBe(s.cache) // React'in yeniden bakması için kök düğüm yenidir
    expect(alt(sonuc.cache, '(app)', 'yonetim').lazyData).toBeNull()
    expect(alt(sonuc.cache, '(app)', 'yonetim', 'kurallar')).toBe(kuralSayfasi)
  })
})

describe('geç yanıt: aynı sayfa mı', () => {
  it('bölümler ve adres parametreleri birlikte karşılaştırılır', () => {
    expect(ayniSayfa(FIRMALAR, uygulama('firmalar', sayfaBolumu()))).toBe(true)
    expect(ayniSayfa(FIRMALAR, BORCLAR)).toBe(false)
    expect(ayniSayfa(BORCLAR, uygulama('borclar', 'bakiye', sayfaBolumu()))).toBe(false)
    expect(ayniSayfa(BORCLAR, uygulama('borclar', sayfaBolumu({ ay: '2027-01' })))).toBe(false)
    const kart = (id: string) => uygulama('firmalar', ['id', id, 'd'], sayfaBolumu())
    expect(ayniSayfa(kart('F1'), kart('F1'))).toBe(true)
    expect(ayniSayfa(kart('F1'), kart('F2'))).toBe(false)
  })

  it('Next\'in ağaca eklediği işaretler (adres, yenileme, kök çerçeve) sayfayı değiştirmez', () => {
    const isaretli = structuredClone(FIRMALAR)
    isaretli[2] = '/tahsilat/firmalar'
    isaretli[3] = 'refresh'
    isaretli[4] = undefined
    expect(ayniSayfa(FIRMALAR, isaretli)).toBe(true)
  })
})

// ---------------------------------------------------------------- iş kuyruğu

/**
 * Kuyruğu, işleri testin bitirdiği bir indirgeyiciyle kurar. `ekran`: React'in son aldığı değer;
 * Next bir iş başlarken onun sözünü verir, söz tutulmazsa ekran donar.
 */
function kuyrukKur(kur: typeof nextinKuyrugu) {
  const kuyruk = kur(borclardayken(), null)
  const calisan: string[] = []
  const bitir = new Map<string, () => void>()
  const ad = (is: ReducerActions) => (is as unknown as { ad: string }).ad
  kuyruk.action = (durum, is) => {
    calisan.push(ad(is))
    return new Promise((bitti) => bitir.set(ad(is), () => bitti({ ...durum, canonicalUrl: ad(is) })))
  }
  let ekran: unknown = null
  const sozler = new Map<string, unknown>()
  const gonder = (type: ReducerActions['type'], isAdi: string) => {
    kuyruk.dispatch({ type, ad: isAdi } as unknown as ReducerActions, (deger) => (ekran = deger))
    sozler.set(isAdi, ekran)
  }
  const nefes = () => new Promise((r) => setImmediate(r))
  const adresi = async (deger: unknown) => {
    const son = await Promise.race([deger as Promise<AppRouterState>, nefes().then(() => 'dondu' as const)])
    return son === 'dondu' ? son : son.canonicalUrl
  }
  return {
    calisan,
    tikla: (isAdi: string) => gonder('navigate', isAdi),
    geri: (isAdi: string) => gonder('restore', isAdi),
    yenile: (isAdi: string) => gonder('refresh', isAdi),
    yanitGeldi: (isAdi: string) => gonder('server-patch', isAdi),
    async bitsin(isAdi: string) {
      bitir.get(isAdi)!()
      await nefes()
    },
    /** Ekranda görünen adres; ekran bitmeyecek bir işi bekliyorsa "dondu". */
    ekranda: () => adresi(ekran),
    /** Next'in o iş için verdiği söz: tutulduysa adres, tutulmadıysa "dondu". */
    sozu: (isAdi: string) => adresi(sozler.get(isAdi)),
  }
}

describe('iş kuyruğu: üst üste iki tıklamadan sonra gelen yanıt', () => {
  /** Yavaş sayfa beklenirken A'ya, hemen ardından B'ye tıklanır; yavaş sayfanın yanıtı o sırada gelir. */
  const ikiTiklama = async (kur: typeof nextinKuyrugu) => {
    const k = kuyrukKur(kur)
    k.tikla('A')
    k.tikla('B')
    k.yanitGeldi('yavaş sayfanın yanıtı')
    await k.bitsin('B')
    return k
  }

  // DÜŞERSE Next hatayı düzeltmiş olabilir: README → "Geç yanıt" → "Next yükseltilince".
  it("Next'in kendi kuyruğu: yanıt kayboluyor, ekran donuyor", async () => {
    const k = await ikiTiklama(nextinKuyrugu)
    expect(k.calisan).toEqual(['A', 'B'])
    expect(await k.ekranda()).toBe('dondu')
  })

  it('düzeltmeyle sırası gelince işlenir, ekran açılır', async () => {
    const k = await ikiTiklama(createMutableActionQueue)
    expect(k.calisan).toEqual(['A', 'B', 'yavaş sayfanın yanıtı'])
    await k.bitsin('yavaş sayfanın yanıtı')
    expect(await k.ekranda()).toBe('yavaş sayfanın yanıtı')
  })

  it('"Geri" bir tıklamayı iptal edince de kaybolmaz; birden çok yanıt geliş sırasıyla işlenir', async () => {
    const k = kuyrukKur(createMutableActionQueue)
    k.tikla('A')
    k.geri('geri')
    k.yanitGeldi('1')
    k.yanitGeldi('2')
    k.tikla('B') // sıradaki yanıtlar B'den sonra yine işlenir
    k.yanitGeldi('3')
    for (const ad of ['B', '1', '2', '3']) await k.bitsin(ad)
    expect(k.calisan).toEqual(['A', 'geri', 'B', '1', '2', '3'])
    expect(await k.ekranda()).toBe('3')
  })

  it("iptal edilen iş yokken Next'in sırası aynen kalır", async () => {
    const dene = async (kur: typeof nextinKuyrugu) => {
      const k = kuyrukKur(kur)
      k.tikla('A')
      k.yanitGeldi('1')
      k.yanitGeldi('2')
      for (const ad of ['A', '1', '2']) await k.bitsin(ad)
      k.tikla('B')
      await k.bitsin('B')
      return [k.calisan, await k.ekranda()]
    }
    expect(await dene(createMutableActionQueue)).toEqual(await dene(nextinKuyrugu))
    expect(await dene(createMutableActionQueue)).toEqual([['A', '1', '2', 'B'], 'B'])
  })
})

describe('iş kuyruğu: yeni tıklamanın önüne geçtiği işler', () => {
  /** A'nın verisi beklenirken aramadan bir kart seçilir; A'nın verisi gelir (sıraya girer); A'ya yeniden gidilir. */
  const vazgec = async (kur: typeof nextinKuyrugu, yol: 'tikla' | 'geri' = 'tikla') => {
    const k = kuyrukKur(kur)
    k.tikla('kart')
    k.yanitGeldi("A'nın verisi")
    k[yol]('A')
    for (const ad of ['A', "A'nın verisi"]) await k.bitsin(ad)
    expect(k.calisan).toEqual(['kart', 'A', "A'nın verisi"])
    return k.ekranda()
  }

  // DÜŞERSE Next hatayı düzeltmiş olabilir: README → "Geç yanıt" → "Next yükseltilince".
  it("Next'in kendi kuyruğu: bekleyen yanıt işleniyor ama ekrana ulaşmıyor", async () => {
    expect(await vazgec(nextinKuyrugu)).toBe('A')
    expect(await vazgec(nextinKuyrugu, 'geri')).toBe('A')
  })

  it('düzeltmeyle ekrana ulaşır (tıklama da "Geri" de)', async () => {
    expect(await vazgec(createMutableActionQueue)).toBe("A'nın verisi")
    expect(await vazgec(createMutableActionQueue, 'geri')).toBe("A'nın verisi")
  })

  it('araya sonradan giren iş son sözü söyler: önündekinin sonucu onu ezmez', async () => {
    const k = kuyrukKur(createMutableActionQueue)
    k.tikla('kart')
    k.yanitGeldi('1')
    k.tikla('A') // 1'in önüne geçer
    k.yanitGeldi('2') // A sürerken gelir
    for (const ad of ['A', '1']) await k.bitsin(ad)
    expect(await k.ekranda()).toBe('1')
    k.yanitGeldi('3') // 2 sürerken gelir
    for (const ad of ['2', '3']) await k.bitsin(ad)
    expect(k.calisan).toEqual(['kart', 'A', '1', '2', '3'])
    expect(await k.ekranda()).toBe('3')
    for (const ad of ['1', '2', '3']) expect(await k.sozu(ad)).toBe(ad) // Next'in sözleri de tutulur
  })

  it('birden çok iş bekliyorsa hepsinin sonucu sırasıyla ekrana gelir', async () => {
    const k = kuyrukKur(createMutableActionQueue)
    k.tikla('kart')
    k.yanitGeldi('1')
    k.yanitGeldi('2')
    k.tikla('A')
    for (const ad of ['A', '1']) await k.bitsin(ad)
    expect(await k.ekranda()).toBe('1')
    await k.bitsin('2')
    expect(await k.ekranda()).toBe('2')
  })

  it('önüne geçilen işin sonucu, ondan sonraki bir tıklamayı da ezmez', async () => {
    const k = kuyrukKur(createMutableActionQueue)
    k.tikla('kart')
    k.yanitGeldi('1')
    k.tikla('A')
    await k.bitsin('A')
    k.tikla('B') // 1 sürerken: 1 iptal olur
    await k.bitsin('1')
    await k.bitsin('B')
    expect(await k.ekranda()).toBe('B')
  })
})

describe('iş kuyruğu: iptal edilen yenileme (kayıttan hemen sonra tıklama)', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
  afterEach(() => void vi.useRealTimers())
  /** Telafinin "sıra boş mu?" diye bakacağı kadar süre geçer. */
  const bakis = (kere: number) => vi.advanceTimersByTime(TELAFI_ARALIGI_MS * kere)

  // DÜŞERSE Next hatayı düzeltmiş olabilir: README → "Geç yanıt" → "Next yükseltilince".
  it("Next'in kendi kuyruğu: yenileme iptal oluyor, bir daha yapılmıyor", async () => {
    const k = kuyrukKur(nextinKuyrugu)
    k.yenile('kayıt sonrası')
    k.tikla('A')
    await k.bitsin('A')
    bakis(20)
    expect(k.calisan).toEqual(['kayıt sonrası', 'A'])
  })

  it('düzeltmeyle yeni sayfa ekrana geldikten sonra yeniden yapılır (tıklama da "Geri" de)', async () => {
    for (const yol of ['tikla', 'geri'] as const) {
      const k = kuyrukKur(createMutableActionQueue)
      k.yenile('kayıt sonrası')
      k[yol]('A')
      await k.bitsin('A')
      bakis(1)
      expect(await k.ekranda()).toBe('A') // yeni sayfa, yenileme beklenmeden görünür
      expect(k.calisan).toEqual(['kayıt sonrası', 'A'])
      bakis(1)
      expect(k.calisan).toEqual(['kayıt sonrası', 'A', 'kayıt sonrası'])
      await k.bitsin('kayıt sonrası')
      expect(await k.ekranda()).toBe('kayıt sonrası')
    }
  })

  it('yeni sayfa hâlâ bekleniyorsa yenileme de bekler: önce o sayfa ekrana gelir', async () => {
    const k = kuyrukKur(createMutableActionQueue)
    k.yenile('Y')
    k.tikla('kart') // önden istenmemiş sayfa: yanıtı gecikir
    bakis(20)
    expect(k.calisan).toEqual(['Y', 'kart'])
    await k.bitsin('kart')
    bakis(1)
    expect(await k.ekranda()).toBe('kart')
    expect(k.calisan).toEqual(['Y', 'kart'])
    bakis(1)
    expect(k.calisan).toEqual(['Y', 'kart', 'Y'])
  })

  it('telafi yenilemesi de iptal olursa yeniden yapılır; bitince yinelenmez', async () => {
    const k = kuyrukKur(createMutableActionQueue)
    k.yenile('Y')
    k.tikla('A')
    await k.bitsin('A')
    bakis(2)
    k.tikla('B') // telafi yenilemesi sürerken
    await k.bitsin('B')
    bakis(2)
    await k.bitsin('Y')
    k.tikla('C')
    await k.bitsin('C')
    bakis(20)
    expect(k.calisan).toEqual(['Y', 'A', 'Y', 'B', 'Y', 'C'])
  })

  it('arka arkaya tıklamalar telafiyi unutturmaz', async () => {
    const k = kuyrukKur(createMutableActionQueue)
    k.yenile('Y')
    k.tikla('A')
    await k.bitsin('A')
    bakis(1)
    k.tikla('B')
    bakis(1)
    k.tikla('C')
    await k.bitsin('C')
    bakis(2)
    expect(k.calisan).toEqual(['Y', 'A', 'B', 'C', 'Y'])
  })

  it('arada başka bir yenileme yapıldıysa telafiye gerek kalmaz', async () => {
    const k = kuyrukKur(createMutableActionQueue)
    k.yenile('1')
    k.tikla('A')
    await k.bitsin('A')
    k.yenile('2')
    await k.bitsin('2')
    bakis(20)
    expect(k.calisan).toEqual(['1', 'A', '2'])
  })

  it('sırada bekleyen yenileme iptal olmaz: tıklamadan sonra bir kez yapılır, sonucu ekrana ulaşır', async () => {
    const k = kuyrukKur(createMutableActionQueue)
    k.tikla('A')
    k.yenile('Y') // A sürerken: sırada bekler
    k.tikla('B') // Y'nin önüne geçer; iptal edilen A yeniden yapılmaz
    for (const ad of ['B', 'Y']) await k.bitsin(ad)
    bakis(20)
    expect(k.calisan).toEqual(['A', 'B', 'Y'])
    expect(await k.ekranda()).toBe('Y')
  })
})

// ---------------------------------------------------------------- tarayıcı paketine yerleştirme

describe('geç yanıt: derlemeye yerleştirme (next.config.ts)', () => {
  type Eklenti = { desen: RegExp; degistir: (istek: { request: string }) => void }
  const kur = async (isServer: boolean) => {
    vi.resetModules()
    const { default: nextConfig } = await import('../../../next.config')
    const eklentiler: Eklenti[] = []
    class NormalModuleReplacementPlugin implements Eklenti {
      constructor(
        public desen: RegExp,
        public degistir: Eklenti['degistir'],
      ) {}
    }
    const config = { context: KOK, resolve: { alias: {} }, plugins: eklentiler }
    nextConfig.webpack!(config, { isServer, webpack: { NormalModuleReplacementPlugin } } as never)
    return eklentiler
  }
  beforeEach(() => {
    sahte.surum = undefined
  })

  it('kurulu Next, düzeltmenin denendiği sürümdür (yükseltmede düşer: README → "Geç yanıt")', () => {
    const paket = JSON.parse(readFileSync(join(KOK, 'node_modules/next/package.json'), 'utf8')) as { version: string }
    expect(paket.version).toBe(GEC_YANIT_NEXT_SURUMU)
  })

  /** Next'in kendi dosyaları: yerine konan modülü çağıran dosya, tam yazılışıyla. */
  const CAGIRANLAR = [
    { cagiran: 'components/router-reducer/router-reducer.js', istek: './reducers/server-patch-reducer', kullanilan: ['serverPatchReducer'] },
    { cagiran: 'app-index.js', istek: './components/app-router-instance', kullanilan: ['createMutableActionQueue'] },
  ]

  it('tarayıcı paketinde iki modülün yerine düzeltmeler konur; sunucu paketine dokunulmaz', async () => {
    const eklentiler = await kur(false)
    const yerine = CAGIRANLAR.map(({ istek }) => {
      const kaynak = { request: istek }
      for (const e of eklentiler.filter((x) => x.desen.test(istek))) e.degistir(kaynak)
      return kaynak.request
    })
    expect(eklentiler).toHaveLength(2)
    expect(yerine).toEqual([join(KOK, 'src/lib/gezinme/gecYanit.ts'), join(KOK, 'src/lib/gezinme/isSirasi.ts')])
    expect(await kur(true)).toEqual([])
  })

  it('Next o modülleri tam bu yazılışla çağırıyor ve yalnız düzeltmenin verdiği işlevi kullanıyor', async () => {
    for (const [i, { cagiran, istek, kullanilan }] of CAGIRANLAR.entries()) {
      const kaynak = readFileSync(join(KOK, 'node_modules/next/dist/client', cagiran), 'utf8')
      const cagrilar = [...kaynak.matchAll(/const (\w+) = require\("([^"]+)"\)/g)].filter((e) => YERINE_KONANLAR[i].istek.test(e[2]))
      expect(cagrilar.map((e) => e[2])).toEqual([istek])
      expect([...new Set([...kaynak.matchAll(new RegExp(`${cagrilar[0][1]}\\.(\\w+)`, 'g'))].map((e) => e[1]))]).toEqual(kullanilan)
      expect(Object.keys(await import(join(KOK, YERINE_KONANLAR[i].modul)))).toEqual(expect.arrayContaining(kullanilan))
    }
  })

  it('düzeltmenin kendi çağrısı eşleşmez (döngü olmaz)', () => {
    for (const { modul } of YERINE_KONANLAR) {
      const icAktarimlar = [...readFileSync(join(KOK, modul), 'utf8').matchAll(/from '([^']+)'/g)].map((e) => e[1])
      expect(icAktarimlar.length).toBeGreaterThan(0)
      expect(icAktarimlar.filter((y) => YERINE_KONANLAR.some((k) => k.istek.test(y)))).toEqual([])
    }
  })

  it('başka bir Next sürümünde takılmaz, derleme günlüğüne uyarı yazar', async () => {
    sahte.surum = '15.5.99'
    const uyari = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      expect(await kur(false)).toEqual([])
      expect(uyari).toHaveBeenCalledOnce()
      expect(uyari.mock.calls[0][0]).toContain('15.5.99')
    } finally {
      uyari.mockRestore()
    }
  })
})
