import { adAnahtari } from './metin'

// SORUMLU LİSTESİ — kaynak (yapıştırılan metin ya da Excel sayfası) → satırlar. Saf modül.
// İlke: hiçbir satır sessizce atlanmaz. Veri olmayan satırlar (başlık, toplam, firmasız satır)
// nedeniyle birlikte ayrıca döner; yalnız tamamen boş satırlar sayılarak geçilir.

/** Satır × sütun, hücre metinleri (boş hücre '') */
export type Izgara = string[][]

/** Bir kerede okunan en çok satır. Uç zaten en çok 1000 firma yazar; fazlası yanlış dosyadır. */
export const EN_COK_SATIR = 5000

export interface Sutunlar {
  /** başlık satırının sırası (0 tabanlı); başlık yoksa -1 */
  baslik: number
  firma: number
  sorumlu: number
}

export interface KaynakSatiri {
  /** kaynaktaki satır numarası (1 tabanlı; Excel'dekiyle aynı) */
  satirNo: number
  /** firma adı ya da kodu, yazıldığı gibi */
  firma: string
  /** sorumlu adı ya da e-postası, yazıldığı gibi; yazılmamışsa '' */
  sorumlu: string
}

export type YoksaymaNedeni = 'baslik' | 'toplam' | 'firma_yok'

export interface YoksayilanSatir {
  satirNo: number
  /** satırın dolu hücreleri (ekranda gösterilir) */
  metin: string
  neden: YoksaymaNedeni
}

export interface AyrilanListe {
  satirlar: KaynakSatiri[]
  yoksayilan: YoksayilanSatir[]
  /** firma ve sorumlu hücresi boş olan satır sayısı (listenin sonundaki boşluklar dahil değil) */
  bos: number
}

// ---------------------------------------------------------------------------
// Yapıştırılan metin → ızgara
// ---------------------------------------------------------------------------
const AYRACLAR = ['\t', ';', '|', ','] as const

/** Excel'den kopyalanan metin sekmeyle ayrılır; elle yazılanda ; | ya da , olabilir. Bulunamazsa sekme. */
export function ayracBul(metin: string): string {
  const satirlar = metin.split(/\r?\n/).filter((s) => s.trim())
  if (metin.includes('\t')) return '\t'
  // satırların en az yarısında geçen ilk ayraç: ada karışmış tek bir virgül listeyi bölmesin
  return AYRACLAR.find((a) => satirlar.length > 0 && satirlar.filter((s) => s.includes(a)).length * 2 >= satirlar.length) ?? '\t'
}

/**
 * `bas`taki tırnak bir hücreyi mi sarıyor? Excel, içinde satır sonu ya da tırnak olan hücreyi panoya
 * tırnakla yazar (içteki tırnak ""). Sarmıyorsa null: "yukarıdakiyle aynı" anlamındaki tek tırnak ya da
 * kapanmayan tırnak düz karakterdir; yoksa sonraki satırlar bu hücreye yutulurdu.
 */
function tirnakliHucre(metin: string, bas: number, ayrac: string): { deger: string; son: number } | null {
  // Excel'in hücresinde satır sonu olur, sekme olmaz; elle yazılan ; , listesinde tersi
  const olamaz = ayrac === '\t' ? '\t' : '\n'
  let deger = ''
  for (let i = bas + 1; i < metin.length; i++) {
    const c = metin[i]
    if (c === olamaz) return null
    if (c !== '"') deger += c
    else if (metin[i + 1] === '"') {
      deger += '"'
      i++
    } else {
      const bitti = i + 1 === metin.length || [ayrac, '\n', '\r'].includes(metin[i + 1])
      return bitti && (deger === '' || deger.trim() !== '') ? { deger, son: i } : null
    }
  }
  return null
}

/** Yapıştırılan metnin hücreleri; satır ve sütun sırası kaynaktakiyle aynı kalır. */
export function yapistirilaniOku(metin: string): Izgara {
  const ayrac = ayracBul(metin)
  const izgara: Izgara = [[]]
  let hucre = ''
  const hucreBitti = () => {
    izgara[izgara.length - 1].push(hucre.replace(/\s+/g, ' ').trim())
    hucre = ''
  }
  for (let i = 0; i < metin.length; i++) {
    const c = metin[i]
    const tirnakli = c === '"' && hucre.trim() === '' ? tirnakliHucre(metin, i, ayrac) : null
    if (tirnakli) {
      hucre = tirnakli.deger
      i = tirnakli.son
    } else if (c === ayrac) hucreBitti()
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && metin[i + 1] === '\n') i++
      hucreBitti()
      izgara.push([])
    } else hucre += c
  }
  hucreBitti()
  while (izgara.length > 0 && izgara[izgara.length - 1].every((h) => h === '')) izgara.pop()
  return izgara
}

// ---------------------------------------------------------------------------
// Sütunlar
// ---------------------------------------------------------------------------
const SORUMLU_BASLIKLARI: ReadonlySet<string> = new Set([
  'SORUMLU', 'SORUMLU ADI', 'SORUMLUSU', 'SORUMLU EMAIL', 'SORUMLU E POSTA', 'SATIS SORUMLUSU',
  'PAZARLAMACI', 'PAZARLAMACI EMAIL', 'PAZARLAMACI E POSTA', 'SATIS TEMSILCISI', 'TEMSILCI', 'PLASIYER',
])
/** Kod varsa ad yerine kod okunur: kod kesin eşleşir. Sıra önceliktir. */
const FIRMA_BASLIKLARI: readonly string[] = [
  'FIRMA KODU', 'CARI KODU', 'CARI HESAP KODU', 'LOGO KODU', 'BAYI KODU', 'MUSTERI KODU', 'KOD',
  'FIRMA ADI', 'FIRMA', 'BAYI ADI', 'BAYI', 'CARI ADI', 'CARI UNVANI', 'CARI HESAP UNVANI', 'CARI', 'MUSTERI ADI', 'MUSTERI', 'UNVAN', 'UNVANI', 'FIRMA UNVANI',
]
/** Başlık bu kadar satır içinde aranır */
const BASLIK_ARAMA_SINIRI = 20

const hucre = (satir: readonly string[] | undefined, i: number): string => satir?.[i] ?? ''

/**
 * Firma ve sorumlu sütununu bulur. Önce başlık satırı aranır. Başlık yoksa sorumlu sütunu, içinde
 * en çok BİLİNEN sorumlu geçen sütundur (`sorumluMu`), firma da kalanların en dolusu (eşitse
 * soldaki: "kod · ad · sorumlu" listesinde kod). Hiç bilinen sorumlu yoksa en dolu iki sütun alınır
 * ve farklı değeri az olan sorumlu sayılır. İki dolu sütun yoksa null.
 */
export function sutunlariBul(izgara: Izgara, sorumluMu: (metin: string) => boolean): Sutunlar | null {
  for (let r = 0; r < Math.min(izgara.length, BASLIK_ARAMA_SINIRI); r++) {
    const basliklar = izgara[r].map(adAnahtari)
    const sorumlu = basliklar.findIndex((b) => SORUMLU_BASLIKLARI.has(b))
    if (sorumlu < 0) continue
    const ad = FIRMA_BASLIKLARI.find((b) => basliklar.includes(b))
    if (ad !== undefined) return { baslik: r, firma: basliklar.indexOf(ad), sorumlu }
  }

  const genislik = Math.max(0, ...izgara.map((s) => s.length))
  const sutunlar = Array.from({ length: genislik }, (_, c) => {
    const dolu = izgara.map((s) => hucre(s, c)).filter(Boolean)
    return { c, dolu: dolu.length, bilinen: dolu.filter(sorumluMu).length, farkli: new Set(dolu.map(adAnahtari)).size }
  }).filter((s) => s.dolu > 0)
  if (sutunlar.length < 2) return null
  const dolular = [...sutunlar].sort((a, b) => b.dolu - a.dolu || a.c - b.c)
  const enBilinen = [...sutunlar].sort((a, b) => b.bilinen - a.bilinen || a.farkli - b.farkli || b.c - a.c)[0]
  const sorumlu = enBilinen.bilinen > 0 ? enBilinen : dolular.slice(0, 2).sort((a, b) => a.farkli - b.farkli || b.c - a.c)[0]
  return { baslik: -1, firma: dolular.find((s) => s !== sorumlu)!.c, sorumlu: sorumlu.c }
}

// ---------------------------------------------------------------------------
// Satırlar
// ---------------------------------------------------------------------------
const TOPLAM_SOZLERI: ReadonlySet<string> = new Set(['TOPLAM', 'GENEL TOPLAM', 'ARA TOPLAM', 'TOPLAMLAR', 'TOPLAM KALAN'])

export function satirlariAyir(izgara: Izgara, s: Sutunlar): AyrilanListe {
  const out: AyrilanListe = { satirlar: [], yoksayilan: [], bos: 0 }
  izgara.forEach((satir, r) => {
    const satirNo = r + 1
    const metin = satir.filter(Boolean).slice(0, 6).join(' · ')
    if (r <= s.baslik) {
      if (metin) out.yoksayilan.push({ satirNo, metin, neden: 'baslik' })
      else out.bos++
      return
    }
    const firma = hucre(satir, s.firma)
    const sorumlu = hucre(satir, s.sorumlu)
    if (!firma && !sorumlu) out.bos++
    else if (!firma) out.yoksayilan.push({ satirNo, metin, neden: 'firma_yok' })
    else if (TOPLAM_SOZLERI.has(adAnahtari(firma))) out.yoksayilan.push({ satirNo, metin, neden: 'toplam' })
    else out.satirlar.push({ satirNo, firma, sorumlu })
  })
  return out
}
