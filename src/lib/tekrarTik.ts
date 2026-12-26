/**
 * tekrarTik.ts — Çift tıklamanın ikinci tıkını yok sayan kural. Tarayıcıya ve React'e bağlı değildir.
 *
 * NEDEN VAR: "Listeden toplu ata"da bir satırda firma seçilince satır listeden kalkar, sonraki satır
 * onun yerine kayar. Çift tıklayan kullanıcının ikinci tıkı o satıra düşer ve görmediği bir firmaya
 * karar vermiş olurdu. Düğmeleri aynı biçimde kayan her listede kullanılır (bölümün onClickCapture'ı).
 */

/** Aynı yere bu süre içinde gelen ikinci tık (ya da dokunuş) öncekinin devamıdır (ms) */
export const TEKRAR_SURESI_MS = 500
/** "Aynı yer": parmak ve fare iki dokunuş arasında bu kadar oynayabilir (px) */
const TEKRAR_UZAKLIGI = 12

export interface Tik {
  /** olayın `timeStamp` değeri: tıklamanın yapıldığı an */
  timeStamp: number
  /** olayın `detail` değeri: klavyede 0, tek tıkta 1, çift tıkın ikincisinde 2 */
  detail: number
  clientX: number
  clientY: number
  target: EventTarget | null
}

/** `kutu`, az önce yazısına tıklanan etiketin (label) kutusu mu? */
const etiketinKutusuMu = (kutu: EventTarget | null, yazi: EventTarget | null): boolean =>
  kutu !== null && (yazi as Element | null)?.closest('label')?.control === kutu

/** Dönen işlev: bu tık bir öncekinin devamı mı? Klavyeyle basılan düğme hiçbir zaman sayılmaz. */
export function tekrarTikKorumasi(): (tik: Tik) => boolean {
  let onceki: Tik | null = null
  return (tik) => {
    if (tik.detail === 0) return false
    const o = onceki
    onceki = tik
    // Çift tıklama aralığı sistem ayarıdır, aşağıdaki süreden uzun olabilir
    if (tik.detail > 1) return true
    if (!o || tik.timeStamp - o.timeStamp >= TEKRAR_SURESI_MS) return false
    // Firefox etiketin kutusuna aynı yerde, detail'i 1 olan ikinci bir tık yollar: o tek tıktır
    if (etiketinKutusuMu(tik.target, o.target)) return false
    // Dokunmatikte detail hep 1 gelebilir: aynı yere hızlı ikinci dokunuş
    return Math.hypot(tik.clientX - o.clientX, tik.clientY - o.clientY) <= TEKRAR_UZAKLIGI
  }
}
