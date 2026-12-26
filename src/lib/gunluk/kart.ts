/**
 * kart.ts — Pano'daki "Günlük işler" kartının modeli: dilim başına yedek alındı mı, irsaliye
 * yüklendi mi? Saf fonksiyon; veri rpc_gunluk_isler'den gelir (src/lib/queries.ts).
 */

import { todayISO } from '@/lib/format'
import { dilimAdi, dilimiKapatan, gununDilimleri, sonDilim, type Dilim, type GunlukAyar } from './dilim'

export type YedekDurumu = 'calisiyor' | 'gonderildi' | 'saklandi' | 'hata'

export interface GunlukYedek {
  gun: string
  dilim: string
  durum: YedekDurumu
  deneme: number
  basladi: string
  bitti: string | null
  alici_sayisi: number
  /** Yalnız yöneticiye döner */
  hata: string | null
  /** Bu dilimin hatırlatma e-postası gönderilemediyse nedeni; yalnız yöneticiye döner */
  hatirlatma_hatasi: string | null
}

export interface GunlukYanit {
  eposta: string
  secim: 'simdi_yukle' | 'yapiliyor'
  at: string
  ben: boolean
}

/** rpc_gunluk_isler çıktısı */
export interface GunlukIsler {
  ayar: GunlukAyar
  yedekler: GunlukYedek[]
  irsaliyeler: { at: string; kim: string | null }[]
  son_irsaliye: { at: string; kim: string | null } | null
  yanitlar: GunlukYanit[]
}

/** Bir dilimin yedeği en çok kaç kez denenir (ilk deneme + 3 yeniden deneme) */
export const EN_COK_DENEME = 4
/** Bu süreden uzun "alınıyor" kalan yedek yarıda kalmıştır; bir sonraki çağrı devralır */
export const TAKILMA_DK = 10
/** Zamanlayıcı 5 dakikada bir çalışır; saatin üstünden bu kadar geçtiği halde yedek başlamadıysa sorun vardır */
export const GECIKME_DK = 20

export type YedekHali =
  | 'saati_gelmedi'
  | 'birazdan'
  | 'aliniyor'
  | 'gonderildi'
  /** Sunucuya yazıldı, e-posta gönderilmedi (alıcı ya da gönderim hizmeti yok) */
  | 'saklandi'
  | 'hata'
  /** Saati geçti, hiç denenmedi (zamanlayıcı çalışmadı) */
  | 'alinmadi'

export interface KartYedegi {
  hal: YedekHali
  an: string | null
  aliciSayisi: number
  deneme: number
  yenidenDenenecek: boolean
  hata: string | null
}

export interface KartIrsaliyesi {
  hal: 'saati_gelmedi' | 'yuklendi' | 'bekleniyor'
  an: string | null
  kim: string | null
}

export interface KartSatiri {
  dilim: Dilim
  /** 'bugün 12:00', 'dün 18:30' */
  ad: string
  yedek: KartYedegi
  irsaliye: KartIrsaliyesi
}

export interface GunlukKart {
  satirlar: KartSatiri[]
  /** Son geçen dilimin yedeği başarısız ya da hiç alınmamış: yöneticiye kırmızı uyarı */
  yedekSorunu: KartSatiri | null
  /** Son geçen dilimin hatırlatma e-postası gönderilemedi (yalnız yöneticide dolu) */
  hatirlatmaSorunu: { ad: string; hata: string } | null
  /** İrsaliye bekleniyorken son dilimden sonra uyarıya yanıt verenler (yeniden eskiye) */
  yanitlayanlar: GunlukYanit[]
}

const DAKIKA = 60_000

function kartYedegi(dilim: Dilim, veri: GunlukIsler, son: Dilim | null, simdi: number): KartYedegi {
  const bos: KartYedegi = { hal: 'saati_gelmedi', an: null, aliciSayisi: 0, deneme: 0, yenidenDenenecek: false, hata: null }
  if (dilim.zaman > simdi) return bos
  // Yalnız son geçen dilimin yedeği alınır / yeniden denenir (bkz. src/lib/yedek/calistir.ts)
  const sonuncu = son?.zaman === dilim.zaman
  const y = veri.yedekler.find((x) => x.gun === dilim.gun && x.dilim === dilim.saat)
  if (!y) return { ...bos, hal: sonuncu && simdi - dilim.zaman < GECIKME_DK * DAKIKA ? 'birazdan' : 'alinmadi' }
  const ortak = { an: y.bitti ?? y.basladi, aliciSayisi: y.alici_sayisi, deneme: y.deneme, hata: y.hata }
  const yarida = y.durum === 'calisiyor' && simdi - Date.parse(y.basladi) > TAKILMA_DK * DAKIKA
  if (y.durum === 'hata' || yarida) return { ...ortak, hal: 'hata', yenidenDenenecek: sonuncu && y.deneme < EN_COK_DENEME }
  return { ...ortak, hal: y.durum === 'calisiyor' ? 'aliniyor' : y.durum, yenidenDenenecek: false }
}

function kartIrsaliyesi(dilim: Dilim, veri: GunlukIsler, simdi: number): KartIrsaliyesi {
  if (dilim.zaman > simdi) return { hal: 'saati_gelmedi', an: null, kim: null }
  const i = dilimiKapatan(dilim, veri.irsaliyeler)
  return i ? { hal: 'yuklendi', an: i.at, kim: i.kim } : { hal: 'bekleniyor', an: null, kim: null }
}

/**
 * Bugünün dilimleri; önceki günden kalan son dilim de bir şey bekliyorsa (irsaliye yüklenmedi ya da
 * yedek tamamlanmadı) en üste eklenir.
 */
export function gunlukKart(veri: GunlukIsler, simdi: Date): GunlukKart {
  const bugun = todayISO(simdi)
  const an = simdi.getTime()
  const son = sonDilim(veri.ayar, simdi)
  const satir = (dilim: Dilim): KartSatiri => ({
    dilim,
    ad: dilimAdi(dilim, bugun),
    yedek: kartYedegi(dilim, veri, son, an),
    irsaliye: kartIrsaliyesi(dilim, veri, an),
  })
  const satirlar = gununDilimleri(veri.ayar, bugun).map(satir)
  const sonSatir = son ? satir(son) : null
  const yedekTamam = sonSatir?.yedek.hal === 'gonderildi' || sonSatir?.yedek.hal === 'saklandi'
  const bekliyor = sonSatir?.irsaliye.hal === 'bekleniyor'
  const hatirlatmaHatasi = son && veri.yedekler.find((y) => y.gun === son.gun && y.dilim === son.saat)?.hatirlatma_hatasi
  if (sonSatir && sonSatir.dilim.gun !== bugun && (bekliyor || !yedekTamam)) satirlar.unshift(sonSatir)
  return {
    satirlar,
    yedekSorunu: sonSatir && (sonSatir.yedek.hal === 'hata' || sonSatir.yedek.hal === 'alinmadi') ? sonSatir : null,
    hatirlatmaSorunu: sonSatir && hatirlatmaHatasi ? { ad: sonSatir.ad, hata: hatirlatmaHatasi } : null,
    yanitlayanlar: son && bekliyor ? veri.yanitlar.filter((y) => Date.parse(y.at) >= son.zaman).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) : [],
  }
}
