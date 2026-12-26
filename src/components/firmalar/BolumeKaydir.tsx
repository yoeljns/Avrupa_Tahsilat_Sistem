'use client'

import { useEffect } from 'react'

// Adresteki #bölüme kaydırır (ör. /firmalar/<id>#taksitler — dökümdeki "Firma kartında gör").
// Neden gerekli: firma kartı gezinmeden SONRA akarak gelir. Çatı, bölüme kaydırmayı yükleniyor
// iskeleti ekrandayken dener, hedefi bulamaz ve bir daha denemez; sayfa en üstte kalır.
// Bu bileşen içerikle birlikte gelir: çalıştığında hedef sayfadadır, kaydırmayı o zaman yapar.
// Hiçbir şey çizmez (yerleşim oynamaz); adresteki bölüm başkaysa ya da hiç yoksa dokunmaz.

/** Bölüm üstteki sabit çubuğun (3,5rem) altında kalmasın — Yardım'daki bölümlerle aynı pay (scroll-mt-20) */
const UST_PAY_REM = 5

// Sayfaya geri / ileri ile gelindiyse kaydırma konumunu tarayıcı kendisi geri yükler; bölüme
// kaydırmak o konumu ezerdi. true = son gezinme geçmişteydi (geri / ileri), false = bir bölüm
// bağlantısına tıklandı (klavyeyle açılan bağlantı da tıklama sayılır), null = bu dosya
// yüklendiğinden beri ikisi de olmadı. Geri / ileri olayı sayfa çizilmeden ÖNCE geldiği için
// bileşenin içinde değil burada dinlenir.
let gecmisten: boolean | null = null
if (typeof window !== 'undefined') {
  window.addEventListener('popstate', () => {
    gecmisten = true
  })
  window.addEventListener(
    'click',
    (e) => {
      if (e.target instanceof Element && e.target.closest('a[href*="#"]')) gecmisten = false
    },
    true,
  )
}

function konumuTarayiciYukler(): boolean {
  if (gecmisten !== null) return gecmisten
  // Belgenin KENDİSİ bu adreste yenilenmiş ya da geçmişten açılmışsa konum yine tarayıcınındır.
  // Belge başka bir sayfada açılıp buraya uygulama içinden gelinmişse değildir (bu dosya o
  // tıklamadan sonra yüklenmiş olabilir; yukarıdaki işaret o yüzden boştur).
  const belge = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (!belge || (belge.type !== 'reload' && belge.type !== 'back_forward')) return false
  return belge.name.split('#')[0] === window.location.href.split('#')[0]
}

export default function BolumeKaydir({ id }: { id: string }) {
  useEffect(() => {
    if (window.location.hash !== `#${id}` || konumuTarayiciYukler()) return
    const hedef = document.getElementById(id)
    if (!hedef) return
    const pay = UST_PAY_REM * parseFloat(getComputedStyle(document.documentElement).fontSize)
    const azHareket = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: Math.max(0, hedef.getBoundingClientRect().top + window.scrollY - pay), behavior: azHareket ? 'auto' : 'smooth' })
  }, [id])

  return null
}
