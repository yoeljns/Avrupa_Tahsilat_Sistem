/**
 * pencere.ts — İrsaliye uyarısı penceresinin zamanlama ve başlık kuralları. DOM'a ve React'e bağlı
 * değildir; tarayıcı tarafı: src/components/IrsaliyeUyarisi.tsx.
 */

import type { UyariYaniti } from './uyari'

const SN = 1000
export const DAKIKA = 60 * SN

/** Pencere açıkken sesin yinelenme aralığı ve en çok kaç kez çalacağı */
export const SES_ARALIGI_MS = 30 * SN
export const SES_TEKRARI = 10

/**
 * Durum kaç ms sonra yeniden sorulsun? `null`: henüz yanıt alınamadı (ağ kesik, sunucu hatası).
 * Açık pencere sık sorar: başkası irsaliyeyi yükleyince kendiliğinden kapanmalıdır.
 */
export function sonrakiSoru(durum: UyariYaniti | null): number {
  switch (durum?.durum) {
    case 'acik':
      return 15 * SN
    case 'susuyor':
      // Bekleme biter bitmez (bir saniye payla)
      return Math.min(DAKIKA, durum.kalanMs + SN)
    case 'kapali':
    case 'ilgisiz':
      return 10 * DAKIKA
    default:
      return DAKIKA
  }
}

/** Sekmeye dönünce, durum bundan daha yeni sorulduysa yeniden sorulmaz */
const TAZE_MS = 5 * SN

/**
 * Durumu aralıklarla soran döngü. `sor` yanıt alamazsa null döner: ekrandaki son durum kalır.
 * Yalnız EN SON sorunun yanıtı geçerlidir; kullanıcı pencereyi yanıtlarken yolda olan eski yanıt
 * pencereyi yeniden açamaz.
 */
export function uyariTakibi(sor: () => Promise<UyariYaniti | null>, bildir: (d: UyariYaniti) => void) {
  let sayac: ReturnType<typeof setTimeout> | undefined
  let sira = 0
  let sonSoru = -Infinity

  const kur = (d: UyariYaniti | null) => {
    clearTimeout(sayac)
    sayac = setTimeout(() => void hemen(), sonrakiSoru(d))
  }
  async function hemen(): Promise<void> {
    const no = ++sira
    clearTimeout(sayac)
    sonSoru = Date.now()
    const d = await sor().catch(() => null)
    if (no !== sira) return
    if (d) bildir(d)
    kur(d)
  }
  return {
    hemen,
    /** Sekmeye dönünce ve ağ gelince */
    gerekirse: async () => {
      if (Date.now() - sonSoru >= TAZE_MS) await hemen()
    },
    /** Durum bu ekranda belli oldu (yanıt verildi): yoldaki soru geçersiz, döngü bu durumdan sürer */
    ayarla: (d: UyariYaniti) => {
      sira++
      bildir(d)
      kur(d)
    },
    dur: () => {
      sira++
      clearTimeout(sayac)
    },
  }
}

export const SEKME_UYARISI = '🔔 İrsaliye yükleme zamanı'

/**
 * Yanıp sönen sekme başlığı. Başlığı bu sırada sayfa da değiştirebilir (gezinme): uyarının yazmadığı
 * her başlık sayfanındır ve saklanır; geri konurken eskisi değil o yazılır.
 */
export function sekmeBasligi(gorunen: string, sakli: string, uyarSin: boolean): { yaz: string; sakli: string } {
  const asil = gorunen === SEKME_UYARISI ? sakli : gorunen
  return { yaz: uyarSin ? SEKME_UYARISI : asil, sakli: asil }
}
