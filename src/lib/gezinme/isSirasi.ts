/**
 * isSirasi.ts — Üst üste tıklanınca hiçbir işin sonucu kaybolmaz.
 *
 * NEDEN VAR
 * Next yönlendirici işlerini (tıklama, "Geri", yenileme, gelen sayfa verisi) sırayla yürütür. Her
 * işin sonucunu ekrana bir söz olarak, işi SIRAYA KOYARKEN verir; ekran yalnız en son verilen sözü
 * izler. Yeni bir tıklama süren işi iptal eder, bekleyenlerin önüne geçer. Kullandığımız sürüm bu
 * sırada üç şeyi unutur:
 *
 *   1. KUYRUĞUN SONU. Sonu gösteren kayıt (`last`) iptal edilmiş işte kalır. Ardından gelen sayfa
 *      verisi o ölü işin arkasına eklenir, hiç çalışmaz; ekran ise onun sonucunu bekler: adres ve
 *      sayfa eskisinde (çoğu kez iskelette) donar, son tıklama olmamış gibi görünür. Görülme yolu:
 *      yavaş açılan bir sayfayı beklemeden iki yere daha tıklamak.
 *   2. ÖNÜNE GEÇİLEN İŞLER. Bekleyenler yeni tıklamadan SONRA çalışır, ama sözleri ondan ÖNCE
 *      verilmiştir: sonuçları hesaplanır, ekrana ulaşmaz. Görülme yolu: yavaş açılan bir sayfa
 *      beklenirken aramadan bir firma seçmek, vazgeçip o sayfaya yeniden tıklamak: verisi gelmiştir,
 *      ekranda iskelet durur.
 *   3. İPTAL EDİLEN YENİLEME. Kayıttan sonraki yenileme sürerken başka sayfaya geçilirse yenileme
 *      iptal olur, bir daha yapılmaz. Kaydın yapıldığı sayfaya kısa süre içinde dönülünce bellekteki
 *      eski hali gelir: sorumlu atanmıştır, listede "atanmadı" yazar.
 *
 * NE YAPAR
 * Süren iş varken gelen her işte (1) kuyruğun gerçek sonunu bulup kaydı düzeltir, (2) önüne geçilen
 * işlerin sonucunu, çalıştıklarında ekrana ayrıca verir, (3) iptal edilen yenilemeyi yeni sayfa
 * ekrana geldikten sonra yeniden yaptırır. İşlerin sırasına ve içeriğine karışmaz; süren iş yoksa
 * Next'in olağan yolu aynen işler.
 *
 * NASIL TAKILIR
 * gecYanit.ts gibi: next.config.ts, Next'in açılışta çağırdığı `./components/app-router-instance`
 * modülünün yerine bu dosyayı koyar (bkz. ./catiSurumu.ts). Uygulama kodu bu modülü çağırmaz.
 */
import { startTransition } from 'react'
import {
  createMutableActionQueue as nextinKuyrugu,
  type ActionQueueNode,
  type AppRouterActionQueue,
  type DispatchStatePromise,
} from 'next/dist/client/components/app-router-instance'
import type { ReducerActions } from 'next/dist/client/components/router-reducer/router-reducer-types'

/**
 * İptal edilen yenileme, sıra arka arkaya iki bakışta boşsa yeniden verilir; bakış aralığı (ms).
 * Hemen verilmez: ekran o zaman yenilemenin sözünü beklerdi, yeni sayfanın iskeleti görünmez,
 * tıklama sunucu yanıtlayana kadar olmamış gibi dururdu (Next'in `needsRefresh` işareti böyle yapar).
 * Gezinme bekçisine ayrıca işaret verilmez (./yenile.ts): araya giren tıklamanın dürtmeleri sürüyordur.
 */
export const TELAFI_ARALIGI_MS = 50

/** Süren iş ve arkasında bekleyenler, çalışacakları sırayla. */
function siradakiler(kuyruk: AppRouterActionQueue): ActionQueueNode[] {
  const isler: ActionQueueNode[] = []
  for (let is = kuyruk.pending; is; is = is.next) isler.push(is)
  return isler
}

/** Next'in aynı adlı işlevinin yerine geçer; adı ve imzası bu yüzden onunkidir. */
export function createMutableActionQueue(...girdi: Parameters<typeof nextinKuyrugu>): AppRouterActionQueue {
  const kuyruk = nextinKuyrugu(...girdi)
  const nexteVer = kuyruk.dispatch

  /** Sonucu, sözünden ayrı olarak da ekrana verilen işler. */
  const ayricaVerilen = new WeakSet<ActionQueueNode>()
  const ayricaVer = (is: ActionQueueNode, setState: DispatchStatePromise) => {
    if (ayricaVerilen.has(is)) return
    ayricaVerilen.add(is)
    const sozuTut = is.resolve
    is.resolve = (durum) => {
      sozuTut(durum)
      startTransition(() => setState(durum))
    }
  }

  let telafi: ReturnType<typeof setTimeout> | undefined
  const telafiEt = (yenileme: ReducerActions, setState: DispatchStatePromise, bostu = false) => {
    telafi = setTimeout(() => {
      const bos = !kuyruk.pending
      if (bos && bostu) kuyruk.dispatch(yenileme, setState)
      else telafiEt(yenileme, setState, bos)
    }, TELAFI_ARALIGI_MS)
  }

  kuyruk.dispatch = (is, setState) => {
    // Her yenileme bütün belleği tazeler: bekleyen telafiye gerek kalmaz
    if (is.type === 'refresh') clearTimeout(telafi)

    const isler = siradakiler(kuyruk)
    if (isler.length === 0) return nexteVer(is, setState)

    kuyruk.last = isler[isler.length - 1]
    if (is.type === 'navigate' || is.type === 'restore') {
      const iptalEdilen = isler[0].payload
      for (const bekleyen of isler.slice(1)) ayricaVer(bekleyen, setState)
      nexteVer(is, setState)
      if (iptalEdilen.type === 'refresh') telafiEt(iptalEdilen, setState)
    } else {
      nexteVer(is, setState)
      // Son söz bu işindir. Önündekilerden birinin sonucu ayrıca verilecekse bununki de verilir;
      // yoksa ekran öndekinin sonucunda kalırdı.
      if (isler.some((onceki) => ayricaVerilen.has(onceki))) ayricaVer(kuyruk.last, setState)
    }
  }
  return kuyruk
}
