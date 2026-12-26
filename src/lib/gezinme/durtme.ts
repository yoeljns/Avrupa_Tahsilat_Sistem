/**
 * durtme.ts — "Gezinme bekçisi"nin saf çekirdeği (tarayıcıya ve React'e bağımlı değildir).
 *
 * NEDEN VAR
 * Uygulama içi bir geçişte (süzgeç düğmesi, ay seçimi, aynı bölümdeki sekme, kayıt sonrası
 * sayfa yenilemesi) ekran eski haliyle kalır ve yeni sayfanın verisi parça parça gelir.
 * Kullandığımız Next sürümünün içindeki React'te (19.2 "canary") şu yarış var:
 *
 *   1. React yeni ekranı çizerken henüz gelmemiş bir parçaya rastlar, çizimi bırakıp
 *      tarayıcıya bir tur verir.
 *   2. Parça tam o arada gelir, ama daha "açılmamıştır".
 *   3. React geri dönünce parçaya "gelince haber ver" diye abone olur; parça o anda açılır
 *      ve haberi HEMEN, çizimin ortasında verir.
 *   4. React çizimin ortasında gelen haberi kaydetmez (kendi kaynağında "TODO" olarak durur),
 *      çizimi "veri bekliyor" diye askıya alır. Haber bir daha gelmez.
 *
 * Sonuç: tıklama hiçbir şey yapmamış gibi görünür; adres ve ekran değişmez. Kullanıcı
 * başka bir şeye dokununca (React'te herhangi bir güncelleme) geçiş kaldığı yerden tamamlanır.
 * Büyük sayfalarda (vade takvimi tablosu) parça sayısı çok olduğu için yarış sık kaybedilir.
 *
 * NE YAPAR
 * Askıdaki geçişi React'teki HERHANGİ bir güncelleme yeniden dener. Bekçi, takılmanın
 * doğabileceği anların hemen ardından boş bir güncelleme ("dürtme") yapar. İki işaret dinler:
 *
 *   1. Gezinme başladı: pencere olayı GEZINME_BASLADI. İki yerden gönderilir:
 *      - Next'in `onRouterTransitionStart` kancasından (src/instrumentation-client.ts):
 *        bağlantı tıklaması, router.push / router.replace, tarayıcının geri / ileri düğmesi.
 *      - `useYenile()` içinden (./yenile.ts): kayıt sonrası sayfa yenilemesi. Next bu kancayı
 *        `router.refresh()` için ÇAĞIRMAZ; bu yüzden bütün yenilemeler, olayı önce kendisi
 *        gönderen o yardımcıdan geçer (`gezinme.test.ts` kaynakları tarar: başka hiçbir
 *        dosya sayfayı doğrudan yenileyemez).
 *   2. Bir ağ isteği ya da betik dosyası tamamlandı (parçalar bunlarla gelir): tarayıcının
 *      kaynak zamanlaması kayıtları. Yenileme dahil her geçişi, verinin geldiği anda ve yanıt
 *      ne kadar gecikmiş olursa olsun yakalayan işaret budur. Ama gizlilik ayarı
 *      sıkılaştırılmış bazı tarayıcılar bu kayıtları hiç vermeyebilir. O zaman yalnız 1. işaret
 *      kalır ve onun son dürtmesi başlangıçtan 3 sn sonradır: takılan geçiş, yanıtı o süre
 *      içinde tamamlandıysa sıradaki dürtmeyle kurtulur (en çok 1,8 sn bekler); daha geç
 *      tamamlandıysa bekçi kurtaramaz (eskisi gibi, kullanıcının bir sonraki dokunuşuna kalır).
 *
 * Her işaretten sonra tek değil, aralığı açılan birkaç dürtme yapılır, çünkü:
 *   - Kayıptan ÖNCE yapılan dürtme (yanıt daha yoldayken; 1. işaretin ilk dürtmeleri çoğu
 *     kez böyledir) geçişle aynı çizime girer ve onunla birlikte askıya alınır: etkisizdir.
 *   - Kayıptan sonra yapılan dürtme geçişi yeniden denetir; ama veri hâlâ parça parça
 *     geliyorsa bu yeni deneme de aynı yarışı kaybedebilir.
 * (Kaybın yaşandığı çizim SÜRERKEN yapılan dürtme boşa gitmez: ayrı işlenir ve o işlenince
 * askıdaki geçiş yeniden denenir.)
 *
 * BEDELİ VE BOŞTA DÜRTME
 * Dürtme, hiçbir şey çizmeyen tek bir bileşenin boş güncellemesidir ve geçiş önceliğinde
 * yapılır. Aynı ya da daha yüksek öncelikte süren bir çizimi (tıklama, yazı girişi, süren bir
 * geçiş) kesmez; istisnası: React geçiş şeritlerini sırayla dağıtır, sıra başa döndüğünde
 * süren bir geçiş çizimi de bir kez baştan başlar. Daha DÜŞÜK öncelikli işi ise yarıda kesip
 * baştan başlatabilir:
 *   - "yükleniyor" iskeletinin ardından sayfa içeriğinin çizimi,
 *   - tam sayfa yüklemesinden sonra içeriğin etkileşime açılması (hydration),
 *   - çizimi bitmiş ama React'in 300 ms'lik gösterme beklemesinde duran içerik.
 * Bunlarda hiçbir şey takılmaz ve kaybolmaz; bedel yinelenen çizim ve gecikmedir.
 *
 * Bu bedel ölçüldü (26.12.2026; 180 firmalık uydurma veri, işlemcisi yavaşlatılmış Chromium,
 * kol başına 14 deneme, medyan; Pano → Borçlar, sayfa verisi 300 ms gecikmeyle gelirken):
 * bütün dürtmeler düz zamanlayıcıyla yapıldığında tablo, bekçisiz derlemeye göre 4×
 * yavaşlatmada 46 ms (%7), 6× yavaşlatmada 138 ms (%16) geç görünüyordu. Bu yüzden yalnız
 * İLK dürtme (0 ms) hemen yapılır; sonrakiler, gecikmeleri dolduktan sonra tarayıcı BOŞ
 * kaldığında yapılır (`requestIdleCallback`). Askıda kalmış bir geçişte tarayıcı zaten boştur:
 * dürtme vaktinde gelir. İçerik çizilirken ise çizimin bitmesini bekler. Aynı ölçümde fark
 * gürültüye indi (4×: +11 ms, 6×: −7 ms). `requestIdleCallback` olmayan tarayıcıda (Safari)
 * bütün dürtmeler eskisi gibi düz zamanlayıcıyla yapılır: koruma aynıdır, yavaş cihazda o
 * gecikme sürer.
 *
 * Boşta bekleyen dürtmeler BİRİKMEZ: kaç tanesinin gecikmesi dolmuş olursa olsun tek istekte
 * bekler ve tek dürtme yapılır. Üst sınırın (BOSTA_ZAMAN_ASIMI_MS) uzun olması da bundandır:
 * ayrı ayrı bekleyip 2 saniyede zorlandıklarında, çizimi 2,5 saniye kesintisiz süren çok yavaş
 * bir cihazda süreler art arda doluyor, her biri çizimi baştan başlatıyor ve sayfa 2,9 yerine
 * 7,9 saniyede görünüyordu (yapay bir sayfayla; README → "Çok uzun çizim denemesi").
 * Diziyi ya da zaman aşımını değiştiren, hem bu ölçümü hem
 * README'deki takılma denemesini yineler.
 *
 * NE ZAMAN KALDIRILIR
 * Next / React yükseltmesinden sonra README'deki "Gezinme bekçisi" denemesi bekçisiz de
 * takılmıyorsa. Deneme GERÇEĞE YAKIN HACİMDE veri yüklüyken yapılır (canlıya yakın bir kopya
 * ya da en az uydurma veri seti: `src/lib/tohum/`, README → Test ortamı): boş ya da birkaç
 * satırlık veritabanında sayfa az parçayla gelir, yarış seyrek kaybedilir ve deneme "bekçiye
 * gerek yok" diye yanıltır. Kaldırılırken `GezinmeBekcisi` bileşeni (kök yerleşimdeki
 * satırıyla), `src/instrumentation-client.ts`, bu dosya ve `gezinme.test.ts` silinir;
 * `yenile.ts` içinden olay satırı çıkarılır (yardımcıda yalnız `router.refresh()` kalır).
 */

/**
 * Bir gezinme ya da kayıt sonrası yenileme başlarken pencereye gönderilen olayın adı
 * (instrumentation-client ve yenile.ts → bekçi).
 */
export const GEZINME_BASLADI = 'tahsilat:gezinme-basladi'

/**
 * Bir işaretten sonra yapılacak dürtmelerin gecikmeleri (ms, işaret anından itibaren).
 * İlki hemen (veri geldiyse geçiş bekletilmeden tamamlansın); sonrakiler, öncekinin etkisiz
 * kaldığı durumlar için: kayıptan önce yapılmış ya da yeniden denemesi yarışı yine kaybetmiş
 * olabilir (yukarıda). Değerler ölçmeden değiştirilmez (yukarıda: BEDELİ VE BOŞTA DÜRTME).
 */
export const DURTME_GECIKMELERI_MS: readonly number[] = [0, 60, 200, 500, 1200, 3000]

/**
 * Boşta dürtme için üst sınır (ms): tarayıcı bu süre içinde hiç boş kalmazsa bekleyen dürtme
 * yine de yapılır (sonsuza dek ertelenmez). Bir sayfanın çiziminden uzun olmalıdır: süre
 * çizimin ortasında dolarsa çizim baştan başlar (yukarıda).
 */
export const BOSTA_ZAMAN_ASIMI_MS = 10_000

export interface Zamanlayici {
  kur: (is: () => void, ms: number) => unknown
  iptal: (kimlik: unknown) => void
}

const TARAYICI_ZAMANLAYICISI: Zamanlayici = {
  kur: (is, ms) => setTimeout(is, ms),
  iptal: (kimlik) => clearTimeout(kimlik as ReturnType<typeof setTimeout>),
}

/**
 * `bostaZamanlayici`nin tarayıcıdan istediği dört işlev. Tarayıcıda `window` verilir; testte
 * sahtesi. `requestIdleCallback` / `cancelIdleCallback` her tarayıcıda yoktur (Safari).
 */
export interface BostaOrtami {
  setTimeout: (is: () => void, ms: number) => unknown
  clearTimeout: (kimlik: never) => void
  requestIdleCallback?: (is: (sure: { didTimeout: boolean }) => void, secenek: { timeout: number }) => unknown
  cancelIdleCallback?: (kimlik: never) => void
}

/** Kurulmuş tek dürtme: gecikmesi sürerken zamanlayıcısı vardır. */
interface KuruluDurtme {
  is: () => void
  zaman?: unknown
}

/**
 * Bekçinin tarayıcıdaki zamanlayıcısı: gecikmesi 0 olan dürtme (dizinin ilki) hemen yapılır;
 * gecikmeli olanlar, gecikmeleri dolduktan sonra tarayıcı BOŞ kaldığında — hiç boş kalmazsa
 * ilk bekleyenden en geç `zamanAsimi` ms sonra — hep birlikte TEK dürtme olarak yapılır.
 * Neden: yukarıda "BEDELİ VE BOŞTA DÜRTME".
 * `requestIdleCallback` yoksa bütün dürtmeler düz zamanlayıcıyla, vaktinde yapılır.
 * İşlevler `ortam` üzerinden çağrılır (`window`dan koparılmış `requestIdleCallback` hata verir).
 */
export function bostaZamanlayici(ortam: BostaOrtami, zamanAsimi: number = BOSTA_ZAMAN_ASIMI_MS): Zamanlayici {
  /** gecikmesi dolmuş, tarayıcının boş kalmasını bekleyen dürtmeler */
  const bekleyen = new Set<KuruluDurtme>()
  /** bekleyenlerin ortak "tarayıcı boşalınca" isteği; bekleyen yokken tanımsızdır */
  let istek: unknown

  const bosaldi = () => {
    istek = undefined
    const isler = new Set([...bekleyen].map((d) => d.is))
    bekleyen.clear()
    for (const is of isler) is()
  }

  return {
    kur: (is, ms) => {
      const d: KuruluDurtme = { is }
      d.zaman = ortam.setTimeout(() => {
        d.zaman = undefined
        if (ms > 0 && typeof ortam.requestIdleCallback === 'function') {
          bekleyen.add(d)
          istek ??= ortam.requestIdleCallback(bosaldi, { timeout: zamanAsimi })
        } else {
          is()
        }
      }, ms)
      return d
    },
    iptal: (kimlik) => {
      const d = kimlik as KuruluDurtme
      if (d.zaman !== undefined) ortam.clearTimeout(d.zaman as never)
      d.zaman = undefined
      // ortak istek, bekleyen son dürtme de iptal edilince geri alınır
      if (!bekleyen.delete(d) || bekleyen.size > 0 || istek === undefined) return
      if (typeof ortam.cancelIdleCallback === 'function') ortam.cancelIdleCallback(istek as never)
      istek = undefined
    },
  }
}

export interface DurtmePlani {
  /** Yeni bir işaret geldi: bekleyen dürtmeler iptal edilir, dizi baştan kurulur. */
  tetikle: () => void
  /** Bekleyen bütün dürtmeleri iptal eder (bileşen kaldırılırken). */
  durdur: () => void
}

/**
 * Her `tetikle()` çağrısından sonra `durt` işlevini DURTME_GECIKMELERI_MS anlarında çağırır.
 * Art arda gelen işaretler birikmez: yenisi eskisinin kalan dürtmelerini iptal eder, böylece
 * aynı anda en çok bir dizi bekler (yirmi istek birden bitse de yirmi dizi kurulmaz).
 */
export function durtmePlani(
  durt: () => void,
  zamanlayici: Zamanlayici = TARAYICI_ZAMANLAYICISI,
  gecikmeler: readonly number[] = DURTME_GECIKMELERI_MS,
): DurtmePlani {
  let bekleyen: unknown[] = []

  const durdur = () => {
    for (const kimlik of bekleyen) zamanlayici.iptal(kimlik)
    bekleyen = []
  }

  const tetikle = () => {
    durdur()
    bekleyen = gecikmeler.map((ms) => zamanlayici.kur(durt, ms))
  }

  return { tetikle, durdur }
}

/**
 * Tamamlanan bir ağ kaynağı bekçiyi ilgilendirir mi?
 * Sayfa verisi `fetch` ile, sayfanın betik parçaları `script` ile gelir; ikisi de yalnız
 * uygulamanın kendi kökünden. Resim, yazı tipi, stil dosyası geçişi askıya almaz.
 */
export function kaynakIlgili(kaynak: { initiatorType: string; name: string }, kok: string): boolean {
  if (kaynak.initiatorType !== 'fetch' && kaynak.initiatorType !== 'script') return false
  return kaynak.name === kok || kaynak.name.startsWith(`${kok}/`)
}
