/**
 * gecYanit.ts — Geç gelen sayfa yanıtı ekranı geriye götürmez.
 *
 * NEDEN VAR
 * Bir bağlantıya tıklanınca Next önce iskeleti (loading.tsx) gösterir, sayfanın verisini ayrıca
 * ister; yanıt gelince onu yönlendiricinin durumuna işler (`serverPatchReducer`). Kullandığımız
 * sürümde bu adım "kullanıcı hâlâ o sayfada mı, bu veri hâlâ en yenisi mi?" diye bakmaz. Üç görünür
 * sonucu vardı:
 *
 *   1. YANLIŞ SAYFA. Yavaş gelen bir sayfayı beklemeden başka yere geçilirse (menüde ikinci
 *      tıklama, "Geri", Borçlar'da ikinci süzgeç) geç yanıt, o an açık olan sayfanın yerine
 *      eskisini koyar: adres çubuğunda /borclar yazarken ekranda Firmalar durur; ya da "Peşin
 *      tarafı" seçiliyken tabloda Konsinye rakamları.
 *   2. AÇILMAYAN SAYFA. Yanıt o anki sayfayla hiç bağdaşmıyorsa (ör. terk edilen bir firma
 *      kartı) Next onu atar, ama o sayfayı bellekte "verisi istendi" diye bırakır. Aynı sayfaya
 *      kısa süre içinde dönülünce veri bir daha istenmez: sayfa iskelette kalır.
 *   3. ESKİ RAKAM. Yeni sayfa açılırken önceki sayfadaki kayıt biter ve ekranlar yenilenirse,
 *      kayıttan ÖNCE istenmiş yanıt yenilemeden SONRA işlenir: eski rakam yenisinin üstüne yazılır.
 *
 * NE YAPAR
 * Next'in indirgeyicisinin önüne iki soru koyar.
 *   - Yanıt, şu an açık olan sayfa için mi istendi? Değilse yanıt atılır; ekran, adres ve geçmiş
 *     değişmez. Terk edilen sayfanın bellekteki "verisi istendi" işareti kaldırılır: o sayfaya
 *     dönülürse (ya da açık sayfa da o veriyi bekliyorsa) veri yeniden istenir.
 *   - Açık sayfada bundan sonra istenmiş veri mi duruyor? Öyleyse yanıt yine atılır.
 *   - Bunların dışında iş olduğu gibi Next'e bırakılır (her zamanki gezinme).
 *
 * Atılan yanıtı "dönülürse hazır olsun" diye belleğe KOYMAYIN: sayfanın yeri bu arada bellekten
 * silinmişse (süzgeç değişince, sayfa yenilenince) Next'in yazan kodu durmaz, veriyi bir üst
 * bölüme yazar. Denendi: karta tıkla → Geri → süzgeç → Pano; Pano'nun yerinde firma kartı duruyordu.
 *
 * NASIL TAKILIR
 * next.config.ts, tarayıcı paketinde router-reducer'ın çağırdığı `./reducers/server-patch-reducer`
 * modülünün yerine bu dosyayı koyar (yalnız denendiği Next sürümünde; bkz. ./catiSurumu.ts).
 * Next'in dosyalarına dokunulmaz. Uygulama kodu bu modülü çağırmaz. `next dev --turbopack`
 * yerleştirmeyi yapmaz (Next geliştirmede sayfaları önden de yüklemez).
 *
 * Kardeşi: ./isSirasi.ts (yanıtın bu adıma ya da ekrana hiç ulaşamadığı durumlar).
 */
import type { CacheNode } from 'next/dist/shared/lib/app-router-context.shared-runtime'
import type { FlightRouterState } from 'next/dist/server/app-render/types'
import type { ReadonlyReducerState, ReducerState, ServerPatchAction } from 'next/dist/client/components/router-reducer/router-reducer-types'
import { createRouterCacheKey } from 'next/dist/client/components/router-reducer/create-router-cache-key'
import { serverPatchReducer as nextinIndirgeyicisi } from 'next/dist/client/components/router-reducer/reducers/server-patch-reducer'

/** Ağacın yalnız hangi sayfayı gösterdiği: bölümler ve (sayfa bölümünde) adres parametreleri. */
function bolumler([bolum, altlar]: FlightRouterState): unknown {
  return [bolum, Object.keys(altlar).sort().map((ad) => [ad, bolumler(altlar[ad])])]
}

/** İki yönlendirici ağacı aynı sayfayı mı (aynı parametrelerle) gösteriyor? */
export function ayniSayfa(a: FlightRouterState, b: FlightRouterState): boolean {
  return a === b || JSON.stringify(bolumler(a)) === JSON.stringify(bolumler(b))
}

/** Ağacın yolundaki, verisi istenmiş ama gelmemiş bölümlerin işaretini kaldırır: dönülünce yeniden istenir. */
function bekleyeniSerbestBirak(dugum: CacheNode, [, altlar]: FlightRouterState): void {
  for (const ad of Object.keys(altlar)) {
    const alt = dugum.parallelRoutes.get(ad)?.get(createRouterCacheKey(altlar[ad][0]))
    if (!alt) continue
    if (alt.rsc === null) alt.lazyData = null
    bekleyeniSerbestBirak(alt, altlar[ad])
  }
}

/** Ağacın yolunda, işareti kaldırılmış (yeniden istenecek) bölüm var mı? */
function yenidenIstenecekVar(dugum: CacheNode, [, altlar]: FlightRouterState): boolean {
  return Object.keys(altlar).some((ad) => {
    const alt = dugum.parallelRoutes.get(ad)?.get(createRouterCacheKey(altlar[ad][0]))
    return !!alt && ((alt.rsc === null && alt.lazyData === null) || yenidenIstenecekVar(alt, altlar[ad]))
  })
}

/** Sayfanın verisi bellekte eksiksiz duruyor ve `istendi` anından SONRA istenmiş mi? */
function dahaYeniVar(dugum: CacheNode, [, altlar]: FlightRouterState, istendi: number): boolean {
  const adlar = Object.keys(altlar)
  if (adlar.length === 0) return dugum.navigatedAt > istendi
  return adlar.every((ad) => {
    const alt = dugum.parallelRoutes.get(ad)?.get(createRouterCacheKey(altlar[ad][0]))
    return !!alt?.rsc && dahaYeniVar(alt, altlar[ad], istendi)
  })
}

/** Next'in aynı adlı indirgeyicisinin yerine geçer; adı ve imzası bu yüzden onunkidir. */
export function serverPatchReducer(state: ReadonlyReducerState, action: ServerPatchAction): ReducerState {
  if (ayniSayfa(action.previousTree, state.tree))
    return dahaYeniVar(state.cache, state.tree, action.navigatedAt) ? state : nextinIndirgeyicisi(state, action)

  bekleyeniSerbestBirak(state.cache, action.previousTree)
  // Açık sayfa, atılan yanıtı bekleyen ortak bir bölümün altındaysa: kök düğümün kopyası, React'in yeniden
  // bakıp veriyi istemesi içindir. Gerekmedikçe yeni nesne verilmez: Next her yeni durumda adresi yeniden
  // yazar, sayfa içi bağlantının #bölümü adresten silinirdi.
  return yenidenIstenecekVar(state.cache, state.tree) ? { ...state, cache: { ...state.cache } } : state
}
