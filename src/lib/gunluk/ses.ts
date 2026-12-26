import { tamYol } from '@/lib/adres'
import { SES_ARALIGI_MS } from './pencere'

/**
 * ses.ts — Uyarı sesi (public/uyari.wav; betikler/uyari-sesi.mjs üretir). Yalnız tarayıcıda.
 *
 * Tarayıcılar, kullanıcı sayfaya dokunmadan ses çalmaz. Ses bu yüzden ilk tıklamada ya da tuşta
 * "hazırlanır": çalınıp hemen durdurulur (dosya sessizlikle başlar, duyulmaz).
 */

let ses: HTMLAudioElement | null = null
/** Uyarı sesi istendi: hazırlama, aynı anda başlayan gerçek sesi durdurmaz */
let caliyor = false
/** Çalan sekmenin tuttuğu kilidi erken bırakır (bkz. sesiCal) */
let kilidiBirak: (() => void) | null = null

function dosya(): HTMLAudioElement {
  if (!ses) {
    ses = new Audio(tamYol('/uyari.wav'))
    ses.preload = 'auto'
  }
  return ses
}

/** Kullanıcının ilk hareketinde sesi hazırlar; dönen işlev beklemeyi bırakır. */
export function sesiHazirla(pencere: Window): () => void {
  const birak = () => {
    pencere.removeEventListener('click', hazirla, true)
    pencere.removeEventListener('keydown', hazirla, true)
  }
  const hazirla = () => {
    birak()
    const s = dosya()
    s.play().then(
      () => {
        if (caliyor) return
        s.pause()
        s.currentTime = 0
      },
      () => {}, // izin çıkmadı: asıl çalışta yeniden denenir, olmazsa pencere yanıp söner
    )
  }
  pencere.addEventListener('click', hazirla, true)
  pencere.addEventListener('keydown', hazirla, true)
  return birak
}

/**
 * Sesi bir kez çalar. Birden çok sekme açıksa yalnız BİRİ çalar: çalan sekme kilidi bir sonraki
 * yinelemeye yakın ya da penceresi kapanınca bırakır. Yanıt: ses duyuluyor mu (bu sekmeden ya da ötekinden)?
 */
export function sesiCal(): Promise<boolean> {
  return new Promise((bitti) => {
    const cal = async () => {
      const s = dosya()
      caliyor = true
      s.currentTime = 0
      await s.play()
      bitti(true)
    }
    const olmadi = () => bitti(false)
    if (!navigator.locks) {
      cal().catch(olmadi)
      return
    }
    navigator.locks
      .request('tahsilat-uyari-sesi', { ifAvailable: true }, async (kilit) => {
        if (!kilit) return bitti(true)
        const birakilana = new Promise<void>((r) => {
          kilidiBirak = r
          setTimeout(r, SES_ARALIGI_MS * 0.8)
        })
        await cal()
        await birakilana
      })
      .catch(olmadi)
  })
}

export function sesiDurdur(): void {
  caliyor = false
  ses?.pause()
  kilidiBirak?.()
}
