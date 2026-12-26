import { tarafKirilimi, tarafKirilimiMetni } from '@/lib/borclar/gecikmeDokumu'
import type { FirmaListeSatiri } from '@/lib/queries'
import { sade } from '@/lib/takvim'

// FİRMALAR LİSTESİ — arama, süzme, sıralama ve toplamlar (saf yardımcılar).
// Liste tek ağ turunda gelir (rpc_firma_listesi); gerisi tarayıcıda yapılır.
//
// "Vadesi geçmiş" ve "ilk vade" Konsinye + Peşin tarafını BİRLİKTE sayar (0012 göçünün satıra
// eklediği gecikmis_tum / gecikmis_pesin / ilk_vade_tum anahtarları). Göç uygulanmamış
// veritabanında bu anahtarlar satırda YOKTUR: o zaman eski, yalnız Konsinye rakamları
// (gecikmis / ilk_vade) gösterilir ve onları anan her yazı bunu söyler (kapsamliAd: iki sütun
// başlığı, özet düğmesi, durum süzgeci). "Anahtar yok" kararı
// === undefined ile verilir: 0 (gecikmiş yok) ve null (açık taksit yok) geçerli değerlerdir.
// Hücre, alt toplam, özet düğmesindeki sayı, durum süzgeci ve sıralama aynı işlevi kullanır
// (firmaGecikmisi) — beşi birlikte değişir.

export type FirmaSiralamaAlani = 'kod' | 'ad' | 'sehir' | 'sorumlu' | 'pesin' | 'vadeli' | 'toplam' | 'gecikmis' | 'alacak' | 'ilk_vade'
export type SiralamaYonu = 'artan' | 'azalan'

export interface FirmaSiralama {
  alan: FirmaSiralamaAlani
  yon: SiralamaYonu
}

export const VARSAYILAN_FIRMA_SIRALAMASI: FirmaSiralama = { alan: 'kod', yon: 'artan' }

/** hepsi · açık borcu olan · vadesi geçmiş borcu olan · alacağı olan · borcu ve alacağı olmayan */
export type FirmaDurumu = 'hepsi' | 'borclu' | 'gecikmis' | 'alacakli' | 'temiz'

export const FIRMA_DURUM_ETIKETLERI: Record<FirmaDurumu, string> = {
  hepsi: 'Tüm firmalar',
  borclu: 'Borcu olanlar',
  gecikmis: 'Vadesi geçmiş borcu olanlar',
  alacakli: 'Alacağı olanlar',
  temiz: 'Borcu ve alacağı olmayanlar',
}

export interface FirmaSuzgeci {
  arama: string
  durum: FirmaDurumu
  /** '' = hepsi · 'ERCAN' = o sorumlu · '-' = sorumlusu olmayanlar */
  sorumlu: string
}

export const BOS_FIRMA_SUZGECI: FirmaSuzgeci = { arama: '', durum: 'hepsi', sorumlu: '' }
export const SORUMLUSUZ_FIRMA = '-'

const TR = new Intl.Collator('tr')

/** Tablolardaki sorumlu adı: e-postanın @ öncesi, büyük harf ('ercan' → 'ERCAN'); yoksa null */
export function firmaSorumlusu(f: Pick<FirmaListeSatiri, 'sorumlu'>): string | null {
  const s = (f.sorumlu ?? '').trim()
  return s ? s.toUpperCase() : null
}

export const firmaToplamBorcu = (f: Pick<FirmaListeSatiri, 'pesin' | 'vadeli'>): number => f.pesin + f.vadeli

// ---------------------------------------------------------------------------
// Vadesi geçmiş ve ilk vade: iki taraf birlikte (0012); anahtar yoksa yalnız Konsinye
// ---------------------------------------------------------------------------
/** Vadesi geçmiş borç: Konsinye + Peşin (gecikmis_tum); anahtar yoksa eski, yalnız Konsinye rakamı. */
export function firmaGecikmisi(f: Pick<FirmaListeSatiri, 'gecikmis' | 'gecikmis_tum'>): number {
  return f.gecikmis_tum === undefined ? f.gecikmis : f.gecikmis_tum
}

/**
 * Kalanı olan ilk vade: taraf ayırmadan (ilk_vade_tum); anahtar yoksa eski, yalnız Konsinye tarihi.
 * Anahtar varken null "açık taksit yok" demektir — eski tarihe DÖNÜLMEZ.
 */
export function firmaIlkVadesi(f: Pick<FirmaListeSatiri, 'ilk_vade' | 'ilk_vade_tum'>): string | null {
  return f.ilk_vade_tum === undefined ? f.ilk_vade : f.ilk_vade_tum
}

/** Listedeki rakamlar iki tarafı birlikte mi sayıyor? (Bütün satırlar aynı fonksiyondan gelir: ya hepsi ya hiçbiri.) */
export function firmaListesiIkiTarafli(liste: readonly Pick<FirmaListeSatiri, 'gecikmis_tum'>[]): boolean {
  return liste.length > 0 && liste.every((f) => f.gecikmis_tum !== undefined)
}

/** Vadesi geçmişi ya da ilk vadeyi anan yazı: rakam yalnız Konsinye'yi sayıyorsa (eski veritabanı) bunu söyler. */
export function kapsamliAd(ad: string, ikiTarafli: boolean): string {
  return ikiTarafli ? ad : `${ad} (Konsinye)`
}

type GecikmeAnahtarlari = Pick<FirmaListeSatiri, 'gecikmis' | 'gecikmis_tum' | 'gecikmis_pesin'>

/**
 * Gecikmişin Konsinye ve Peşin parçası (toplamları firmaGecikmisi'dir). Satır yeni anahtarları
 * taşımıyorsa null: rakam yalnız Konsinye'dir, kırılım bilinmez.
 */
export function firmaGecikmeParcalari(f: GecikmeAnahtarlari): { vadeli: number; pesin: number } | null {
  if (f.gecikmis_tum === undefined || f.gecikmis_pesin === undefined) return null
  return { vadeli: f.gecikmis_tum - f.gecikmis_pesin, pesin: f.gecikmis_pesin }
}

export interface FirmaGecikmeHucresi {
  /** hücredeki rakam (kuruş) */
  tutar: number
  /** rakamın altındaki kırılım satırı — yalnız Peşin payı varken; yoksa null */
  alt: string | null
  /** alt satır yazılmadığında hücrenin ipucu ("tamamı Konsinye"); kırılım yoksa undefined */
  ipucu: string | undefined
}

/**
 * Firma satırındaki "Vadesi geçmiş" hücresi. Kırılımın kuralı ve sözü uygulamanın her yerinde
 * tektir (tarafKirilimi / tarafKirilimiMetni). Uzun tablo sessiz kalsın diye satırda kırılım
 * yalnız Peşin payı varken YAZILIR ("Konsinye … · Peşin …" ya da "tamamı Peşin"); gecikmişin
 * tamamı Konsinye ise satır yazılmaz, söz hücrenin ipucuna konur. `para` tutar biçimidir.
 * Tablo bu yazıyı taraf başına bir satıra böler (kirilimSatirlari): tek satırda sütunu genişletirdi.
 */
export function firmaGecikmeHucresi(f: GecikmeAnahtarlari, para: (kurus: number) => string): FirmaGecikmeHucresi {
  const tutar = firmaGecikmisi(f)
  const parcalar = firmaGecikmeParcalari(f)
  if (!parcalar) return { tutar, alt: null, ipucu: undefined }
  const metin = tarafKirilimiMetni(tarafKirilimi(null, parcalar), para)
  return parcalar.pesin > 0 ? { tutar, alt: metin, ipucu: undefined } : { tutar, alt: null, ipucu: metin || undefined }
}

/**
 * Toplam satırındaki kırılım: verilen (süzülmüş) satırların gecikmişinin Konsinye / Peşin yazısı.
 * Özet kuralı: boş değilse HER ZAMAN yazılır ("tamamı Konsinye" dahil). Gecikmiş yoksa ya da
 * satırlar yeni anahtarları taşımıyorsa boş metin.
 */
export function firmaToplamKirilimi(liste: readonly GecikmeAnahtarlari[], para: (kurus: number) => string): string {
  const toplam = { vadeli: 0, pesin: 0 }
  for (const f of liste) {
    const p = firmaGecikmeParcalari(f)
    if (!p) return '' // toplam yalnız Konsinye rakamı içeriyor: kırılım yazılamaz
    toplam.vadeli += p.vadeli
    toplam.pesin += p.pesin
  }
  return tarafKirilimiMetni(tarafKirilimi(null, toplam), para)
}

export function firmalariSuz(liste: FirmaListeSatiri[], s: FirmaSuzgeci): FirmaListeSatiri[] {
  const aranan = sade(s.arama)
  return liste.filter((f) => {
    if (aranan && !sade(`${f.kod} ${f.ad} ${f.sehir ?? ''}`).includes(aranan)) return false
    if (s.sorumlu) {
      const kim = firmaSorumlusu(f)
      if (s.sorumlu === SORUMLUSUZ_FIRMA ? kim !== null : kim !== s.sorumlu) return false
    }
    switch (s.durum) {
      case 'borclu':
        return firmaToplamBorcu(f) > 0
      case 'gecikmis':
        return firmaGecikmisi(f) > 0
      case 'alacakli':
        return f.alacak > 0
      case 'temiz':
        return firmaToplamBorcu(f) === 0 && f.alacak === 0
      default:
        return true
    }
  })
}

/** Metin sütunları artan, tutar sütunları azalan (en büyük üstte), ilk vade artan (en yakın üstte) başlar. */
export function varsayilanYon(alan: FirmaSiralamaAlani): SiralamaYonu {
  return alan === 'kod' || alan === 'ad' || alan === 'sehir' || alan === 'sorumlu' || alan === 'ilk_vade' ? 'artan' : 'azalan'
}

/** Başlığa tıklama: aynı sütunsa yön çevrilir, başka sütunsa o sütunun varsayılan yönüyle başlar. */
export function siralamaDegistir(mevcut: FirmaSiralama, alan: FirmaSiralamaAlani): FirmaSiralama {
  if (mevcut.alan === alan) return { alan, yon: mevcut.yon === 'artan' ? 'azalan' : 'artan' }
  return { alan, yon: varsayilanYon(alan) }
}

/** Sıralar (yeni dizi). Boş değerler (şehir, sorumlu, ilk vade) yön ne olursa olsun sonda kalır; eşitlikte kod sırası. */
export function firmalariSirala(liste: FirmaListeSatiri[], s: FirmaSiralama): FirmaListeSatiri[] {
  const carpan = s.yon === 'artan' ? 1 : -1
  const metin = (a: string | null, b: string | null): number => {
    if (!a || !b) return a ? -1 : b ? 1 : 0 // boşlar sonda (yönden bağımsız)
    return carpan * TR.compare(a, b)
  }
  const sayi = (a: number, b: number): number => carpan * (a - b)
  const karsilastir = (a: FirmaListeSatiri, b: FirmaListeSatiri): number => {
    switch (s.alan) {
      case 'kod':
        return carpan * TR.compare(a.kod, b.kod)
      case 'ad':
        return carpan * TR.compare(a.ad, b.ad)
      case 'sehir':
        return metin(a.sehir, b.sehir)
      case 'sorumlu':
        return metin(firmaSorumlusu(a), firmaSorumlusu(b))
      case 'ilk_vade':
        return metin(firmaIlkVadesi(a), firmaIlkVadesi(b))
      case 'toplam':
        return sayi(firmaToplamBorcu(a), firmaToplamBorcu(b))
      case 'gecikmis':
        // hücredeki rakamla aynı işlev (iki taraf birlikte; anahtar yoksa yalnız Konsinye)
        return sayi(firmaGecikmisi(a), firmaGecikmisi(b))
      default:
        // kalan sütunlar satırdaki zorunlu sayılardır: pesin · vadeli · alacak
        return sayi(a[s.alan], b[s.alan])
    }
  }
  return liste.slice().sort((a, b) => karsilastir(a, b) || TR.compare(a.kod, b.kod))
}

export interface FirmaToplami {
  firma: number
  pesin: number
  vadeli: number
  toplam: number
  /** vadesi geçmiş toplamı — hücrelerdeki rakamların toplamı (firmaGecikmisi) */
  gecikmis: number
  alacak: number
  borclu: number
  /** vadesi geçmiş borcu olan firma sayısı (firmaGecikmisi > 0) */
  geciken: number
  alacakli: number
}

/** Toplamlar ve sayımlar. Gecikmişin Konsinye / Peşin kırılımı ayrıdır: firmaToplamKirilimi. */
export function firmaToplami(liste: FirmaListeSatiri[]): FirmaToplami {
  const t: FirmaToplami = { firma: liste.length, pesin: 0, vadeli: 0, toplam: 0, gecikmis: 0, alacak: 0, borclu: 0, geciken: 0, alacakli: 0 }
  for (const f of liste) {
    const gecikmis = firmaGecikmisi(f)
    t.pesin += f.pesin
    t.vadeli += f.vadeli
    t.gecikmis += gecikmis
    t.alacak += f.alacak
    if (firmaToplamBorcu(f) > 0) t.borclu++
    if (gecikmis > 0) t.geciken++
    if (f.alacak > 0) t.alacakli++
  }
  t.toplam = t.pesin + t.vadeli
  return t
}

/** Listedeki sorumlular (süzgeç için), Türkçe sırada; `sorumlusuzVar`: sorumlusu olmayan firma var mı */
export function firmaSorumlulari(liste: FirmaListeSatiri[]): { sorumlular: string[]; sorumlusuzVar: boolean } {
  const ad = new Set<string>()
  let sorumlusuzVar = false
  for (const f of liste) {
    const s = firmaSorumlusu(f)
    if (s) ad.add(s)
    else sorumlusuzVar = true
  }
  return { sorumlular: Array.from(ad).sort(TR.compare), sorumlusuzVar }
}
