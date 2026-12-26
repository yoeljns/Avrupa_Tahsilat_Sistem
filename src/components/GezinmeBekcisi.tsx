'use client'

import { startTransition, useEffect, useState } from 'react'
import { GEZINME_BASLADI, bostaZamanlayici, durtmePlani, kaynakIlgili } from '@/lib/gezinme/durtme'

/**
 * Gezinme bekçisi: uygulama içi geçişlerin (süzgeç, ay seçimi, sekme, kayıt sonrası
 * yenileme) arada bir "tıkladım, olmadı" diye askıda kalmasını önler. Hiçbir şey çizmez.
 * Neden gerektiği ve nasıl çalıştığı: src/lib/gezinme/durtme.ts.
 *
 * Kök yerleşimde (src/app/layout.tsx) bir kez durur; giriş sayfası dahil her sayfada çalışır.
 */
export default function GezinmeBekcisi() {
  const [, setSayac] = useState(0)

  useEffect(() => {
    // Dürtme: bu bileşenin boş bir güncellemesi. React, kökte bir güncelleme görünce askıdaki
    // geçişi de yeniden dener. Geçiş önceliğinde yapılır: aynı ya da daha yüksek öncelikte
    // süren bir çizimi (tıklama, yazı girişi, süren bir geçiş) kesmez. Daha DÜŞÜK öncelikli işi
    // ise yarıda kesip baştan başlatabilir: iskeletin ardından sayfa içeriğinin çizimi, tam
    // sayfa yüklemesinden sonra içeriğin etkileşime açılması, 300 ms'lik gösterme beklemesinde
    // duran hazır içerik. Orada bedel takılma değil, yinelenen çizim ve gecikmedir. Bu yüzden
    // yalnız ilk dürtme hemen yapılır; sonrakiler tarayıcı boş kaldığında (bostaZamanlayici;
    // ölçümü ve gerekçesi: durtme.ts, "BEDELİ VE BOŞTA DÜRTME").
    const plan = durtmePlani(
      () => {
        startTransition(() => setSayac((n) => (n + 1) % 1024))
      },
      bostaZamanlayici(window),
    )
    const tetikle = () => plan.tetikle()

    // 1) Gezinme ya da kayıt sonrası yenileme başladı. Olayı gezinmede Next'in kancası
    //    (src/instrumentation-client.ts), yenilemede useYenile() (src/lib/gezinme/yenile.ts)
    //    gönderir: Next o kancayı router.refresh() için çağırmaz.
    window.addEventListener(GEZINME_BASLADI, tetikle)

    // 2) Bir ağ isteği ya da betik dosyası tamamlandı
    let gozlemci: PerformanceObserver | null = null
    try {
      const kok = window.location.origin
      gozlemci = new PerformanceObserver((liste) => {
        if (liste.getEntries().some((k) => kaynakIlgili(k as PerformanceResourceTiming, kok))) tetikle()
      })
      gozlemci.observe({ type: 'resource' })
    } catch {
      // Kaynak zamanlaması yoksa (eski ya da kısıtlanmış tarayıcı) yalnız 1. işaret kalır:
      // gezinmeler ve yenilemeler, yanıt 3 sn içinde tamamlanırsa onunla korunur (durtme.ts).
    }

    return () => {
      window.removeEventListener(GEZINME_BASLADI, tetikle)
      gozlemci?.disconnect()
      plan.durdur()
    }
  }, [])

  return null
}
