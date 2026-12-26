import { borclarAcilisAdresi, type BorclarAcilisi } from '@/lib/borclar/adres'
import { trDate } from '@/lib/format'
import { eurTam, gunFarki } from '@/lib/takvim'

// PANO — "Acil takip": hangi firma, hangi nedenle ve hangi sırayla öne çıkar.
// SAF modül (sunucu + tarayıcı + test): üyelik, sıra, rozet, eşik, ilk N ve 12 satır sınırı YALNIZ
// buradadır. Veritabanı (0013: rpc_pano_ozeti → acil, rpc_takvim) firma başına ham tutarı verir.
//
// DÖRT ÖLÇÜT (tutarlar Konsinye + Peşin birlikte, kuruş)
//   En yüksek gecikmiş   : gecikmiş borç                    — en çoktan aza, ilk N
//   Gecikme yükü         : Σ (kalan × gecikme günü)         — en çoktan aza, ilk N
//   Ödemesiz             : gecikmiş borcu var, son ödeme yok ya da en az `odemesizGun` gün önce — hepsi
//   Bu hafta yüksek vade : bugün dahil 7 günde vadesi gelen — en çoktan aza, ilk N
//
// ALT SINIR: ölçütün tutarı `altSinirKurus`un altındaysa firma o ölçüte GİRMEZ (dört ölçütün
// dördünde de). Böylece aylardır duran 3 €'luk kalıntı listeyi doldurmaz.
//
// GECİKME YÜKÜ neden "en eski gecikme" değil: gün sayısı tek başına tutarı görmez. 20.000 € × 40 gün
// = 800.000; 3 € × 250 gün = 750. Ekranda okunur hâli ortalama gecikmedir (yük ÷ gecikmiş tutar).
//
// Yeni bir ölçüt eklemek (ör. "sözü tutulmayan") : AcilOlcut birleşimine eklenir, aşağıdaki OLCUTLER
// tablosuna bir satır yazılır; TypeScript eksik kalan etiket ve bağlantıyı gösterir.

// ---------------------------------------------------------------------------
// Ayar: app_settings.pano_acil → {"n": 5, "odemesiz_gun": 30, "alt_sinir_eur": 1000}
// ---------------------------------------------------------------------------
export interface AcilAyar {
  /** kesimli ölçütlerde kaç firma alınır */
  n: number
  /** son ödeme en az bu kadar gün önceyse firma "ödemesiz"dir */
  odemesizGun: number
  /** ölçüte girmek için gereken en az tutar (kuruş); 0 = sınır yok */
  altSinirKurus: number
}

export const VARSAYILAN_ACIL_AYAR: AcilAyar = { n: 5, odemesizGun: 30, altSinirKurus: 100_000 }

const tamSayi = (v: unknown, enAz: number, enCok: number): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= enAz && v <= enCok ? v : null

/**
 * Ayar kaydını okur. Alanlar BAĞIMSIZDIR: eksik, tam sayı olmayan ya da aralık dışındaki alan
 * varsayılana döner, diğerleri korunur (yaklaştırma yok, "5" gibi yazıyla girilmiş sayı geçersizdir).
 * Kayıt yoksa ya da bir nesne değilse hepsi varsayılandır. `alt_sinir_eur` tam avrodur.
 */
export function acilAyarOku(ham: unknown): AcilAyar {
  const k = typeof ham === 'object' && ham !== null ? (ham as Record<string, unknown>) : {}
  const altSinirEur = tamSayi(k.alt_sinir_eur, 0, 1_000_000)
  return {
    n: tamSayi(k.n, 1, 50) ?? VARSAYILAN_ACIL_AYAR.n,
    odemesizGun: tamSayi(k.odemesiz_gun, 1, 365) ?? VARSAYILAN_ACIL_AYAR.odemesizGun,
    altSinirKurus: altSinirEur === null ? VARSAYILAN_ACIL_AYAR.altSinirKurus : altSinirEur * 100,
  }
}

// ---------------------------------------------------------------------------
// Ölçütler
// ---------------------------------------------------------------------------
export type AcilOlcut = 'yuksek' | 'yuk' | 'odemesiz' | 'hafta'
export type AcilGorunum = 'tumu' | AcilOlcut

/** Düğme ve rozet sırası */
const OLCUT_SIRASI: readonly AcilOlcut[] = ['yuksek', 'yuk', 'odemesiz', 'hafta']
export const ACIL_GORUNUMLER: readonly AcilGorunum[] = ['tumu', ...OLCUT_SIRASI]

export const ACIL_ETIKET: Record<AcilGorunum, string> = {
  tumu: 'Tümü',
  yuksek: 'En yüksek gecikmiş',
  yuk: 'Gecikme yükü',
  odemesiz: 'Ödemesiz',
  hafta: 'Bu hafta yüksek vade',
}

/** Satırdaki rozetin yazısı (dar yer: "Bu hafta") */
export const ACIL_ROZET: Record<AcilOlcut, string> = {
  yuksek: ACIL_ETIKET.yuksek,
  yuk: ACIL_ETIKET.yuk,
  odemesiz: ACIL_ETIKET.odemesiz,
  hafta: 'Bu hafta',
}

/** Bir görünümde en çok bu kadar satır çizilir; gerisi Borçlar'da */
export const ACIL_SATIR_SINIRI = 12

/** Ölçütlerin okuduğu alanlar */
export interface AcilGirdi {
  kod: string
  /** vadesi geçmiş kalan (kuruş): vade < bugün VE kalan > 0 */
  gecikmis: number
  /** Σ kalan × gecikme günü (kuruş × gün) */
  gecikme_yuku: number
  /** bugün dahil 7 günde vadesi gelen kalan (kuruş) */
  gun7: number
  /** firmanın borcuna işlenmiş son ödemenin günü (Türkiye); yoksa null */
  son_odeme: string | null
}

/**
 * Üyeliğin ve sıranın baktığı gecikmiş tutar. Bekleyen tahsilat gibi bir düşüm eklenecekse
 * YALNIZ burada eklenir. (Ortalama gecikme bunu kullanmaz: böleni satırın brüt gecikmişidir.)
 */
export function siralamaTutari(s: Pick<AcilGirdi, 'gecikmis'>): number {
  return s.gecikmis
}

/** Alt sınır 0 iken de borcu olmayan firma girmez */
const yeterli = (tutar: number, ayar: AcilAyar): boolean => tutar > 0 && tutar >= ayar.altSinirKurus

/** Son ödemeden bugüne geçen gün; ödeme yoksa ya da tarihi bugünden sonraysa null */
export function odemesizGun(sonOdeme: string | null, bugun: string): number | null {
  if (sonOdeme === null || sonOdeme > bugun) return null
  return gunFarki(sonOdeme, bugun)
}

/**
 * "Ödemesiz" kuralı — Pano ve Borçlar'daki "Ödemesiz" kutusu aynı işlevi çağırır.
 * Tam `odemesizGun` gün önceki ödeme ödemesiz sayılır (30 gün: evet, 29 gün: hayır).
 * İleri tarihli ödeme (elle hatalı girilmiş gün) "ödeme var" sayılır.
 */
export function odemesizMi(s: Pick<AcilGirdi, 'gecikmis' | 'son_odeme'>, bugun: string, ayar: AcilAyar): boolean {
  if (!yeterli(siralamaTutari(s), ayar)) return false
  if (s.son_odeme === null) return true
  const gun = odemesizGun(s.son_odeme, bugun)
  return gun !== null && gun >= ayar.odemesizGun
}

/**
 * Borçlar satırları için aynı kural (`firmalariSuz`ün üçüncü değişkeni). Satırda `son_odeme`
 * 0013 göçüyle gelir; alan yoksa çağıran bu süzgeci hiç kurmamalıdır (bkz. TakvimSayfasi).
 */
export function borclarOdemesizKosulu(bugun: string, ayar: AcilAyar): (f: { gecikmis: number; son_odeme?: string | null }) => boolean {
  return (f) => odemesizMi({ gecikmis: f.gecikmis, son_odeme: f.son_odeme ?? null }, bugun, ayar)
}

/** Ortalama gecikme (gün) = gecikme yükü ÷ gecikmiş tutar, en yakın güne; gecikmişi yoksa null */
export function ortalamaGun(s: Pick<AcilGirdi, 'gecikmis' | 'gecikme_yuku'>): number | null {
  return s.gecikmis > 0 ? Math.round(s.gecikme_yuku / s.gecikmis) : null
}

type Sira = (a: AcilGirdi, b: AcilGirdi) => number

// Her sıra TAM sıradır (son anahtar firma kodu): aynı veriden her zaman aynı liste ve aynı kesim çıkar.
const azalan = (deger: (s: AcilGirdi) => number): Sira => (a, b) => deger(b) - deger(a)
const kodArtan: Sira = (a, b) => (a.kod < b.kod ? -1 : a.kod > b.kod ? 1 : 0)
/** En eski ödeme önce; hiç ödemesi olmayan en önce ('' bütün tarihlerden küçüktür) */
const sonOdemeArtan: Sira = (a, b) => {
  const x = a.son_odeme ?? ''
  const y = b.son_odeme ?? ''
  return x < y ? -1 : x > y ? 1 : 0
}
const sirayla =
  (...anahtarlar: Sira[]): Sira =>
  (a, b) => {
    for (const k of anahtarlar) {
      const f = k(a, b)
      if (f !== 0) return f
    }
    return 0
  }

const tutaraGore = azalan(siralamaTutari)
const yukeGore = azalan((s) => s.gecikme_yuku)
const haftayaGore = azalan((s) => s.gun7)

interface OlcutKurali {
  uye: (s: AcilGirdi, bugun: string, ayar: AcilAyar) => boolean
  sira: Sira
  /** true: yalnız ilk N firma */
  ilkN: boolean
}

const OLCUTLER: Record<AcilOlcut, OlcutKurali> = {
  yuksek: { uye: (s, _bugun, ayar) => yeterli(siralamaTutari(s), ayar), sira: sirayla(tutaraGore, yukeGore, kodArtan), ilkN: true },
  yuk: { uye: (s, _bugun, ayar) => yeterli(siralamaTutari(s), ayar), sira: sirayla(yukeGore, tutaraGore, kodArtan), ilkN: true },
  odemesiz: { uye: odemesizMi, sira: sirayla(tutaraGore, sonOdemeArtan, kodArtan), ilkN: false },
  hafta: { uye: (s, _bugun, ayar) => yeterli(s.gun7, ayar), sira: sirayla(haftayaGore, tutaraGore, kodArtan), ilkN: true },
}

/** "Tümü" sırası: en az bir ölçüte giren firmalar, gecikmiş tutara göre */
const TUMU_SIRASI: Sira = sirayla(tutaraGore, yukeGore, kodArtan)

/** Bir ölçütün üyeleri, o ölçütün sırasıyla (kesimli ölçütte ilk N) */
export function olcutUyeleri<T extends AcilGirdi>(satirlar: readonly T[], olcut: AcilOlcut, bugun: string, ayar: AcilAyar): T[] {
  const kural = OLCUTLER[olcut]
  const uyeler = satirlar.filter((s) => kural.uye(s, bugun, ayar)).sort(kural.sira)
  return kural.ilkN ? uyeler.slice(0, ayar.n) : uyeler
}

// ---------------------------------------------------------------------------
// Ekran modeli
// ---------------------------------------------------------------------------
export interface AcilModeli<T> {
  /** `toplam`: görünümün üye sayısı (düğmedeki sayı); `kimlikler`: çizilecek satırlar, sıralı, en çok 12 */
  gorunumler: Record<AcilGorunum, { toplam: number; kimlikler: string[] }>
  /** firma → üyesi olduğu ölçütler (sabit sırayla) */
  rozetler: Record<string, AcilOlcut[]>
  /** yalnız en az bir görünümde çizilen firmalar (tarayıcıya bunlar gider) */
  satirlar: Record<string, T>
}

/** Bütün görünümler tek seferde: düğmeler arası geçiş sunucuya gitmez. */
export function acilModeli<T extends AcilGirdi & { firm_id: string }>(satirlar: readonly T[], bugun: string, ayar: AcilAyar): AcilModeli<T> {
  const uyeler: Record<AcilOlcut, T[]> = {
    yuksek: olcutUyeleri(satirlar, 'yuksek', bugun, ayar),
    yuk: olcutUyeleri(satirlar, 'yuk', bugun, ayar),
    odemesiz: olcutUyeleri(satirlar, 'odemesiz', bugun, ayar),
    hafta: olcutUyeleri(satirlar, 'hafta', bugun, ayar),
  }
  const tumRozetler = new Map<string, AcilOlcut[]>()
  for (const olcut of OLCUT_SIRASI)
    for (const s of uyeler[olcut]) tumRozetler.set(s.firm_id, [...(tumRozetler.get(s.firm_id) ?? []), olcut])
  const tumu = satirlar.filter((s) => tumRozetler.has(s.firm_id)).sort(TUMU_SIRASI)

  const rozetler: Record<string, AcilOlcut[]> = {}
  const gorunenler: Record<string, T> = {}
  const gorunum = (liste: T[]): { toplam: number; kimlikler: string[] } => {
    const cizilen = liste.slice(0, ACIL_SATIR_SINIRI)
    for (const s of cizilen) {
      gorunenler[s.firm_id] = s
      rozetler[s.firm_id] = tumRozetler.get(s.firm_id) ?? []
    }
    return { toplam: liste.length, kimlikler: cizilen.map((s) => s.firm_id) }
  }
  return {
    gorunumler: {
      tumu: gorunum(tumu),
      yuksek: gorunum(uyeler.yuksek),
      yuk: gorunum(uyeler.yuk),
      odemesiz: gorunum(uyeler.odemesiz),
      hafta: gorunum(uyeler.hafta),
    },
    rozetler,
    satirlar: gorunenler,
  }
}

/**
 * Bölümün durumu.
 *   goc       : 0013 göçü uygulanmamış (yanıtta `acil` anahtarı YOK) — yönetim rollerine kısa not
 *   atanmamis : pazarlamacıya atanmış firma yok
 *   bos       : hiçbir firma hiçbir ölçüte girmiyor
 *   liste     : tablo
 */
export type AcilDurumu = 'goc' | 'atanmamis' | 'bos' | 'liste'

export function acilDurumu(acil: { gorunen_firma: number } | undefined, rol: string, uyeVar: boolean): AcilDurumu {
  if (acil === undefined) return 'goc'
  if (rol === 'pazarlamaci' && acil.gorunen_firma === 0) return 'atanmamis'
  return uyeVar ? 'liste' : 'bos'
}

/**
 * "Tümünü Borçlar'da gör": Borçlar aynı birincil sıra ve süzgeçle açılır (bkz. borclarAcilisiOku).
 * Borçlar bir ÜST KÜME gösterir (alt sınır ve ilk N yalnız burada); yalnız "Ödemesiz"de iki ekranın
 * firma sayısı aynıdır. Adreste taraf / kategori yoktur: tutarlar iki taraf birliktedir.
 */
const BORCLAR_ACILISI: Record<AcilGorunum, BorclarAcilisi> = {
  tumu: { sirala: 'gecikmis' },
  yuksek: { sirala: 'gecikmis', gecikmis: true },
  yuk: { sirala: 'yuk', gecikmis: true },
  odemesiz: { sirala: 'gecikmis', gecikmis: true, odemesiz: true },
  hafta: { sirala: 'gun7' },
}

export function acilBorclarBaglantisi(gorunum: AcilGorunum): string {
  return borclarAcilisAdresi(BORCLAR_ACILISI[gorunum])
}

// ---------------------------------------------------------------------------
// Yazılar
// ---------------------------------------------------------------------------

/** Seçili görünümün tek satırlık açıklaması (ekranda ve yazdırmada); eşikler ayardan */
export function acilAciklama(gorunum: AcilGorunum, ayar: AcilAyar): string {
  const metin: Record<AcilGorunum, string> = {
    tumu: 'Ölçütlerden en az birine giren firmalar, gecikmiş borca göre',
    yuksek: `Gecikmiş borcu en yüksek ${ayar.n} firma`,
    yuk: `Gecikmiş tutar × gecikme günü toplamı en yüksek ${ayar.n} firma`,
    odemesiz: `Gecikmiş borcu olup son ${ayar.odemesizGun} günde tahsilatı olmayan firmalar`,
    hafta: `Bugün dahil 7 günde vadesi gelen tutarı en yüksek ${ayar.n} firma`,
  }
  const sinir = ayar.altSinirKurus > 0 ? ` · ${eurTam(ayar.altSinirKurus)} altı sayılmaz` : ''
  return metin[gorunum] + sinir
}

/** "Son ödeme" hücresinin ikinci satırı: "bugün", "12 gün önce"; ileri tarihte ve ödeme yokken '' */
export function sonOdemeYasi(sonOdeme: string | null, bugun: string): string {
  const gun = odemesizGun(sonOdeme, bugun)
  return gun === null ? '' : gun === 0 ? 'bugün' : `${gun} gün önce`
}

/** "Ortalama gecikme" hücresinin ipucu: "En eski vade 12.03.2026 (290 gün)"; gecikmişi yoksa '' */
export function enEskiVadeYazisi(enEski: string | null, bugun: string): string {
  return enEski === null ? '' : `En eski vade ${trDate(enEski)} (${gunFarki(enEski, bugun)} gün)`
}

/** Listenin yerine geçen tek cümle ('goc' durumunun yazısı sayfadadır) */
export const ACIL_BOS_YAZISI: Record<'atanmamis' | 'bos', string> = {
  atanmamis: 'Size atanmış firma yok.',
  bos: 'Acil takip gerektiren firma yok.',
}

/** Satır sınırı aşıldıysa "12 / 62 firma gösteriliyor", yoksa null */
export function satirSayisiYazisi(gorunum: { toplam: number; kimlikler: readonly string[] }): string | null {
  return gorunum.toplam > gorunum.kimlikler.length ? `${gorunum.kimlikler.length} / ${gorunum.toplam} firma gösteriliyor` : null
}

/** Veriler eskiyse bölüm başlığındaki uyarı; `gun` = son ödeme kaydının yaşı (kayıt yoksa null) */
export function acilVeriUyarisi(veriEski: { gun: number | null } | null): string | null {
  if (!veriEski) return null
  return veriEski.gun === null ? 'Veriler güncel olmayabilir' : `Veriler güncel olmayabilir: son ödeme kaydı ${veriEski.gun} gün önce`
}
