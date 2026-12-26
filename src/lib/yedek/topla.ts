import type { SupabaseClient } from '@supabase/supabase-js'
import { kitapYaz } from '@/lib/export/exceljsYaz'
import { vadeliBakiyelerPlanlari } from '@/lib/export/vadeliBakiyeler'
import { eur, todayISO, trDate, trDateTime } from '@/lib/format'
import { bakiyeVerisi, type BakiyeVerisi } from '@/lib/queries'
import { YEDEK_TABLOLARI, kapsamDisiniCikar, nesneler, type YedekVerisi } from './kapsam'
import { odemeKitabiPlanlari, type YedekOdemesi } from './odemeKitabi'
import { tamVeriKitabi } from './tamVeriKitabi'

/**
 * topla.ts — Yedeğin üç dosyası: gelen ödemeler, "Vadeli Bakiyeler", tam veri.
 * Veri servis rolüyle okunur (bütün firmalar); çağıran, yetkiyi önceden denetlemiş olmalıdır.
 *
 * İçe aktarma tek işlem değildir: kayıtlar yazılır → parti "committed" olur → borçlar yeniden
 * hesaplanır. Yedek iki adımın arasında okunursa dosyalar birbirini tutmaz. Bu durum veriden
 * anlaşılır (bitmemisAktarma), bitmesi beklenip yeniden okunur; bitmezse yedek uyarısıyla gider.
 */

/** Bitmemiş içe aktarma en çok bu kadar okumayla, bu aralıkla beklenir (toplam bir dakika) */
const EN_COK_OKUMA = 7
const OKUMA_ARASI_MS = 10_000

export interface YedekDosyasi {
  ad: string
  icerik: Buffer
}

/** E-postanın gövdesi ve yedek listesindeki özet (yedekler.ozet) */
export interface YedekOzeti {
  /** Verinin okunduğu an */
  alindi: string
  /** Bitmemiş bir içe aktarmanın ortasında okunduysa ne yapılacağı; yoksa null */
  uyari: string | null
  firma: number
  irsaliye: number
  taksit: number
  odeme: number
  /** 31/12 devir kayıtları hariç en son irsaliye tarihi (ISO gün) */
  son_irsaliye_tarihi: string | null
  son_irsaliye_yukleme: string | null
  son_odeme_tarihi: string | null
  /** Açık borç, iki taraf (kuruş) */
  kalan_vadeli: number
  kalan_pesin: number
}

/** '2026-12-25' + '18:30' → '2026-12-25_1830' */
export const dosyaEki = (gun: string, saat: string) => `${gun}_${saat.replace(':', '')}`

const YENIDEN_AL = 'Yönetim → Yedek ve hatırlatmalar sayfasından "Şimdi yedek gönder"e basın.'

/** Veri bitmemiş bir içe aktarmanın ortasında mı okundu? Bütünse null. `sonHesap`: borç tablosunun dayandığı hesabın bitişi. */
export function bitmemisAktarma(veri: YedekVerisi, sonHesap: string | null): string | null {
  const partiler = nesneler(veri.import_batches)
  const bitmeyen = new Set(partiler.filter((p) => p.status !== 'committed').map((p) => p.id))
  const yarim = (tablo: string) => {
    const sutun = veri[tablo].sutunlar.indexOf('last_import_batch_id')
    return veri[tablo].satirlar.filter((s) => bitmeyen.has(s[sutun])).length
  }
  const [irsaliye, odeme] = [yarim('invoices'), yarim('payments')]
  if (irsaliye + odeme > 0) {
    const kayitlar = [irsaliye && `${irsaliye} irsaliye`, odeme && `${odeme} ödeme`].filter(Boolean).join(', ')
    return `Bu yedek, tamamlanmamış bir içe aktarmanın kayıtlarını da taşıyor (${kayitlar}); dosyalar eksik olabilir. İçe aktarma bitince ${YENIDEN_AL}`
  }
  // Bayi listesi borcu değiştirmez, hesabı da yenilemez
  const sonAktarma = Math.max(0, ...partiler.filter((p) => p.kind !== 'bayiler' && p.committed_at).map((p) => Date.parse(String(p.committed_at))))
  if (sonAktarma <= (sonHesap ? Date.parse(sonHesap) : 0)) return null
  return `Son içe aktarmadan sonraki borç hesabı bitmemişti; kalan borçlar eski olabilir. Pano'da "Yeniden Hesapla"ya, sonra ${YENIDEN_AL}`
}

interface Okunan {
  bakiye: BakiyeVerisi
  veri: YedekVerisi
  alindi: Date
  uyari: string | null
}

async function oku(admin: SupabaseClient): Promise<Okunan> {
  // Borç tablosu ÖNCE okunur: arada tamamlanan bir içe aktarma tam veride görünür, eski kalan hesap ele verir
  const bakiye = await bakiyeVerisi(admin, 'VADELI', true)
  const alindi = new Date()
  const { data, error } = await admin.rpc('rpc_yedek_verisi', { p_tablolar: YEDEK_TABLOLARI.map((t) => t.tablo) })
  if (error) throw new Error(`Yedek verisi okunamadı: ${error.message}`)
  const veri = kapsamDisiniCikar(data as YedekVerisi)
  return { bakiye, veri, alindi, uyari: bitmemisAktarma(veri, bakiye.tazelik?.son_hesap ?? null) }
}

const bekleyin = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Değerlerin en büyüğü (ISO tarih ve anlar metin olarak sıralanır) */
const enSon = (degerler: unknown[]): string | null => degerler.reduce<string | null>((en, d) => (typeof d === 'string' && (en === null || d > en) ? d : en), null)

export async function yedekHazirla(admin: SupabaseClient, adim: { gun: string; saat: string }, bekle = bekleyin): Promise<{ dosyalar: YedekDosyasi[]; ozet: YedekOzeti }> {
  let okunan = await oku(admin)
  for (let n = 1; okunan.uyari !== null && n < EN_COK_OKUMA; n++) {
    await bekle(OKUMA_ARASI_MS)
    okunan = await oku(admin)
  }
  const { bakiye, veri, alindi, uyari } = okunan

  const firmaKodlari = new Map(nesneler(veri.firms).map((f) => [String(f.id), String(f.code_norm)]))
  const odemeler = nesneler(veri.payments) as unknown as YedekOdemesi[]
  const ek = dosyaEki(adim.gun, adim.saat)
  const dosyalar = [
    { ad: `gelen-odemeler_${ek}.xlsx`, icerik: await kitapYaz(odemeKitabiPlanlari(odemeler, firmaKodlari)) },
    { ad: `vadeli-bakiyeler_${ek}.xlsx`, icerik: await kitapYaz(vadeliBakiyelerPlanlari(bakiye, todayISO(alindi), undefined, alindi).planlar) },
    { ad: `tam-veri_${ek}.xlsx`, icerik: tamVeriKitabi(veri, { alindi: trDateTime(alindi.toISOString()) }) },
  ]

  const taksitler = nesneler(veri.installments)
  const kalan = (taraf: string) => taksitler.reduce((t, x) => t + (x.side === taraf ? Number(x.remaining_eur_cents ?? 0) : 0), 0)
  return {
    dosyalar,
    ozet: {
      alindi: alindi.toISOString(),
      uyari,
      firma: veri.firms.satirlar.length,
      irsaliye: veri.invoices.satirlar.length,
      taksit: taksitler.length,
      odeme: odemeler.length,
      son_irsaliye_tarihi: enSon(nesneler(veri.invoices).map((x) => !x.is_31_12 && x.invoice_date)),
      son_irsaliye_yukleme: enSon(nesneler(veri.import_batches).map((p) => p.kind === 'irsaliye' && p.status === 'committed' && p.committed_at)),
      son_odeme_tarihi: enSon(odemeler.map((o) => o.islem_tarihi))?.slice(0, 10) ?? null,
      kalan_vadeli: kalan('VADELI'),
      kalan_pesin: kalan('PESIN'),
    },
  }
}

/** Özetin okunur satırları (e-posta gövdesi) */
export function ozetSatirlari(o: YedekOzeti): string[] {
  const adet = (n: number) => n.toLocaleString('tr-TR')
  return [
    ...(o.uyari ? [`DİKKAT: ${o.uyari}`, ''] : []),
    `Kayıt sayıları: ${adet(o.firma)} firma, ${adet(o.irsaliye)} irsaliye, ${adet(o.taksit)} taksit, ${adet(o.odeme)} ödeme`,
    o.son_irsaliye_yukleme ? `Son irsaliye tarihi: ${trDate(o.son_irsaliye_tarihi)} (dosya ${trDateTime(o.son_irsaliye_yukleme)} yüklendi)` : 'Henüz irsaliye dosyası yüklenmemiş.',
    `Son ödeme tarihi: ${trDate(o.son_odeme_tarihi)}`,
    `Toplam kalan borç: ${eur(o.kalan_vadeli + o.kalan_pesin)} (Konsinye ${eur(o.kalan_vadeli)}, Peşin ${eur(o.kalan_pesin)})`,
  ]
}
