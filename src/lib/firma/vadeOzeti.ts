import type { BorcTarafi } from '@/lib/borclar/adres'
import { gecikmeMetni, tarafKirilimi, tarafKirilimiMetni } from '@/lib/borclar/gecikmeDokumu'
import { gunFarki } from '@/lib/takvim'

// FİRMA KARTI — taksitlerden BUGÜNE göre vade özeti ve taksit durumu. SAF modül (sunucu + test).
// Firma kartı firma listesinin fonksiyonunu çağırmaz; elindeki taksitlerden hesaplar (iki taraf
// da her veritabanı sürümünde veridedir: burada "eski veritabanı" durumu yoktur). Kurallar
// Firmalar listesi ve Pano ile aynıdır:
//   * açık taksit   : kalan > 0 (kalanı hesaplanmamış — tahsise girmeyen — taksit açık değildir)
//   * vadesi geçmiş : vade < bugün VE kalan > 0 (vadesi BUGÜN olan taksit gecikmiş değildir)
//   * ilk vade      : kalanı olan en erken vade (vadesi geçmiş olsa da)
// "Bugün" dışarıdan verilir (Türkiye günü, format.todayISO). Tutarlar tam kuruştur; burada
// yalnız toplama yapılır. Kayıtlı bakiye alanları (son hesap anına göre, yalnız Konsinye)
// kullanılmaz.

/** Hesabın okuduğu kadarı — FirmaDetayTaksit buna uyar */
export interface VadeTaksiti {
  /** 'VADELI' (Konsinye) ya da 'PESIN' */
  side: string
  /** vade (ISO gün) */
  due_date: string
  /** kalan (kuruş); null = kalanı hesaplanmamış */
  remaining_eur_cents: number | null
}

export interface TarafVadeOzeti {
  /** kalanı olan taksit sayısı */
  acikTaksit: number
  /** vadesi geçmiş kalan (kuruş) */
  gecikmis: number
  /** kalanı olan ilk vade (ISO gün); açık taksit yoksa null */
  ilkVade: string | null
}

export interface FirmaVadeOzeti extends Record<BorcTarafi, TarafVadeOzeti> {
  /** iki taraf birlikte: gecikmiş = VADELI + PESIN; ilk vade = iki tarafın erkeni */
  tum: TarafVadeOzeti
}

const bos = (): TarafVadeOzeti => ({ acikTaksit: 0, gecikmis: 0, ilkVade: null })

/** Firmanın taksitlerinden taraf taraf ve iki taraf birlikte: vadesi geçmiş kalan ve ilk açık vade. */
export function firmaVadeOzeti(taksitler: readonly VadeTaksiti[], bugun: string): FirmaVadeOzeti {
  const ozet: FirmaVadeOzeti = { VADELI: bos(), PESIN: bos(), tum: bos() }
  for (const t of taksitler) {
    const kalan = t.remaining_eur_cents ?? 0
    if (!(kalan > 0)) continue
    // Taraf iki değerden biridir (veritabanı kısıtı). Peşin olmayan Konsinye'ye yazılır ki iki
    // parça her zaman toplamı versin (firma listesinde de Konsinye = tümü − Peşin).
    for (const o of [t.side === 'PESIN' ? ozet.PESIN : ozet.VADELI, ozet.tum]) {
      o.acikTaksit += 1
      if (t.due_date < bugun) o.gecikmis += kalan
      if (o.ilkVade === null || t.due_date < o.ilkVade) o.ilkVade = t.due_date
    }
  }
  return ozet
}

/**
 * "Vadesi geçmiş" toplamının altındaki Konsinye / Peşin yazısı — kuralı ve sözü uygulamanın her
 * yerinde tektir (tarafKirilimi / tarafKirilimiMetni): "Konsinye … · Peşin …", "tamamı Konsinye",
 * "tamamı Peşin"; gecikmiş yoksa boş metin. Özet kuralı: boş değilse HER ZAMAN yazılır.
 */
export function firmaGecikmeKirilimi(ozet: FirmaVadeOzeti, para: (kurus: number) => string): string {
  return tarafKirilimiMetni(tarafKirilimi(null, { vadeli: ozet.VADELI.gecikmis, pesin: ozet.PESIN.gecikmis }), para)
}

/** ödendi · vadesi geçti · vadesi bugün · bugünden sonraki 6 gün içinde · daha ileri */
export type TaksitDurumTuru = 'odendi' | 'gecikti' | 'bugun' | 'yakin' | 'ileri'

export interface TaksitDurumu {
  tur: TaksitDurumTuru
  /** "Durum" sütunundaki rozetin yazısı */
  metin: string
}

/**
 * Vade takvimindeki "Durum" rozeti — bugüne göre. Sınırlar takvim hücreleriyle aynıdır:
 * gecikti = vade < bugün; yakın = bugün dahil 7 gün (bugünün kendisi ayrıca "Bugün" yazar).
 * Gecikme gününün yazısı ("12 gün") uygulamanın tek kaynağından gelir (gecikmeMetni). Rozet
 * "Gecikme" değil "Durum" sütununda durduğu için yanına durumu ekler: "12 gün gecikti" —
 * "3 gün kaldı" ve "40 gün sonra" ile aynı kalıp (ekrandaki söz değişmedi).
 */
export function taksitDurumu(t: Pick<VadeTaksiti, 'due_date' | 'remaining_eur_cents'>, bugun: string): TaksitDurumu {
  if (!((t.remaining_eur_cents ?? 0) > 0)) return { tur: 'odendi', metin: 'Ödendi' }
  const fark = gunFarki(bugun, t.due_date) // vade − bugün (gün)
  if (fark < 0) return { tur: 'gecikti', metin: `${gecikmeMetni(-fark)} gecikti` }
  if (fark === 0) return { tur: 'bugun', metin: 'Bugün' }
  if (fark <= 6) return { tur: 'yakin', metin: `${fark} gün kaldı` }
  return { tur: 'ileri', metin: `${fark} gün sonra` }
}
