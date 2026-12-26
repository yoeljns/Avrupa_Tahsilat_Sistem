/**
 * yenile.ts — Kayıt sonrası sayfa yenilemesinin TEK yolu: `useYenile()`.
 *
 * `router.refresh()` de askıda kalabilen bir geçiştir (yarışın anlatımı: ./durtme.ts). Next,
 * `onRouterTransitionStart` kancasını bağlantı tıklaması, router.push / router.replace ve
 * geri / ileri için çağırır; yenileme için ÇAĞIRMAZ. Bekçinin "gezinme başladı" işaretini
 * yenilemede bu yüzden burada kendimiz veririz: önce işaret, sonra yenileme. Böylece
 * tarayıcı ağ kayıtlarını (bekçinin öteki işareti) vermese de yenileme, bir gezinme kadar
 * korunur: yanıt 3 sn içinde tamamlanırsa (sınırın nedeni durtme.ts'te).
 *
 * Bileşenlerde `router.refresh()` yazmayın: `const yenile = useYenile()`, sonra `yenile()`.
 * `gezinme.test.ts` kaynakları tarar; `refresh` bu dosyanın dışında kullanılırsa test düşer.
 */
import { useRouter } from 'next/navigation'
import { useCallback } from 'react'
import { GEZINME_BASLADI } from './durtme'

/** İşaret olayının gönderildiği yer: tarayıcıda `window`. */
export type OlayHedefi = Pick<EventTarget, 'dispatchEvent'>

/** Sayfayı yenileyebilen yönlendirici: `useRouter()` sonucunun burada gereken tek üyesi. */
export interface Yenileyici {
  refresh: () => void
}

/**
 * Önce bekçiye işaret verir, SONRA sayfayı yeniler. Hedef ve yönlendirici dışarıdan gelir
 * (tarayıcıya ve React'e bağlı değildir): sıra, DOM olmadan birim testiyle denetlenir.
 */
export function isaretVerVeYenile(hedef: OlayHedefi, yonlendirici: Yenileyici): void {
  hedef.dispatchEvent(new Event(GEZINME_BASLADI))
  yonlendirici.refresh()
}

/**
 * Tarayıcı bileşenleri için: sayfanın sunucu verisini yeniden isteyen işlevi döndürür
 * (`router.refresh()` yerine kullanılır). Dönen işlev çizimden çizime aynı kalır.
 */
export function useYenile(): () => void {
  const router = useRouter()
  return useCallback(() => isaretVerVeYenile(window, router), [router])
}
