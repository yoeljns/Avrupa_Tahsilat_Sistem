import { GUN_ADLARI, SAAT_BICIMI } from '@/lib/gunluk/dilim'
import { TAKILMA_DK, type YedekDurumu } from '@/lib/gunluk/kart'

/** yonetim.ts — "Yedek ve hatırlatmalar" ekranının verisi (rpc_yedek_yonetimi) ve form kuralları. */

/** Ayarın tamamı, alıcı adresleriyle (yalnız yönetici) */
export interface YedekAyari {
  saatler: string[]
  gunler: number[]
  bekleme_dk: number
  ses: boolean
  uyari_rolleri: string[]
  hatirlatma_eposta: boolean
  alicilar: string[]
  updated_at: string
  updated_by: string | null
}

export interface YedekKaydi {
  id: string
  gun: string
  /** null = elle */
  dilim: string | null
  durum: YedekDurumu
  deneme: number
  basladi: string
  bitti: string | null
  alici_sayisi: number
  hata: string | null
  /** Bu dilimin irsaliye hatırlatması gönderilemediyse nedeni */
  hatirlatma_hatasi: string | null
  /** Bitmemiş bir içe aktarmanın ortasında alındıysa (topla.ts) */
  uyari: string | null
  baslatan: string
  created_at: string
  /** saklama süresi dolduğu için dosyaları silindi */
  silindi: boolean
  dosyalar: { ad: string; boyut: number }[]
}

/** Alıcı olarak seçilebilecek hesap (etkin yönetici ve tahsilat yöneticileri) */
export interface AliciAdayi {
  ad: string
  eposta: string
  rol: 'yonetici' | 'tahsilat_yoneticisi'
}

export interface YedekYonetimi {
  ayar: YedekAyari
  yedekler: YedekKaydi[]
  kisiler: AliciAdayi[]
  /** Etkin hesapların e-posta alan adları */
  alan_adlari: string[]
}

export const EN_COK_ALICI = 20
export const EN_COK_SAAT = 4
export const BEKLEME_DK = { en_az: 1, en_cok: 240 }

/** Kutuya yazılan adresler: satır, virgül, noktalı virgül ya da boşlukla ayrılır; yinelenen bir kez sayılır. */
export function alicilariAyir(metin: string): string[] {
  return [...new Set(metin.toLowerCase().split(/[\s,;]+/).filter(Boolean))]
}

const ADRES = /^[^@\s,;<>"]+@[^@\s,;<>"]+\.[^@\s,;<>".]+$/

export const adresGecerli = (a: string): boolean => a.length <= 200 && ADRES.test(a)

/** Alan adı hiçbir etkin hesapta geçmeyen adresler: yedek müşteri verisi taşır, kaydetmeden önce sorulur. */
export function yabanciAdresler(alicilar: readonly string[], alanAdlari: readonly string[]): string[] {
  return alicilar.filter((a) => !alanAdlari.includes(a.slice(a.lastIndexOf('@') + 1)))
}

// ---------------------------------------------------------------------------
// Ayar formu
// ---------------------------------------------------------------------------

/** Formun ekrandaki hali: alıcılar iki yerden gelir (işaretlenen hesaplar + kutuya yazılan adresler) */
export interface AyarFormu {
  saatler: string[]
  gunler: number[]
  beklemeDk: string
  ses: boolean
  uyariRolleri: string[]
  hatirlatmaEposta: boolean
  secilenHesaplar: string[]
  digerAdresler: string
}

/** Kaydedilecek ayar (api/admin/gunluk-ayar) */
export type YazilacakAyar = Omit<YedekAyari, 'updated_at' | 'updated_by'>

export type AyarHatalari = Partial<Record<'saatler' | 'gunler' | 'bekleme' | 'alicilar', string>>

export function ayariForma(ayar: YedekAyari, kisiler: readonly AliciAdayi[]): AyarFormu {
  const hesaplar = new Set(kisiler.map((k) => k.eposta))
  return {
    saatler: ayar.saatler,
    gunler: ayar.gunler,
    beklemeDk: String(ayar.bekleme_dk),
    ses: ayar.ses,
    uyariRolleri: ayar.uyari_rolleri,
    hatirlatmaEposta: ayar.hatirlatma_eposta,
    secilenHesaplar: ayar.alicilar.filter((a) => hesaplar.has(a)),
    digerAdresler: ayar.alicilar.filter((a) => !hesaplar.has(a)).join('\n'),
  }
}

const tekSirali = <T extends string | number>(dizi: readonly T[]): T[] => [...new Set(dizi)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

/** Formu kaydedilecek ayara çevirir; `hatalar` boş değilse kaydedilemez. */
export function formuAyara(f: AyarFormu): { ayar: YazilacakAyar; hatalar: AyarHatalari } {
  const bekleme = /^\d{1,3}$/.test(f.beklemeDk.trim()) ? Number(f.beklemeDk) : NaN
  const ayar: YazilacakAyar = {
    saatler: tekSirali(f.saatler),
    gunler: tekSirali(f.gunler),
    bekleme_dk: bekleme,
    ses: f.ses,
    uyari_rolleri: tekSirali(f.uyariRolleri),
    hatirlatma_eposta: f.hatirlatmaEposta,
    alicilar: tekSirali([...f.secilenHesaplar, ...alicilariAyir(f.digerAdresler)]),
  }
  const hatalar: AyarHatalari = {}
  if (f.saatler.length === 0) hatalar.saatler = 'En az bir saat gerekir.'
  else if (!f.saatler.every((s) => SAAT_BICIMI.test(s))) hatalar.saatler = 'Boş bırakılan saati doldurun ya da kaldırın.'
  else if (ayar.saatler.length < f.saatler.length) hatalar.saatler = 'Aynı saat iki kez yazılmış.'
  if (f.gunler.length === 0) hatalar.gunler = 'En az bir gün seçin.'
  if (!(bekleme >= BEKLEME_DK.en_az && bekleme <= BEKLEME_DK.en_cok)) hatalar.bekleme = `${BEKLEME_DK.en_az} ile ${BEKLEME_DK.en_cok} dakika arasında bir sayı yazın.`
  const bozuk = ayar.alicilar.filter((a) => !adresGecerli(a))
  if (bozuk.length > 0) hatalar.alicilar = `E-posta adresi olarak okunamadı: ${bozuk.join(', ')}`
  else if (ayar.alicilar.length > EN_COK_ALICI) hatalar.alicilar = `En çok ${EN_COK_ALICI} alıcı olabilir (şu an ${ayar.alicilar.length}).`
  return { ayar, hatalar }
}

/** Formda kayıtlı ayardan farklı bir şey var mı? (yazımdaki sıra ve yineleme fark sayılmaz) */
export function formDegisti(f: AyarFormu, kayitli: AyarFormu): boolean {
  return JSON.stringify(formuAyara(f).ayar) !== JSON.stringify(formuAyara(kayitli).ayar)
}

const sirala = (parcalar: readonly string[]): string => (parcalar.length < 2 ? (parcalar[0] ?? '') : `${parcalar.slice(0, -1).join(', ')} ve ${parcalar[parcalar.length - 1]}`)

/** 'her gün 12:00 ve 18:30', 'hafta içi 12:00': saat kutusu tarayıcının diline göre AM/PM gösterebilir, bu satır 24 saatliktir. */
export function duzenYazisi(ayar: Pick<YazilacakAyar, 'saatler' | 'gunler'>): string {
  const g = ayar.gunler.join('')
  const gunler = g === '1234567' ? 'her gün' : g === '12345' ? 'hafta içi' : g === '67' ? 'hafta sonu' : sirala(ayar.gunler.map((x) => GUN_ADLARI[x - 1]))
  return `${gunler} ${sirala(ayar.saatler)}`
}

// ---------------------------------------------------------------------------
// "Son yedekler" listesi ve gönderim durumu
// ---------------------------------------------------------------------------

/** Dosya adının başı → ekrandaki kısa ad (adlar: topla.ts) */
const DOSYA_ADLARI: readonly [string, string][] = [
  ['gelen-odemeler', 'Gelen ödemeler'],
  ['vadeli-bakiyeler', 'Vadeli bakiyeler'],
  ['tam-veri', 'Tam veri'],
]

export const dosyaKisaAdi = (ad: string): string => DOSYA_ADLARI.find(([bas]) => ad.startsWith(bas + '_'))?.[1] ?? ad

export const boyutYazisi = (bayt: number): string =>
  bayt < 1024 * 1024 ? `${Math.max(1, Math.round(bayt / 1024))} KB` : `${(bayt / 1024 / 1024).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} MB`

export function yedekRozeti(y: Pick<YedekKaydi, 'durum' | 'basladi'>, simdi: number): { ad: string; ton: 'green' | 'gray' | 'red' | 'blue' } {
  switch (y.durum) {
    case 'gonderildi':
      return { ad: 'Gönderildi', ton: 'green' }
    case 'saklandi':
      return { ad: 'Yalnız saklandı', ton: 'gray' }
    case 'hata':
      return { ad: 'Tamamlanamadı', ton: 'red' }
    default:
      return simdi - Date.parse(y.basladi) > TAKILMA_DK * 60_000 ? { ad: 'Yarıda kaldı', ton: 'red' } : { ad: 'Alınıyor', ton: 'blue' }
  }
}

/** Sunucudaki ayarların durumu (değerleri değil, yalnız tanımlı olup olmadıkları) */
export interface GonderimHazirligi {
  zamanlayici: boolean
  epostaAnahtari: boolean
  gonderen: string | null
}

/** Yedeğin kendiliğinden alınıp gitmesini engelleyen eksikler; hiç yoksa boş dizi. */
export function eksikler(h: GonderimHazirligi, aliciSayisi: number): string[] {
  const liste: string[] = []
  if (!h.zamanlayici) liste.push('Zamanlayıcının anahtarı (CRON_SECRET) tanımlı değil: yedek saati gelince kendiliğinden alınmaz.')
  const eposta = [!h.epostaAnahtari && 'RESEND_API_KEY', !h.gonderen && 'YEDEK_GONDEREN'].filter(Boolean)
  if (eposta.length > 0) liste.push(`E-posta gönderimi kurulmadı (${eposta.join(', ')} tanımlı değil): yedek alınır ama yalnız sunucuda saklanır.`)
  if (aliciSayisi === 0) liste.push('Alıcı seçilmedi: yedek alınır ama kimseye gönderilmez.')
  return liste
}
