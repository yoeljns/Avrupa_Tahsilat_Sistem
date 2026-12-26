/**
 * uyari.ts — Uyarı penceresinin sunucudan aldığı durum. Saf fonksiyon: api/uyari/durum her soruda
 * bunu döndürür, IrsaliyeUyarisi bileşeni yalnız bunu gösterir (kural tarayıcıda yoktur).
 */

import { todayISO } from '@/lib/format'
import { dilimAdi, uyariDurumu } from './dilim'
import type { GunlukIsler, GunlukYanit } from './kart'

export type UyariYaniti =
  /** Yanıt yazılamaz (önizleme kilidi) ya da veritabanı güncellemesi eksik: pencere hiç açılmaz */
  | { durum: 'kapali' }
  /** Uyarı bu kullanıcının rolüne açık değil */
  | { durum: 'ilgisiz' }
  /** Bekleyen dilim yok */
  | { durum: 'yok' }
  /** Bekliyor ama kullanıcı az önce yanıt verdi; pencere `kalanMs` sonra yeniden gelir (an değil süre: bilgisayarın saati yanlış olabilir) */
  | { durum: 'susuyor'; kalanMs: number }
  | AcikUyari

export interface AcikUyari {
  durum: 'acik'
  /** Dilimin anı (ISO): yanıt bununla gönderilir, sesin tekrarı bununla sayılır */
  dilimZamani: string
  /** 'bugün 12:00', 'dün 18:30' */
  dilim: string
  sonYukleme: { at: string; kim: string | null } | null
  beklemeDk: number
  ses: boolean
  /** Bu dilim için "yüklüyorum" diyen başkaları (yeniden eskiye) */
  digerleri: Pick<GunlukYanit, 'eposta' | 'at'>[]
}

export function uyariYaniti(veri: GunlukIsler, rol: string, simdi: Date): UyariYaniti {
  if (!veri.ayar.uyari_rolleri.includes(rol)) return { durum: 'ilgisiz' }
  const d = uyariDurumu({ ayar: veri.ayar, simdi, irsaliyeler: veri.irsaliyeler, sonYanit: veri.yanitlar.find((y) => y.ben)?.at ?? null })
  if (d.durum === 'yok') return d
  if (d.durum === 'susuyor') return { durum: 'susuyor', kalanMs: d.yenidenAt - simdi.getTime() }
  return {
    durum: 'acik',
    dilimZamani: new Date(d.dilim.zaman).toISOString(),
    dilim: dilimAdi(d.dilim, todayISO(simdi)),
    sonYukleme: veri.son_irsaliye,
    beklemeDk: veri.ayar.bekleme_dk,
    ses: veri.ayar.ses,
    digerleri: veri.yanitlar
      .filter((y) => !y.ben && Date.parse(y.at) >= d.dilim.zaman)
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .map(({ eposta, at }) => ({ eposta, at })),
  }
}
