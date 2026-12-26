/**
 * mesgul.ts — İrsaliye uyarısı penceresinin, açık sayfadaki işi bozmamak için bildiği iki şey
 * (yalnız bu sekmenin belleğinde, sunucuya gitmez):
 *
 *  1. İçe aktarım sürüyor mu (dosya seçili, önizleme ya da onay)? Sürerken pencere AÇILMAZ.
 *  2. Sayfada kaydedilmemiş bilgi var mı? Varsa "Şimdi yükle" sayfadan ayrılmadan önce sorar.
 *     Yazılan yazılar kendiliğinden izlenir (arama kutuları sayılmaz). Yazıdan başka iş biriktiren
 *     ekranlar (işaret kutusu, seçim listesi) bunu useKaydedilmemis ile kendileri bildirir. Yazısı
 *     kaydedildikten sonra da ekranda duran form, kökündeki `data-kendi-bildirir` ile yazı izlemesinin
 *     dışında kalır ve kaydedilmemiş olanı yalnız useKaydedilmemis ile söyler.
 */

import { useEffect, useSyncExternalStore } from 'react'

/** Aynı anda birden çok yerin "sürüyor" diyebildiği, dinlenebilen bir işaret */
export function isaret() {
  let sayi = 0
  const dinleyenler = new Set<() => void>()
  const degistir = (fark: number) => {
    const once = sayi > 0
    sayi += fark
    if (once !== sayi > 0) for (const d of dinleyenler) d()
  }
  return {
    var: (): boolean => sayi > 0,
    dinle: (d: () => void): (() => void) => {
      dinleyenler.add(d)
      return () => void dinleyenler.delete(d)
    },
    /** İşareti koyar; dönen işlev kaldırır */
    koy: (): (() => void) => {
      degistir(1)
      return () => degistir(-1)
    },
  }
}

const aktarim = isaret()
const kaydedilmemis = isaret()

/** `suruyor` doğru olduğu sürece irsaliye uyarısı bu sekmede açılmaz. */
export function useAktarimSuruyor(suruyor: boolean): void {
  useEffect(() => (suruyor ? aktarim.koy() : undefined), [suruyor])
}

export function useAktarimVar(): boolean {
  return useSyncExternalStore(aktarim.dinle, aktarim.var, () => false)
}

/** `var_` doğru olduğu sürece sayfada kaydedilmemiş iş vardır. */
export function useKaydedilmemis(var_: boolean): void {
  useEffect(() => (var_ ? kaydedilmemis.koy() : undefined), [var_])
}

type YaziAlani = Pick<HTMLInputElement, 'type' | 'value' | 'isConnected'>

const YAZI_TURLERI = new Set(['text', 'email', 'number', 'tel', 'url', 'date', 'time', 'password', 'textarea'])

/** Yazılmış ve hâlâ ekranda duran metin mi? Kapanan pencerenin, değişen sayfanın alanı sayılmaz. */
export function yaziDuruyor(alan: YaziAlani): boolean {
  return alan.isConnected && YAZI_TURLERI.has(alan.type) && alan.value.trim() !== ''
}

const yazilanlar = new Set<YaziAlani>()

/** Kullanıcının yazdığı alanları izlemeye başlar; dönen işlev bırakır. */
export function yazilaniIzle(belge: Document): () => void {
  const duy = (e: Event) => {
    const alan = e.target
    if (!(alan instanceof HTMLInputElement || alan instanceof HTMLTextAreaElement)) return
    if (alan.closest('[data-kendi-bildirir]')) return
    // Ekrandan kalkmış alanlar bellekte tutulmaz
    for (const y of yazilanlar) if (!y.isConnected) yazilanlar.delete(y)
    yazilanlar.add(alan)
  }
  belge.addEventListener('input', duy, true)
  return () => {
    belge.removeEventListener('input', duy, true)
    yazilanlar.clear()
  }
}

export function kaydedilmemisVar(): boolean {
  return kaydedilmemis.var() || [...yazilanlar].some(yaziDuruyor)
}
