import { GEZINME_BASLADI } from '@/lib/gezinme/durtme'

/**
 * Tarayıcıda, uygulama etkileşime açılmadan önce yüklenen dosya (Next'in adlandırma kuralı).
 *
 * Next'in yönlendiricisi her gezinme başlarken bu işlevi çağırır: bağlantı tıklaması,
 * router.push / router.replace, tarayıcının geri / ileri düğmesi. Burada yalnız bir olay
 * yayınlanır; dinleyen "gezinme bekçisi"dir (src/components/GezinmeBekcisi.tsx,
 * gerekçesi src/lib/gezinme/durtme.ts).
 */
export function onRouterTransitionStart(): void {
  window.dispatchEvent(new Event(GEZINME_BASLADI))
}
