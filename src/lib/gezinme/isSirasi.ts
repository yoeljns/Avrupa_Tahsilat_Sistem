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
 * ekrana geldikten sonra yeniden yaptırır (başarısız olursa yok sayar). İşlerin sırasına ve içeriğine
 * karışmaz; süren iş yoksa Next'in olağan yolu aynen işler.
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
import { GEZINME_BASLADI } from './durtme'

/**
 * İptal edilen yenileme, sıra boş ve yeni sayfa EKRANDAYSA yeniden verilir; buna bu aralıkla bakılır (ms).
 * Daha erken verilmez: ekran yenilemenin sözünü beklerdi. Sıra boş diye verilirse yeni sayfanın gelmiş
 * verisi bile yenilemenin arkasında kalır; hemen verilirse (Next'in `needsRefresh` işareti böyle yapar)
 * iskelet de görünmez, tıklama sunucu yanıtlayana kadar olmamış gibi dururdu.
 */
export const TELAFI_ARALIGI_MS = 50

/**
 * Yönlendiricinin son sayfası içeriğiyle ekranda mı? Next adres çubuğunu, sayfa ekrana gelirken yazar
 * (aynı sayfanın iki süzgeci arasında iskelet çıkmaz, bunu yalnız adres gösterir); veri beklenirken
 * duran iskeletlerde (loading.tsx) `aria-busy` vardır.
 */
const ekranda = (adres: string) =>
  location.pathname + location.search === adres.split('#')[0] && !document.querySelector('[aria-busy="true"]')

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
  const telafiEt = (yenileme: ReducerActions, setState: DispatchStatePromise) => {
    telafi = setTimeout(() => {
      if (kuyruk.pending || !ekranda(kuyruk.state.canonicalUrl)) return telafiEt(yenileme, setState)
      // Yalnız bu iş için: Next başarısız yenilemeyi tam sayfa yüklemesine çevirir. Bunu kullanıcı
      // istemedi; başarısız olursa açık sayfası (yazdığı metinle) olduğu gibi kalır.
      const isle = kuyruk.action
      kuyruk.action = async (durum, is) => {
        const yeni = await isle(durum, is)
        return yeni.pushRef.mpaNavigation ? durum : yeni
      }
      dispatchEvent(new Event(GEZINME_BASLADI)) // gezinme bekçisine işaret (bkz. ./yenile.ts)
      kuyruk.dispatch(yenileme, setState) // sıra boş: iş burada başlar
      kuyruk.action = isle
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
