/**
 * acilisKorumasi.ts — Pencere (src/components/ui/Modal.tsx) açılırken yanlışlıkla iş
 * yapılmasını önleyen kurallar. Tarayıcıya ve React'e bağlı değildir.
 *
 * NEDEN VAR
 * Pencereyi açan hareketin DEVAMI pencereye düşer: çift tıklamanın ikinci tıkı, çift dokunuşun
 * ikinci dokunuşu, basılı tutulan Enter'ın yinelenen vuruşları. Onay penceresinde odak onay
 * düğmesinde açılır; bu artık hareket "Kalıcı olarak sil" gibi bir onayı kendiliğinden
 * verebilir, pencereyi açılır açılmaz kapatabilir ya da bir bağlantıya gidebilirdi.
 *
 * KURALLAR
 *   1. Açılıştan sonraki ilk ACILIS_KORUMA_MS içinde hiçbir tık işlenmez (fare, dokunuş ya da
 *      klavyeyle basılan düğme): bu sürede kimse pencereyi okuyup karar vermiş olamaz.
 *   2. Pencere açılmadan BAŞLAMIŞ bir çoklu tıklamanın ardıl tıkı, daha geç gelse de işlenmez.
 *      Pencerede yeni bir tıklama başlayınca bu kural kalkar: içinde yapılan çift tıklama
 *      bundan etkilenmez.
 *   3. Basılı tutulan Enter'ın yinelenen vuruşları işlenmez; yeni bir basış gerekir.
 */

/** Pencere açıldıktan sonra bu süre içinde gelen hiçbir tık işlenmez (ms) */
export const ACILIS_KORUMA_MS = 400

export interface AcilisKorumasi {
  /** Pencere açıldı. `an`: `performance.now()` */
  acildi: (an: number) => void
  /**
   * Bu tık işlensin mi? (1. ve 2. kural)
   * `an`: olayın `timeStamp` değeri — tıklamanın YAPILDIĞI an. İşlendiği an değil: yavaş
   * cihazda pencere çizilirken yapılan tık, açılıştan çok sonra işlenebilir.
   * `tiklamaSayisi`: olayın `detail` değeri (klavyeyle 0, tek tıkta 1, çift tıkın ikincisinde 2).
   */
  tikGecerli: (an: number, tiklamaSayisi: number) => boolean
}

export function acilisKorumasi(): AcilisKorumasi {
  let acilis = -Infinity
  /** açıldığından beri pencerede YENİ başlayan (çoklu tıklamanın devamı olmayan) bir tık görüldü mü */
  let yeniTik = true
  return {
    acildi: (an) => {
      acilis = an
      yeniTik = false
    },
    tikGecerli: (an, tiklamaSayisi) => {
      if (tiklamaSayisi <= 1) yeniTik = true
      return yeniTik && an - acilis >= ACILIS_KORUMA_MS
    },
  }
}

/**
 * Basılı tutulan Enter'ın yinelenen vuruşu mu? (3. kural)
 * Çok satırlı yazı alanında Enter satır açar: orada yinelenmesi olağandır.
 */
export function basiliEnter(tus: { key: string; repeat: boolean }, etiketAdi: string): boolean {
  return tus.key === 'Enter' && tus.repeat && etiketAdi.toUpperCase() !== 'TEXTAREA'
}
