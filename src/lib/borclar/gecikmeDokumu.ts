import { ayAraligi, gunEkle, gunFarki, type HucreDurumu } from '@/lib/takvim'
import { TARAF_ADI, type BorcTarafi } from './adres'

// Borç ayrıntısı — SAF model (sunucu + tarayıcı + test).
//   * Gecikme dökümü: rpc_gecikme_dokumu satırlarını ay → firma ağacına katlar.
//   * Kalem listesi: rpc_taksit_kalemleri satırlarının gecikme günü ve durumu.
//   * İstek hatası: pencerenin veri isteği başarısız olunca gösterilecek ileti.
// Gecikmiş tanımı her yerde tektir: vade < bugün VE kalan > 0 (bugün = Türkiye günü).
// Tutarlar tam kuruştur; burada yalnız toplama yapılır.

// ---------------------------------------------------------------------------
// Kapsam: hangi borçlara bakılıyor (adres parametreleri ve RPC argümanları)
// ---------------------------------------------------------------------------
export interface DokumKapsami {
  /** sayfanın "bugün"ü — rakam ile döküm aynı güne baksın diye birlikte taşınır */
  bugun: string
  /** null = iki taraf */
  taraf: BorcTarafi | null
  /** null ya da boş = bütün kategoriler */
  kategoriler: string[] | null
  /** null = bütün firmalar */
  firmId: string | null
  /** vade aralığı, uçlar dahil; null = sınırsız */
  vadeBas: string | null
  vadeSon: string | null
}

/** Kapsamın adres sorgusu (GET /api/borclar/gecikme ve /api/borclar/kalemler). */
export function kapsamSorgusu(k: DokumKapsami, ek: { yalnizGecikmis?: boolean } = {}): string {
  const q = new URLSearchParams()
  q.set('bugun', k.bugun)
  if (k.taraf) q.set('taraf', k.taraf)
  for (const kod of k.kategoriler ?? []) q.append('kategori', kod)
  if (k.firmId) q.set('firma', k.firmId)
  if (k.vadeBas) q.set('vadeBas', k.vadeBas)
  if (k.vadeSon) q.set('vadeSon', k.vadeSon)
  if (ek.yalnizGecikmis) q.set('gecikmis', '1')
  return q.toString()
}

/** İki aralığın kesişimi (uçlar dahil; null = sınırsız). Kesişim boşsa null. */
export function aralikKesisimi(
  a: { bas: string | null; son: string | null },
  b: { bas: string | null; son: string | null },
): { bas: string | null; son: string | null } | null {
  const bas = a.bas && b.bas ? (a.bas > b.bas ? a.bas : b.bas) : (a.bas ?? b.bas)
  const son = a.son && b.son ? (a.son < b.son ? a.son : b.son) : (a.son ?? b.son)
  if (bas && son && bas > son) return null
  return { bas, son }
}

/** Yaşlandırma dilimlerinin vade aralığı — rpc_takvim'deki dilimlerle aynı sınırlar. */
export type YasDilimi = 'yas_1_30' | 'yas_31_60' | 'yas_61_90' | 'yas_90p'

export function yasAraligi(dilim: YasDilimi, bugun: string): { bas: string | null; son: string } {
  switch (dilim) {
    case 'yas_1_30':
      return { bas: gunEkle(bugun, -30), son: gunEkle(bugun, -1) }
    case 'yas_31_60':
      return { bas: gunEkle(bugun, -60), son: gunEkle(bugun, -31) }
    case 'yas_61_90':
      return { bas: gunEkle(bugun, -90), son: gunEkle(bugun, -61) }
    case 'yas_90p':
      return { bas: null, son: gunEkle(bugun, -91) }
  }
}

// ---------------------------------------------------------------------------
// Gecikme dökümü
// ---------------------------------------------------------------------------
export interface GecikmeFirmasi {
  id: string
  kod: string
  ad: string
  sorumlu: string | null
}

/** [firma_sırası, 'YYYY-MM', taraf, gecikmiş tutar, taksit sayısı, en eski vade] */
export type GecikmeSatiri = [number, string, BorcTarafi, number, number, string]

export interface GecikmeVerisi {
  run_id: string | null
  /** satırların toplamı (kuruş) */
  toplam: number
  adet: number
  firmalar: GecikmeFirmasi[]
  satirlar: GecikmeSatiri[]
}

interface DokumToplami {
  /** gecikmiş tutar (kuruş) */
  tutar: number
  /** taksit sayısı */
  adet: number
  /** en eski vade (ISO) */
  enEski: string
  /** tutarın Konsinye (vadeli) ve Peşin tarafı */
  vadeli: number
  pesin: number
}

export interface DokumFirmasi extends DokumToplami {
  firm_id: string
  kod: string
  ad: string
}

export interface DokumAyi extends DokumToplami {
  /** 'YYYY-MM' */
  ay: string
  /** o ayın firmaları — tutara göre çoktan aza */
  firmalar: DokumFirmasi[]
}

export interface GecikmeDokumu {
  /** vade ayları — eskiden yeniye */
  aylar: DokumAyi[]
  tutar: number
  adet: number
  vadeli: number
  pesin: number
  enEski: string | null
  firmaSayisi: number
}

function ekle(t: DokumToplami, taraf: BorcTarafi, tutar: number, adet: number, enEski: string) {
  t.tutar += tutar
  t.adet += adet
  if (taraf === 'PESIN') t.pesin += tutar
  else t.vadeli += tutar
  if (t.enEski === '' || enEski < t.enEski) t.enEski = enEski
}

const bos = (): DokumToplami => ({ tutar: 0, adet: 0, enEski: '', vadeli: 0, pesin: 0 })

/**
 * Satırları ay → firma ağacına katlar. `gorunen` verilirse yalnız o firmalar sayılır
 * (tablodaki arama / sorumlu süzgeci): toplam, tabloda tıklanan rakamla aynı olur.
 */
export function gecikmeDokumuKur(veri: GecikmeVerisi, gorunen?: ReadonlySet<string> | null): GecikmeDokumu {
  const aylar = new Map<string, { toplam: DokumToplami; firmalar: Map<string, DokumFirmasi> }>()
  const genel = bos()
  const firmalar = new Set<string>()

  for (const [sira, ay, taraf, tutar, adet, enEski] of veri.satirlar) {
    const firma = veri.firmalar[sira]
    if (!firma || (gorunen && !gorunen.has(firma.id))) continue
    let a = aylar.get(ay)
    if (!a) aylar.set(ay, (a = { toplam: bos(), firmalar: new Map() }))
    let f = a.firmalar.get(firma.id)
    if (!f) a.firmalar.set(firma.id, (f = { firm_id: firma.id, kod: firma.kod, ad: firma.ad, ...bos() }))
    ekle(f, taraf, tutar, adet, enEski)
    ekle(a.toplam, taraf, tutar, adet, enEski)
    ekle(genel, taraf, tutar, adet, enEski)
    firmalar.add(firma.id)
  }

  return {
    aylar: Array.from(aylar.entries())
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([ay, a]) => ({
        ay,
        ...a.toplam,
        firmalar: Array.from(a.firmalar.values()).sort((x, y) => y.tutar - x.tutar || (x.kod < y.kod ? -1 : x.kod > y.kod ? 1 : 0)),
      })),
    tutar: genel.tutar,
    adet: genel.adet,
    vadeli: genel.vadeli,
    pesin: genel.pesin,
    enEski: genel.enEski || null,
    firmaSayisi: firmalar.size,
  }
}

/** Bir döküm satırının (ay ya da toplam) Konsinye / Peşin yazısı */
export type TarafYazisi =
  | { tur: 'iki'; vadeli: number; pesin: number }
  | {
      /** gecikmiş tutarın tamamı tek taraftadır */
      tur: 'tek'
      taraf: BorcTarafi
      /** ekrana yazılan söz: "tamamı Konsinye" / "tamamı Peşin" */
      metin: string
    }

/**
 * Döküm satırında (ay, toplam) tarafın nasıl yazılacağı.
 *   * Döküm tek tarafa bakıyorsa (`istekTarafi` dolu) yazılmaz: taraf pencerenin başlığındadır.
 *   * İki taraf birlikte açıldıysa HER satırda yazar: iki tarafta da gecikmiş varsa iki tutar
 *     ("Konsinye … · Peşin …"), yalnız birinde varsa o tarafın adı ("tamamı Peşin").
 */
export function tarafKirilimi(istekTarafi: BorcTarafi | null, satir: { vadeli: number; pesin: number }): TarafYazisi | null {
  if (istekTarafi !== null) return null
  if (satir.vadeli > 0 && satir.pesin > 0) return { tur: 'iki', vadeli: satir.vadeli, pesin: satir.pesin }
  const taraf: BorcTarafi | null = satir.vadeli > 0 ? 'VADELI' : satir.pesin > 0 ? 'PESIN' : null
  return taraf ? { tur: 'tek', taraf, metin: `tamamı ${TARAF_ADI[taraf]}` } : null
}

/** `tarafKirilimiMetni` yazısında iki tarafın arasındaki ayraç (yazıyı parçalayan da bunu kullanır) */
export const KIRILIM_AYRACI = ' · '

/**
 * `tarafKirilimi` sonucunun düz yazısı: "Konsinye 1.234,00 € · Peşin 56,00 €" ya da
 * "tamamı Peşin"; kırılım yoksa boş metin. İki tarafı birlikte sayan rakamların altındaki satır
 * bununla yazılır (Pano kartları, Firmalar listesi, firma kartı, PDF kutuları) ki kural ve söz
 * her yerde aynı olsun. Tutar biçimi çağırandan gelir (ekranda `eur`, PDF'te `para`).
 *
 * Borçlar sayfasının kutuları bunu KULLANMAZ: oradaki alt satırda her taraf ayrı bir öğedir
 * (gecikmiş kutularında o tarafın dökümünü açan düğme) ve satır, görünümde iki tarafın da
 * satırı varken iki tarafı da yazar ("Konsinye … Peşin 0,00 €"). Kuralı: lib/borclar/ekran.ts
 * → kutuKirilimi.
 */
export function tarafKirilimiMetni(kirilim: TarafYazisi | null, para: (kurus: number) => string): string {
  if (!kirilim) return ''
  if (kirilim.tur === 'tek') return kirilim.metin
  return `${TARAF_ADI.VADELI} ${para(kirilim.vadeli)}${KIRILIM_AYRACI}${TARAF_ADI.PESIN} ${para(kirilim.pesin)}`
}

/**
 * `tarafKirilimiMetni` yazısının ALT ALTA yazılacak satırları — tek satırın sığmadığı dar yerler
 * için (Firmalar tablosunun hücresi, PDF kutuları): iki taraflı yazı taraf başına bir satıra
 * bölünür ("Konsinye 1.234,00 €", "Peşin 56,00 €"; aradaki ayraç düşer), tek taraflı yazı
 * ("tamamı Peşin") tek satırdır, boş yazı satır vermez. Söz değişmez; yalnız yerleşim.
 */
export function kirilimSatirlari(metin: string): string[] {
  return metin ? metin.split(KIRILIM_AYRACI) : []
}

/** Bir ay satırının kalem isteğindeki vade aralığı: ayın kendisi ∩ dökümün aralığı. */
export function ayinVadeAraligi(ay: string, kapsam: Pick<DokumKapsami, 'vadeBas' | 'vadeSon'>): { bas: string; son: string } {
  const a = ayAraligi(ay)
  const k = aralikKesisimi(a, { bas: kapsam.vadeBas, son: kapsam.vadeSon })
  return { bas: k?.bas ?? a.bas, son: k?.son ?? a.son }
}

// ---------------------------------------------------------------------------
// Kalemler
// ---------------------------------------------------------------------------
export interface TaksitKalemi {
  invoice_id: string
  seq: number
  fis_no: string
  irsaliye_tarihi: string
  vade: string
  taraf: BorcTarafi
  kategori: string
  borc: number
  odeme: number
  kalan: number
  /** vade tarihi girilmemiş (irsaliye tarihi kullanıldı) */
  tarihsiz: boolean
}

export interface KalemToplami {
  adet: number
  borc: number
  odeme: number
  kalan: number
  gecikmis: number
}

export interface KalemVerisi {
  run_id: string | null
  /** görünmüyorsa (yok ya da yetki dışı) null */
  firma: { id: string; kod: string; ad: string } | null
  /** süzgece uyan TÜM kalemlerin toplamı (satır sınırından bağımsız) */
  toplam: KalemToplami
  sinir: number
  /** kalem sayısı sınırı aştı: liste eksik, toplam tam */
  kesildi: boolean
  kalemler: TaksitKalemi[]
}

/** Gecikme günü: vadesi geçmiş ve kalanı olan kalem için bugün − vade; değilse 0. */
export function gecikmeGunu(k: Pick<TaksitKalemi, 'vade' | 'kalan'>, bugun: string): number {
  return k.kalan > 0 && k.vade < bugun ? gunFarki(k.vade, bugun) : 0
}

/** Kalemin bugüne göre durumu — takvim hücreleriyle aynı dört durum ve aynı sınırlar. */
export function kalemDurumu(k: Pick<TaksitKalemi, 'vade' | 'kalan'>, bugun: string): HucreDurumu {
  if (k.kalan <= 0) return 'odendi'
  if (k.vade < bugun) return 'gecikti'
  return k.vade <= gunEkle(bugun, 6) ? 'yakin' : 'ileri'
}

/** Listelenen kalemlerin toplamı (satır sınırı aşılmadıysa sunucunun `toplam`ına eşittir). */
export function kalemToplami(kalemler: readonly TaksitKalemi[], bugun: string): KalemToplami {
  const t: KalemToplami = { adet: 0, borc: 0, odeme: 0, kalan: 0, gecikmis: 0 }
  for (const k of kalemler) {
    t.adet += 1
    t.borc += k.borc
    t.odeme += k.odeme
    t.kalan += k.kalan
    if (k.kalan > 0 && k.vade < bugun) t.gecikmis += k.kalan
  }
  return t
}

/**
 * Gecikme gününün ekrandaki yazısı — TEK kaynak (kalem tablosu, dar ekran kartları, "en eski
 * vade" satırları). "1 yıl 3 ay" yerine sade gün sayısı; gecikme yoksa (0 ya da eksi) boş.
 *   * 'kisa': "12 gün"             — "Gecikme" sütununda ve "en eski vade"nin yanında
 *   * 'uzun': "12 gündür gecikmiş" — yanında başlık olmayan yerde (dar ekran kartı)
 */
export function gecikmeMetni(gun: number, bicim: 'kisa' | 'uzun' = 'kisa'): string {
  if (!(gun > 0)) return ''
  return bicim === 'uzun' ? `${gun} gündür gecikmiş` : `${gun} gün`
}

// ---------------------------------------------------------------------------
// İstek hatası: pencerede hangi ileti gösterilir
// ---------------------------------------------------------------------------
/** Sunucuya ulaşılamadığında uygulamanın her yerde gösterdiği cümle (lib/istek.ts, lib/indir.ts ile aynı). */
export const SUNUCUYA_ULASILAMADI = 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.'

/**
 * Sunucu YANIT VERDİ ama hata döndü. İletisi kullanıcıya aynen gösterilir: sunucunun kendi
 * (Türkçe) iletisi; yanıtta ileti yoksa genel "veri alınamadı".
 */
export class SunucuHatasi extends Error {}

/** Ucun yanıtını okur: başarılıysa veri, değilse SunucuHatasi. */
export async function yanitOku<T>(yanit: Pick<Response, 'ok' | 'json'>): Promise<T> {
  if (yanit.ok) return (await yanit.json()) as T
  const govde = (await yanit.json().catch(() => null)) as { error?: unknown } | null
  throw new SunucuHatasi(typeof govde?.error === 'string' && govde.error ? govde.error : 'Veri alınamadı. Lütfen tekrar deneyin.')
}

/**
 * Başarısız isteğin ekrandaki iletisi. Yalnız SunucuHatasi'nın iletisi gösterilir. Başka her
 * hata sunucuya ulaşılamadığı anlamına gelir (bağlantı yok, yanıt yarıda kesildi, araya giren
 * bir ağ sayfası JSON yerine başka bir şey döndürdü): tarayıcının kendi İngilizce hata metni
 * ("Failed to fetch", "Load failed" …) ekrana yazılmaz.
 */
export function istekHatasiIletisi(hata: unknown): string {
  return hata instanceof SunucuHatasi ? hata.message : SUNUCUYA_ULASILAMADI
}
