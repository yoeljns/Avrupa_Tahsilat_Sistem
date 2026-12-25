/**
 * durtme.ts — "Gezinme bekçisi"nin saf çekirdeği (tarayıcıya ve React'e bağımlı değildir).
 *
 * NEDEN VAR
 * Uygulama içi bir geçişte (süzgeç düğmesi, ay seçimi, aynı bölümdeki sekme, kayıt sonrası
 * `router.refresh()`) ekran eski haliyle kalır ve yeni sayfanın verisi parça parça gelir.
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
 * doğabileceği anların hemen ardından zararsız bir güncelleme ("dürtme") yapar:
 *   - bir ağ isteği ya da betik dosyası tamamlandığında (parçalar bunlarla gelir),
 *   - bir gezinme başladığında (Next'in `onRouterTransitionStart` kancası).
 * Tek dürtme yetmeyebilir (dürtme, kaybın yaşandığı çizimin içine düşerse etkisiz kalır),
 * bu yüzden her işaretten sonra aralığı açılan birkaç dürtme yapılır.
 *
 * Takılma yoksa dürtme, hiçbir şey çizmeyen tek bir bileşenin boş güncellemesidir.
 *
 * NE ZAMAN KALDIRILIR
 * Next / React yükseltmesinden sonra README'deki "Gezinme bekçisi" denemesi bekçisiz de
 * takılmıyorsa: `GezinmeBekcisi` bileşeni, `src/instrumentation-client.ts` ve bu dosya silinir.
 */

/** Gezinme başladığında pencereye gönderilen olayın adı (instrumentation-client → bekçi). */
export const GEZINME_BASLADI = 'tahsilat:gezinme-basladi'

/**
 * Bir işaretten sonra yapılacak dürtmelerin gecikmeleri (ms, işaret anından itibaren).
 * İlki hemen (veri geldiyse geçiş bekletilmeden tamamlansın); sonrakiler, dürtmenin
 * etkisiz kaldığı ya da verinin son parçasının henüz işlenmediği durumlar için.
 */
export const DURTME_GECIKMELERI_MS: readonly number[] = [0, 60, 200, 500, 1200, 3000]

export interface Zamanlayici {
  kur: (is: () => void, ms: number) => unknown
  iptal: (kimlik: unknown) => void
}

const TARAYICI_ZAMANLAYICISI: Zamanlayici = {
  kur: (is, ms) => setTimeout(is, ms),
  iptal: (kimlik) => clearTimeout(kimlik as ReturnType<typeof setTimeout>),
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
