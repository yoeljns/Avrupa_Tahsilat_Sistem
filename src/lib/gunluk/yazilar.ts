/**
 * yazilar.ts — Pano "Günlük işler" kartının yazıları (saf). Kartın halleri kart.ts'te hesaplanır;
 * burada yalnız kullanıcının okuyacağı cümleye çevrilir.
 */

import { trDateTime } from '@/lib/format'
import type { GunlukKart, GunlukYanit, KartIrsaliyesi, KartSatiri, KartYedegi } from './kart'

/** iyi: tamam · bekliyor: birinin yapması gerekiyor · kotu: sorun var · notr: zamanı gelmedi / sürüyor */
export type Ton = 'iyi' | 'bekliyor' | 'kotu' | 'notr'
export interface Yazi {
  ton: Ton
  yazi: string
}

const saat = (an: string | null) => trDateTime(an).slice(-5)

export function yedekYazisi(y: KartYedegi): Yazi {
  switch (y.hal) {
    case 'saati_gelmedi':
      return { ton: 'notr', yazi: 'Yedek: saati gelmedi' }
    case 'birazdan':
      return { ton: 'notr', yazi: 'Yedek: birazdan alınacak' }
    case 'aliniyor':
      return { ton: 'notr', yazi: 'Yedek: alınıyor' }
    case 'gonderildi':
      return { ton: 'iyi', yazi: `Yedek gönderildi: ${saat(y.an)}, ${y.aliciSayisi} alıcı` }
    case 'saklandi':
      return { ton: 'iyi', yazi: `Yedek alındı: ${saat(y.an)}, e-posta gönderilmedi` }
    case 'hata':
      return { ton: 'kotu', yazi: y.yenidenDenenecek ? 'Yedek tamamlanamadı, yeniden denenecek' : 'Yedek tamamlanamadı' }
    case 'alinmadi':
      return { ton: 'kotu', yazi: 'Yedek alınmadı' }
  }
}

export function irsaliyeYazisi(i: KartIrsaliyesi): Yazi {
  switch (i.hal) {
    case 'saati_gelmedi':
      return { ton: 'notr', yazi: 'İrsaliye: saati gelmedi' }
    case 'yuklendi':
      return { ton: 'iyi', yazi: `İrsaliye yüklendi: ${saat(i.an)}${i.kim ? `, ${i.kim}` : ''}` }
    case 'bekleniyor':
      return { ton: 'bekliyor', yazi: 'İrsaliye dosyası bekleniyor' }
  }
}

/** "Yanıt verenler: ayse@… 12:05" (yeniden eskiye; kişi başına son yanıtı) */
export function yanitlayanlarYazisi(yanitlar: readonly GunlukYanit[]): string | null {
  if (yanitlar.length === 0) return null
  return `Uyarıya yanıt verenler: ${yanitlar.map((y) => `${y.eposta} (${saat(y.at)})`).join(', ')}`
}

/** Yöneticiye kırmızı şerit: son geçen dilimin yedeği ya da hatırlatması başarısız. Sorun yoksa boş. */
export function sorunYazilari({ yedekSorunu, hatirlatmaSorunu }: Pick<GunlukKart, 'yedekSorunu' | 'hatirlatmaSorunu'>): string[] {
  const yazilar: string[] = []
  if (yedekSorunu) yazilar.push(yedekSorunuYazisi(yedekSorunu))
  if (hatirlatmaSorunu) yazilar.push(`İrsaliye hatırlatması (${hatirlatmaSorunu.ad}) e-postayla gönderilemedi. ${hatirlatmaSorunu.hata}`)
  return yazilar
}

function yedekSorunuYazisi(s: KartSatiri): string {
  if (s.yedek.hal === 'alinmadi') return `Yedek (${s.ad}) alınmadı: zamanlayıcı çalışmadı.`
  const devam = s.yedek.yenidenDenenecek ? 'Birkaç dakika içinde yeniden denenecek.' : `${s.yedek.deneme} kez denendi, artık denenmeyecek.`
  return [`Yedek (${s.ad}) tamamlanamadı.`, s.yedek.hata, devam].filter(Boolean).join(' ')
}
