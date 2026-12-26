/**
 * dilim.ts — Günlük dilimler (varsayılan 12:00 ve 18:30): hangi dilim geçti, irsaliye uyarısı
 * açık mı? Saf fonksiyonlar; veritabanı ve ağ yok. Sunucu (zamanlayıcı, durum ucu), Pano kartı ve
 * ayarlar ekranı aynı kuralı buradan kullanır.
 *
 * KURALLAR
 *  * Saatler Türkiye saatidir; Türkiye yıl boyu UTC+3'tür (yaz saati yok).
 *  * Dilim, ayara eklendiği andan SONRA geçtiyse sayılır ("baslangic"): 17:00'de eklenen 09:00 dilimi
 *    aynı gün geriye dönük yedek ve uyarı istemez. Sonradan açılan haftanın günü için de aynısı geçerlidir
 *    ("gun_baslangic"): pazar günü açılan cumartesi, dünün dilimini istemez.
 *  * Yalnız SON geçen dilime bakılır. İrsaliye yüklemesi o ana kadar bekleyen bütün dilimleri kapatır;
 *    birden çok dilim bekliyorsa tek uyarı çıkar.
 *  * Uyarı, dilimin saatinden sonra bir irsaliye içe aktarımı onaylanınca biter. Kullanıcının o dilimden
 *    sonraki yanıtı uyarıyı yalnız kendisi için, bekleme süresi kadar susturur.
 */

import { todayISO } from '@/lib/format'

export interface DilimAyari {
  saat: string
  /** Bu saatin ayara eklendiği an (ISO) */
  baslangic: string
}

/** Ayarın ekranlara verilen hali (alıcı adresleri yok, yalnız sayısı) */
export interface GunlukAyar {
  dilimler: DilimAyari[]
  /** 1 = Pazartesi … 7 = Pazar */
  gunler: number[]
  /** Sonradan açılan günün açıldığı an (ISO); baştan beri açık olan gün burada yoktur */
  gun_baslangic: Record<string, string>
  bekleme_dk: number
  ses: boolean
  uyari_rolleri: string[]
  hatirlatma_eposta: boolean
  alici_sayisi: number
}

/** Hangi günler, hangi saatlerde */
export type DilimDuzeni = Pick<GunlukAyar, 'dilimler' | 'gunler' | 'gun_baslangic'>

export interface Dilim {
  /** Türkiye günü, 'YYYY-AA-GG' */
  gun: string
  /** 'SS:DD' */
  saat: string
  /** Dilimin anı (ms) */
  zaman: number
}

export const SAAT_BICIMI = /^([01]\d|2[0-3]):[0-5]\d$/

const GUN_MS = 86_400_000

/** Son dilim en çok bu kadar geride olabilir: haftanın tek günü seçiliyse 7 gün. */
export const GERIYE_BAKIS_GUN = 7

/** Türkiye gününün ve saatinin anı (ms) */
export function dilimZamani(gun: string, saat: string): number {
  return Date.parse(`${gun}T${saat}:00+03:00`)
}

/** 1 = Pazartesi … 7 = Pazar */
export function haftaninGunu(gun: string): number {
  return new Date(`${gun}T00:00:00Z`).getUTCDay() || 7
}

export function gunEkle(gun: string, n: number): string {
  return new Date(Date.parse(`${gun}T00:00:00Z`) + n * GUN_MS).toISOString().slice(0, 10)
}

/** Günün dilimleri, saat sırasıyla (o gün seçili değilse boş). Saatin ya da günün başlangıcından önce geçenler yoktur. */
export function gununDilimleri(ayar: DilimDuzeni, gun: string): Dilim[] {
  const haftaGunu = haftaninGunu(gun)
  if (!ayar.gunler.includes(haftaGunu)) return []
  const gunAcildi = ayar.gun_baslangic[haftaGunu] ? Date.parse(ayar.gun_baslangic[haftaGunu]) : -Infinity
  return ayar.dilimler
    .map((d) => ({ gun, saat: d.saat, zaman: dilimZamani(gun, d.saat), baslangic: Date.parse(d.baslangic) }))
    .filter((d) => d.zaman > d.baslangic && d.zaman > gunAcildi)
    .sort((a, b) => a.zaman - b.zaman)
    .map(({ gun, saat, zaman }) => ({ gun, saat, zaman }))
}

/** Saati gelmiş dilimlerin sonuncusu; hiç yoksa null */
export function sonDilim(ayar: DilimDuzeni, simdi: Date): Dilim | null {
  const bugun = todayISO(simdi)
  for (let geri = 0; geri <= GERIYE_BAKIS_GUN; geri++) {
    const gecen = gununDilimleri(ayar, gunEkle(bugun, -geri)).filter((d) => d.zaman <= simdi.getTime())
    if (gecen.length > 0) return gecen[gecen.length - 1]
  }
  return null
}

/** Dilimden sonra onaylanan İLK irsaliye içe aktarımı (yükleme o dilimi kapatır); yoksa null */
export function dilimiKapatan<T extends { at: string }>(dilim: Dilim, irsaliyeler: readonly T[]): T | null {
  const sonrakiler = irsaliyeler.filter((i) => Date.parse(i.at) >= dilim.zaman)
  return sonrakiler.reduce<T | null>((ilk, i) => (ilk === null || Date.parse(i.at) < Date.parse(ilk.at) ? i : ilk), null)
}

export type UyariDurumu =
  | { durum: 'yok' }
  /** İrsaliye bekleniyor, pencere açık olmalı */
  | { durum: 'acik'; dilim: Dilim }
  /** İrsaliye bekleniyor; kullanıcının yanıtı pencereyi `yenidenAt` anına (ms) kadar susturdu */
  | { durum: 'susuyor'; dilim: Dilim; yenidenAt: number }

export function uyariDurumu(g: {
  ayar: DilimDuzeni & Pick<GunlukAyar, 'bekleme_dk'>
  simdi: Date
  irsaliyeler: readonly { at: string }[]
  /** Bu kullanıcının son yanıtının anı */
  sonYanit: string | null
}): UyariDurumu {
  const dilim = sonDilim(g.ayar, g.simdi)
  if (!dilim || dilimiKapatan(dilim, g.irsaliyeler)) return { durum: 'yok' }
  const yanit = g.sonYanit === null ? NaN : Date.parse(g.sonYanit)
  if (yanit >= dilim.zaman) {
    const yenidenAt = yanit + g.ayar.bekleme_dk * 60_000
    if (g.simdi.getTime() < yenidenAt) return { durum: 'susuyor', dilim, yenidenAt }
  }
  return { durum: 'acik', dilim }
}

export const GUN_ADLARI = ['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi', 'Pazar'] as const

/** 'bugün 12:00', 'dün 18:30', '24.12.2026 12:00' */
export function dilimAdi(dilim: Pick<Dilim, 'gun' | 'saat'>, bugun: string): string {
  if (dilim.gun === bugun) return `bugün ${dilim.saat}`
  if (dilim.gun === gunEkle(bugun, -1)) return `dün ${dilim.saat}`
  const [y, a, g] = dilim.gun.split('-')
  return `${g}.${a}.${y} ${dilim.saat}`
}
