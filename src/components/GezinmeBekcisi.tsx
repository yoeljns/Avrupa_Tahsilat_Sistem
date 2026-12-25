'use client'

import { startTransition, useEffect, useState } from 'react'
import { GEZINME_BASLADI, durtmePlani, kaynakIlgili } from '@/lib/gezinme/durtme'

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
    // geçişi de yeniden dener. Geçiş önceliğinde yapılır: süren bir çizimi kesmez.
    const plan = durtmePlani(() => {
      startTransition(() => setSayac((n) => (n + 1) % 1024))
    })
    const tetikle = () => plan.tetikle()

    // 1) Gezinme başladı (src/instrumentation-client.ts)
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
      // Kaynak zamanlaması yoksa (eski ya da kısıtlanmış tarayıcı) yalnız 1. işaret kalır.
    }

    return () => {
      window.removeEventListener(GEZINME_BASLADI, tetikle)
      gozlemci?.disconnect()
      plan.durdur()
    }
  }, [])

  return null
}
