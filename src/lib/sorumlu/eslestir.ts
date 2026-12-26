import type { KaynakSatiri } from './liste'
import { adAnahtari, kodAnahtari, sozcukler, unvanGovdesi, unvanSozcukleri } from './metin'
import type { TakmaAdlar } from './takmaAd'

// SORUMLU LİSTESİ — eşleştirme kuralları ve önizleme. SAF modül (tarayıcı + test).
//
// FİRMA, sırayla (ilk tutan geçerlidir):
//   1. kod        : '34 T01'. Türkçe harf anlamlıdır; yalnız harfi değişince uyan kod SORULUR
//   2. dosya      : firma_eslestirme.json (kısa ad → cari kodu). Dosyadaki kod sistemde yoksa ya da
//                   dosyada aynı ad iki kodla geçiyorsa SORULUR: yazıdan bulunan firma kesin sayılmaz
//   3. tam ad     : harf katlamalı eşitlik
//   4. unvan      : yazılan her sözcüğün karşılığı var, unvanın kalanı yalnız LTD / SAN / TİC gibi
//                   ekler; aynı sözcükle başlayan başka firma yok
//   5. kısa ad    : sözcükler unvanın BAŞINDAN sırayla geçiyor ve en iyi uyan tek firma = ÖNERİ;
//                   kullanıcı "kontrol ettim" demeden atanmaz, daha zayıf uyanlar da gösterilir
//   6. birden çok aday, yalnız unvanın içinde geçen ad ya da karşılığı olmayan ek ('ÖZ-SAN BOYA' ile
//      'ÖZ BOYA'): kullanıcı SEÇER
//   7. hiçbiri    : eşleşmedi; ortak sözcüğü olan en çok 8 firma gösterilir
// Harf benzerliğiyle tahmin YOKTUR: yanlış firmaya sorumlu atamak, atamamaktan kötüdür.
//
// SORUMLU: e-posta, tam ad ya da e-postanın @ öncesi (tablolardaki yazım) kesindir. Kısaltma kesin
// sayılmaz: listedeki her farklı ad için hesabı kullanıcı BİR kez seçer. Hedef yalnız AKTİF
// pazarlamacı hesabıdır; pasif ya da başka roldeki hesap "bilinmeyen sorumlu"dur (nedeniyle).

export interface Firma {
  id: string
  kod: string
  ad: string
  /** şimdiki sorumlunun e-postası (küçük harf) ya da null */
  sorumlu: string | null
}

export interface Hesap {
  email: string
  ad: string | null
  rol: string
  aktif: boolean
}

export type FirmaYolu = 'kod' | 'dosya' | 'ad' | 'unvan' | 'kisa_ad' | 'elle'
/** Neden kendiliğinden bulunmadı da soruluyor (ekrandaki sözü: yazilar.ts) */
export type SecimNedeni = 'benzer_kod' | 'dosya' | 'ayni_ad' | 'kisa_ad' | 'icinde' | 'ek_farkli'
export type FirmaSonucu =
  /** `benzerler`: kısa ad önerisinde, aynı yazıya daha zayıf uyan öteki firmalar */
  | { tur: 'bulundu'; firma: Firma; yol: FirmaYolu; benzerler: Firma[] }
  | { tur: 'secim'; adaylar: Firma[]; neden: SecimNedeni }
  | { tur: 'yok'; yakin: Firma[] }

export type SorumluSonucu =
  | { tur: 'bulundu'; hesap: Hesap; yol: 'eposta' | 'ad' | 'elle' }
  | { tur: 'secim'; adaylar: Hesap[] }
  | { tur: 'yok'; neden: 'hesap_yok' | 'pasif' | 'rol'; hesap: Hesap | null }
  | { tur: 'bos' }

// ---------------------------------------------------------------------------
// Firma
// ---------------------------------------------------------------------------
interface FirmaKaydi {
  firma: Firma
  /** unvanın bütün sözcükleri (ekler tek yazımla) */
  sozler: string[]
  /** ekler atılınca kalan sözcükler */
  govde: string[]
}

export interface FirmaDizini {
  kayitlar: FirmaKaydi[]
  kimlik: ReadonlyMap<string, Firma>
  kod: ReadonlyMap<string, Firma[]>
  katliKod: ReadonlyMap<string, Firma[]>
  ad: ReadonlyMap<string, Firma[]>
}

const katliKod = (s: string): string => sozcukler(kodAnahtari(s)).join('')

function grupla(firmalar: readonly Firma[], anahtar: (f: Firma) => string): Map<string, Firma[]> {
  const m = new Map<string, Firma[]>()
  for (const f of firmalar) {
    const k = anahtar(f)
    if (!k) continue
    const l = m.get(k)
    if (l) l.push(f)
    else m.set(k, [f])
  }
  return m
}

/** Firma listesinden bir kez kurulur; her satır buradan aranır */
export function firmaDizini(firmalar: readonly Firma[]): FirmaDizini {
  const sirali = [...firmalar].sort((a, b) => (a.kod < b.kod ? -1 : a.kod > b.kod ? 1 : 0))
  return {
    kayitlar: sirali.map((firma) => ({ firma, sozler: unvanSozcukleri(firma.ad), govde: unvanGovdesi(firma.ad) })),
    kimlik: new Map(sirali.map((f) => [f.id, f])),
    kod: grupla(sirali, (f) => kodAnahtari(f.kod)),
    katliKod: grupla(sirali, (f) => katliKod(f.kod)),
    ad: grupla(sirali, (f) => adAnahtari(f.ad)),
  }
}

/** Kısaltılmış sözcük en az bu kadar harfse uzununun başlangıcı sayılır ('TEKN' → 'TEKNIK') */
const KISALTMA_ALT_SINIRI = 3
const EN_COK_YAKIN = 8

const esit = (a: string, b: string): boolean => a === b
const baslangici = (kisa: string, uzun: string): boolean => kisa === uzun || (kisa.length >= KISALTMA_ALT_SINIRI && uzun.startsWith(kisa))

/** `kisa`nın sözcükleri `uzun`da sırayla geçiyor mu? `bastan`: ilk sözcükler de birbirini tutmalı */
function siraylaGeciyor(kisa: readonly string[], uzun: readonly string[], uyar: (a: string, b: string) => boolean, bastan: boolean): boolean {
  if (kisa.length === 0 || (bastan && !(uzun.length > 0 && uyar(kisa[0], uzun[0])))) return false
  let j = 0
  for (const k of kisa) {
    while (j < uzun.length && !uyar(k, uzun[j])) j++
    if (j === uzun.length) return false
    j++
  }
  return true
}

/** Bitişik / ayrı yazım: 'ÖZKARDEŞ' = 'ÖZ KARDEŞ …' (unvanın başındaki sözcükler birleşince eşit) */
function birlesikBaslangic(kisa: readonly string[], uzun: readonly string[]): boolean {
  const aranan = kisa.join('')
  let birikim = ''
  for (const w of uzun) {
    birikim += w
    if (birikim === aranan) return true
    if (birikim.length >= aranan.length) return false
  }
  return false
}

/** 1: baştan, tam sözcüklerle · 2: baştan, kısaltmayla · 3: unvanın içinde · 0: uymuyor */
export function kisaAdDerecesi(kisa: readonly string[], uzun: readonly string[]): 0 | 1 | 2 | 3 {
  if (siraylaGeciyor(kisa, uzun, esit, true) || birlesikBaslangic(kisa, uzun)) return 1
  if (siraylaGeciyor(kisa, uzun, baslangici, true)) return 2
  if (siraylaGeciyor(kisa, uzun, baslangici, false)) return 3
  return 0
}

const bulundu = (firma: Firma, yol: FirmaYolu, benzerler: Firma[] = []): FirmaSonucu => ({ tur: 'bulundu', firma, yol, benzerler })
const secim = (neden: SecimNedeni, adaylar: Firma[]): FirmaSonucu => ({ tur: 'secim', adaylar: [...new Set(adaylar)], neden })

export function firmaBul(yazi: string, dizin: FirmaDizini, takmaAdlar: TakmaAdlar): FirmaSonucu {
  const kodla = dizin.kod.get(kodAnahtari(yazi))
  if (kodla?.length === 1) return bulundu(kodla[0], 'kod')

  const yazidan = yazidanBul(yazi, dizin)
  const dosyaKodlari = takmaAdlar.get(adAnahtari(yazi))
  if (!dosyaKodlari) return yazidan
  const dosyadan = dosyaKodlari.flatMap((k) => dizin.kod.get(kodAnahtari(k)) ?? [])
  if (dosyaKodlari.length === 1 && dosyadan.length === 1) return bulundu(dosyadan[0], 'dosya')
  // Dosya bu ada kod yazmış ama uygulanamıyor: yazıdan bulunan firma da kesin sayılmaz
  const yakinKodlar = dosyaKodlari.flatMap((k) => dizin.katliKod.get(katliKod(k)) ?? [])
  const adaylar = yazidan.tur === 'bulundu' ? [yazidan.firma, ...yazidan.benzerler] : yazidan.tur === 'secim' ? yazidan.adaylar : []
  const hepsi = [...dosyadan, ...yakinKodlar, ...adaylar]
  return hepsi.length > 0 ? secim('dosya', hepsi) : yazidan
}

function yazidanBul(yazi: string, dizin: FirmaDizini): FirmaSonucu {
  const benzerKod = dizin.katliKod.get(katliKod(yazi))
  if (benzerKod) return secim('benzer_kod', benzerKod)

  const dereceli = (aranan: readonly string[], neyde: 'sozler' | 'govde') =>
    dizin.kayitlar
      .map((k) => ({ firma: k.firma, govde: k.govde.join(' '), derece: kisaAdDerecesi(aranan, k[neyde]) }))
      .filter((x) => x.derece > 0)
      .sort((a, b) => a.derece - b.derece)

  // Yazılan HER sözcüğün (ekler dahil) unvanda karşılığı olan firmalar
  const uyan = dereceli(unvanSozcukleri(yazi), 'sozler')
  const bastan = uyan.filter((x) => x.derece <= 2)
  const govde = unvanGovdesi(yazi)
  const ayniGovde = bastan.filter((x) => x.govde === govde.join(' ')).map((x) => x.firma)
  const adla = dizin.ad.get(adAnahtari(yazi)) ?? []

  // Aynı adda, ya da yalnız unvan ekiyle ayrılan birden çok firma: 'YILDIZ YAPI' ile 'YILDIZ YAPI A.Ş.'
  if (adla.length > 1 || ayniGovde.length > 1) return secim('ayni_ad', [...adla, ...ayniGovde, ...uyan.map((x) => x.firma)])
  if (adla.length === 1) return bulundu(adla[0], 'ad')
  if (ayniGovde.length === 1 && bastan.length === 1) return bulundu(ayniGovde[0], 'unvan')

  const enIyi = bastan.filter((x) => x.derece === bastan[0].derece)
  if (enIyi.length === 1) return bulundu(enIyi[0].firma, 'kisa_ad', uyan.map((x) => x.firma).filter((f) => f !== enIyi[0].firma))
  if (uyan.length > 0) return secim(bastan.length > 0 ? 'kisa_ad' : 'icinde', [...ayniGovde, ...uyan.map((x) => x.firma)])

  const ekFarkli = dereceli(govde, 'govde')
  if (ekFarkli.length > 0) return secim('ek_farkli', ekFarkli.map((x) => x.firma))

  const yakin = dizin.kayitlar
    .map(({ firma, govde: uzun }) => ({ firma, ortak: govde.filter((k) => uzun.some((u) => baslangici(k, u) || baslangici(u, k))).length }))
    .filter((x) => x.ortak > 0)
    .sort((a, b) => b.ortak - a.ortak)
    .slice(0, EN_COK_YAKIN)
    .map((x) => x.firma)
  return { tur: 'yok', yakin }
}

// ---------------------------------------------------------------------------
// Sorumlu
// ---------------------------------------------------------------------------
/** Toplu atamanın hedefi olabilir mi: aktif pazarlamacı hesabı */
export const atanabilir = (h: Pick<Hesap, 'rol' | 'aktif'>): boolean => h.aktif && h.rol === 'pazarlamaci'

const epostaAdi = (email: string): string => email.split('@')[0]

function hesaplardanSonuc(adaylar: readonly Hesap[], yol: 'eposta' | 'ad'): SorumluSonucu | null {
  if (adaylar.length === 0) return null
  const uygun = adaylar.filter(atanabilir)
  if (uygun.length === 1) return { tur: 'bulundu', hesap: uygun[0], yol }
  if (uygun.length > 1) return { tur: 'secim', adaylar: uygun }
  return { tur: 'yok', neden: adaylar.some((h) => h.aktif) ? 'rol' : 'pasif', hesap: adaylar.find((h) => h.aktif) ?? adaylar[0] }
}

/** Baş harf de kısaltmadır: 'M. ALİ' → 'MEHMET ALİ' */
const kisaltmasi = (kisa: string, uzun: string): boolean => uzun.startsWith(kisa)

export function sorumluBul(yazi: string, hesaplar: readonly Hesap[]): SorumluSonucu {
  const metin = yazi.trim()
  const anahtar = adAnahtari(metin)
  if (!anahtar) return { tur: 'bos' } // boş ya da yalnız işaret: '-', '"'
  if (metin.includes('@')) {
    const aranan = metin.toLowerCase()
    return hesaplardanSonuc(hesaplar.filter((h) => h.email.toLowerCase() === aranan), 'eposta') ?? { tur: 'yok', neden: 'hesap_yok', hesap: null }
  }
  // Birinin adı, ötekinin e-postası 'MEHMET' olabilir: ikisi birden bakılır, birden çoksa sorulur
  const kesin = hesaplardanSonuc(hesaplar.filter((h) => [h.ad ?? '', epostaAdi(h.email)].some((ad) => adAnahtari(ad) === anahtar)), 'ad')
  if (kesin) return kesin

  const aranan = sozcukler(metin)
  const uyan = (h: Hesap) => [h.ad ?? '', epostaAdi(h.email)].some((ad) => siraylaGeciyor(aranan, sozcukler(ad), kisaltmasi, true))
  const adaylar = hesaplar.filter(uyan)
  const uygun = adaylar.filter(atanabilir)
  if (uygun.length > 0) return { tur: 'secim', adaylar: uygun }
  if (adaylar.length > 0) return { tur: 'yok', neden: adaylar.some((h) => h.aktif) ? 'rol' : 'pasif', hesap: adaylar[0] }
  return { tur: 'yok', neden: 'hesap_yok', hesap: null }
}

// ---------------------------------------------------------------------------
// Önizleme
// ---------------------------------------------------------------------------
/** Kullanıcının ekrandaki kararları. Anahtarlar satır numarasından değil yazıdan çıkar: liste düzeltilince karar kaybolmaz. */
export interface Secimler {
  /** satır (OnizlemeSatiri.anahtar) → seçilen firma kimliği */
  firma: Readonly<Record<string, string>>
  /** sorumlu yazısı (sorumluYazisi) → seçilen hesabın e-postası */
  sorumlu: Readonly<Record<string, string>>
  /** listede farklı sorumlularla geçen firma → geçerli sayılan e-posta */
  celiski: Readonly<Record<string, string>>
  /** üzerine yazma onayları (`uzerineAnahtari`): firma, şimdiki sorumlusu VE hedef; biri değişirse onay düşer */
  uzerineYaz: ReadonlySet<string>
  /** kullanıcının listeden çıkardığı satırlar (OnizlemeSatiri.anahtar) */
  cikarilan: ReadonlySet<string>
  /**
   * "Kısa addan eşleşenleri kontrol ettim" denirken ekranda olan eşleşmeler (`kisaAdAnahtari`).
   * Sonradan başka bir kısa ad eşleşmesi çıkarsa onay düşer: görülmemiş öneri atanmaz.
   */
  kisaAdOnayi: ReadonlySet<string>
}

export const BOS_SECIMLER: Secimler = { firma: {}, sorumlu: {}, celiski: {}, uzerineYaz: new Set(), cikarilan: new Set(), kisaAdOnayi: new Set() }

export const uzerineAnahtari = (firmId: string, eski: string | null, email: string): string => `${firmId} ${eski ?? ''} ${email}`

/** Firma yazısının seçim anahtarı (kod yazılmış da olabilir: Türkçe harfi korunur) */
export const firmaYazisi = (s: string): string => kodAnahtari(s)

/**
 * Her satırın seçim anahtarı: firma yazısı. Aynı yazı listede birden çok kez geçiyorsa sorumlusu ve
 * sırası da eklenir: aynı unvanlı iki firma tek satır sanılıp birine çözülmesin, her satır ayrı sorulsun.
 */
function satirAnahtarlari(kaynak: readonly KaynakSatiri[]): string[] {
  const say = (m: Map<string, number>, k: string): number => {
    const n = (m.get(k) ?? 0) + 1
    m.set(k, n)
    return n
  }
  const adet = new Map<string, number>()
  for (const k of kaynak) say(adet, firmaYazisi(k.firma))
  const gorulen = new Map<string, number>()
  return kaynak.map((k) => {
    const yazi = firmaYazisi(k.firma)
    if (adet.get(yazi) === 1) return yazi
    const ikisi = `${yazi}\n${sorumluYazisi(k.sorumlu)}`
    return `${ikisi}\n${say(gorulen, ikisi)}`
  })
}

/** Kısa ad önerisinin onay anahtarı: yazılan ad VE bulunan firma; biri değişirse yeniden bakılır */
export const kisaAdAnahtari = (firmId: string, yazi: string): string => `${firmId} ${firmaYazisi(yazi)}`

/** Sorumlu yazısının seçim anahtarı: 'Ali' = 'ALİ' = 'ALI' */
export const sorumluYazisi = (s: string): string => adAnahtari(s)

export type SatirDurumu =
  | 'atanacak'
  | 'uzerine'
  | 'zaten'
  | 'yinelenen'
  | 'celiski'
  | 'firma_secimi'
  | 'firma_yok'
  | 'sorumlu_secimi'
  | 'sorumlu_yok'
  | 'sorumlu_bos'
  | 'cikarildi'

export const SATIR_DURUMLARI: readonly SatirDurumu[] = [
  'atanacak', 'uzerine', 'firma_secimi', 'sorumlu_secimi', 'celiski', 'firma_yok', 'sorumlu_yok', 'sorumlu_bos', 'zaten', 'yinelenen', 'cikarildi',
]

export interface OnizlemeSatiri {
  /** kullanıcının bu satırdaki kararlarının anahtarı */
  anahtar: string
  kaynak: KaynakSatiri
  firma: FirmaSonucu
  sorumlu: SorumluSonucu
  durum: SatirDurumu
  /** firma yalnız kısa adından bulundu: kontrol onayı olmadan atanmaz */
  kisaAddan: boolean
}

export interface Atama {
  firmId: string
  email: string
  /** önizlemede görülen şimdiki sorumlu: arada değiştiyse sunucu hiçbir şey yazmaz */
  eski: string | null
}

export interface Onizleme {
  satirlar: OnizlemeSatiri[]
  sayilar: Record<SatirDurumu, number>
  /**
   * Kontrol onayı isteyen kısa ad eşleşmeleri: firması ve sorumlusu belli her satır. "Zaten atanmış" ve
   * "yinelenen" de sayılır: tahmin yanlışsa asıl firma sorumlusuz kalmıştır.
   */
  kisaAdlar: string[]
  /** yukarıdakilerin hepsi onaylı; değilse kısa addan eşleşen HİÇBİR satır atanmaz */
  kisaAdOnayli: boolean
  /** şu anki kararlarla yazılacaklar */
  atamalar: Atama[]
}

interface CozulenSatir {
  anahtar: string
  kaynak: KaynakSatiri
  firma: FirmaSonucu
  sorumlu: SorumluSonucu
}

const secilenFirma = (anahtar: string, dizin: FirmaDizini, s: Secimler): FirmaSonucu | null => {
  const id = s.firma[anahtar]
  const firma = id === undefined ? undefined : dizin.kimlik.get(id)
  return firma ? bulundu(firma, 'elle') : null
}

const secilenSorumlu = (yazi: string, hesaplar: readonly Hesap[], s: Secimler): SorumluSonucu | null => {
  const email = s.sorumlu[sorumluYazisi(yazi)]
  const hesap = email === undefined ? undefined : hesaplar.find((h) => h.email === email && atanabilir(h))
  return hesap ? { tur: 'bulundu', hesap, yol: 'elle' } : null
}

/**
 * Her kaynak satırı TAM BİR durumda sayılır. Aynı firma listede birden çok kez geçiyorsa bir satırı
 * geçerlidir (kesin eşleşen, yoksa ilk); ötekiler "yinelenen"dir. Sorumluları farklıysa kullanıcı
 * hangisinin geçerli olduğunu seçene kadar hepsi "çelişki"dir ve hiçbiri atanmaz.
 */
export function onizle(kaynak: readonly KaynakSatiri[], dizin: FirmaDizini, hesaplar: readonly Hesap[], takmaAdlar: TakmaAdlar, secimler: Secimler): Onizleme {
  const anahtarlar = satirAnahtarlari(kaynak)
  const cozulen: CozulenSatir[] = kaynak.map((k, i) => ({
    anahtar: anahtarlar[i],
    kaynak: k,
    firma: secilenFirma(anahtarlar[i], dizin, secimler) ?? firmaBul(k.firma, dizin, takmaAdlar),
    sorumlu: secilenSorumlu(k.sorumlu, hesaplar, secimler) ?? sorumluBul(k.sorumlu, hesaplar),
  }))

  const kisaMi = (c: CozulenSatir): boolean => c.firma.tur === 'bulundu' && c.firma.yol === 'kisa_ad'
  const cikarildi = (c: CozulenSatir): boolean => secimler.cikarilan.has(c.anahtar)
  // firma → listedeki tam çözülmüş satırları
  const firmanin = new Map<string, Array<{ c: CozulenSatir; email: string }>>()
  for (const c of cozulen) {
    if (c.firma.tur !== 'bulundu' || c.sorumlu.tur !== 'bulundu' || cikarildi(c)) continue
    const l = firmanin.get(c.firma.firma.id) ?? []
    l.push({ c, email: c.sorumlu.hesap.email })
    firmanin.set(c.firma.firma.id, l)
  }
  const gecerli = new Set<CozulenSatir>()
  const celisen = new Set<CozulenSatir>()
  for (const [id, satirlar] of firmanin) {
    const secilen = secimler.celiski[id]
    const kalan = satirlar.some((x) => x.email === secilen) ? satirlar.filter((x) => x.email === secilen) : satirlar
    if (new Set(kalan.map((x) => x.email)).size > 1) kalan.forEach((x) => celisen.add(x.c))
    else gecerli.add((kalan.find((x) => !kisaMi(x.c)) ?? kalan[0]).c)
  }

  const durumu = (c: CozulenSatir): SatirDurumu => {
    if (cikarildi(c)) return 'cikarildi'
    if (c.firma.tur === 'yok') return 'firma_yok'
    if (c.firma.tur === 'secim') return 'firma_secimi'
    if (c.sorumlu.tur === 'bos') return 'sorumlu_bos'
    if (c.sorumlu.tur === 'yok') return 'sorumlu_yok'
    if (c.sorumlu.tur === 'secim') return 'sorumlu_secimi'
    if (celisen.has(c)) return 'celiski'
    if (!gecerli.has(c)) return 'yinelenen'
    const simdiki = c.firma.firma.sorumlu
    if (simdiki === c.sorumlu.hesap.email) return 'zaten'
    return simdiki === null ? 'atanacak' : 'uzerine'
  }

  const sayilar = Object.fromEntries(SATIR_DURUMLARI.map((d) => [d, 0])) as Record<SatirDurumu, number>
  const satirlar: OnizlemeSatiri[] = []
  const yazilabilir: Array<{ atama: Atama; kisaAddan: boolean }> = []
  const kisaAdlar: string[] = []
  for (const c of cozulen) {
    const durum = durumu(c)
    const kisaAddan = kisaMi(c)
    sayilar[durum]++
    satirlar.push({ ...c, durum, kisaAddan })
    if (c.firma.tur !== 'bulundu' || c.sorumlu.tur !== 'bulundu') continue
    const { id, sorumlu: eski } = c.firma.firma
    if (kisaAddan && durum !== 'celiski' && durum !== 'cikarildi') kisaAdlar.push(kisaAdAnahtari(id, c.kaynak.firma))
    if (durum === 'atanacak' || durum === 'uzerine') yazilabilir.push({ atama: { firmId: id, email: c.sorumlu.hesap.email, eski }, kisaAddan })
  }

  const kisaAdOnayli = kisaAdlar.every((k) => secimler.kisaAdOnayi.has(k))
  const atamalar = yazilabilir
    .filter((y) => kisaAdOnayli || !y.kisaAddan)
    .map((y) => y.atama)
    .filter((a) => a.eski === null || secimler.uzerineYaz.has(uzerineAnahtari(a.firmId, a.eski, a.email)))
  return { satirlar, sayilar, kisaAdlar, kisaAdOnayli, atamalar }
}

/**
 * "Eşleştirmeyi indir": listede yazan ad → bulunan firma. Bakılmamış kısa ad önerisi yazılmaz (sonraki
 * listede kesin sayılırdı); iki ayrı firmaya çıkan ad da yazılmaz (dosya tek kod tutar).
 */
export function eslestirmeKayitlari(satirlar: readonly OnizlemeSatiri[], secimler: Secimler): Array<{ ad: string; kod: string; unvan: string }> {
  const adlar = new Map<string, { ad: string; firmalar: Set<Firma> }>()
  for (const s of satirlar) {
    if (s.firma.tur !== 'bulundu' || s.firma.yol === 'kod' || s.durum === 'cikarildi') continue
    if (s.kisaAddan && !secimler.kisaAdOnayi.has(kisaAdAnahtari(s.firma.firma.id, s.kaynak.firma))) continue
    const anahtar = adAnahtari(s.kaynak.firma)
    const kayit = adlar.get(anahtar)
    if (kayit) kayit.firmalar.add(s.firma.firma)
    else adlar.set(anahtar, { ad: s.kaynak.firma, firmalar: new Set([s.firma.firma]) })
  }
  return [...adlar.values()].flatMap(({ ad, firmalar: [ilk, ...oteki] }) => (oteki.length > 0 ? [] : [{ ad, kod: ilk.kod, unvan: ilk.ad }]))
}
