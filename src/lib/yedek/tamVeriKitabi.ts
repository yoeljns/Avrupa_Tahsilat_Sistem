import { createHash } from 'node:crypto'
import * as XLSX from 'xlsx'
import { hucreYazisi } from './hucreYazisi'
import { YEDEK_TABLOLARI, type YedekVerisi } from './kapsam'

/**
 * tamVeriKitabi.ts — "Tam veri" yedeği: tablo başına bir sayfa, başlık satırı sütun adları.
 * Boş veritabanına geri yüklenir (betikler/geri-yukle.mjs; README → "Yedekten geri yükleme").
 *
 * BİÇİM (betik buna dayanır; değişirse ikisi birlikte değişir)
 *  * "Tablolar" sayfası: geri yükleme sırası, kayıt sayısı, tablonun nasıl yükleneceği ve içeriğinin
 *    özeti. Özet tutmazsa betik yüklemez: Excel dosyasının kendi bozulma denetimini SheetJS yapmaz.
 *  * Hücre YOK = boş (NULL); boş YAZI = ''. Tarihler ISO yazısı, jsonb ve dizi sütunları JSON
 *    yazısıdır: Excel'in kendi tarih / sayı çevrimleri değeri değiştiremez.
 *  * Excel hücresine sığmayan (ya da orada bozulan) yazı parçalanıp "Uzun metinler" sayfasına
 *    yazılır; hücrede yerini tutan işaret durur.
 *
 * Sayfalar SheetJS ile yazılır (exceljs değil): yüz binlerce hücrede birkaç kat hızlıdır.
 */

export const UZUN_ISARETI = /^⟦uzun metin (\d+)⟧$/
const uzunIsareti = (no: number) => `⟦uzun metin ${no}⟧`

/** Excel hücresi en çok 32.767 karakter alır */
const HUCRE_SINIRI = 32_767

/**
 * Yazıyı parçalar: çift birimli karakteri (ör. emoji) bölmez, \r'den sonra hep böler (SheetJS aynı
 * hücredeki "\r\n"yi okurken "\n" yapar). Parça, kaçışlarla büyüse de hücreye sığar.
 */
function parcala(yazi: string): string[] {
  return yazi.split(/(?<=\r)/).flatMap((p) => p.match(/[\s\S]{1,4000}/gu) ?? [])
}

export interface TamVeriBilgisi {
  /** 'YYYY-AA-GG SS:DD' — yedeğin alındığı an (Türkiye) */
  alindi: string
}

export function tamVeriKitabi(veri: YedekVerisi, bilgi: TamVeriBilgisi): Buffer {
  const uzunlar: [number, number, string][] = []
  let uzunSayisi = 0
  const hucre = (d: unknown): unknown => {
    if (typeof d !== 'string') return d
    const yazi = hucreYazisi(d)
    if (yazi.length <= HUCRE_SINIRI && !d.includes('\r') && !UZUN_ISARETI.test(d)) return yazi
    const no = ++uzunSayisi
    parcala(d).forEach((p, i) => uzunlar.push([no, i + 1, hucreYazisi(p)]))
    return uzunIsareti(no)
  }

  const wb = XLSX.utils.book_new()
  const ekle = (ad: string, satirlar: unknown[][], genislikler: number[]) => {
    const ws = XLSX.utils.aoa_to_sheet(satirlar)
    ws['!cols'] = genislikler.map((wch) => ({ wch }))
    XLSX.utils.book_append_sheet(wb, ws, ad)
  }

  ekle(
    'Bilgi',
    [
      ['Avrupa Tahsilat Sistemi — tam veri yedeği'],
      ['Alındığı an (Türkiye)', bilgi.alindi],
      [],
      ['Bu dosya müşteri verisi içerir; yalnız yetkili kişilerle paylaşın.'],
      ['Geri yüklenebilmesi için olduğu gibi saklayın: hücre, başlık ya da sayfa adı değiştirmeyin.'],
      ['Tutarlar kuruştur ("…_cents": 12345 = 123,45 €). Anlar UTC yazılır (Türkiye = UTC + 3 saat).'],
      ['Şifreler, oturumlar ve giriş denemeleri yedekte yoktur. Hesap sonuçları da yoktur: geri yüklemeden sonra "Yeniden Hesapla" ile oluşur.'],
    ],
    [24, 24],
  )
  ekle(
    'Tablolar',
    [
      ['tablo', 'aciklama', 'kayit', 'geri_yukleme', 'ozet'],
      ...YEDEK_TABLOLARI.map((t) => {
        const { sutunlar, satirlar } = tabloyuAl(veri, t.tablo)
        return [t.tablo, t.aciklama, satirlar.length, t.geriYukleme, tabloOzeti(t.tablo, t.geriYukleme, sutunlar, satirlar)]
      }),
    ],
    [22, 34, 10, 14, 66],
  )
  for (const { tablo } of YEDEK_TABLOLARI) {
    const { sutunlar, satirlar } = tabloyuAl(veri, tablo)
    ekle(tablo, [sutunlar, ...satirlar.map((s) => s.map(hucre))], sutunlar.map((s) => Math.max(12, s.length + 2)))
  }
  if (uzunlar.length > 0) ekle('Uzun metinler', [['no', 'parca', 'metin'], ...uzunlar], [6, 6, 100])

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true, bookSST: true }) as Buffer
}

/**
 * Tablonun içeriğinin özeti (SHA-256). Boş yazı ile boş hücre aynı sayılır: dosya Excel'de açılıp
 * kaydedilirse boş yazılı hücreler düşer.
 */
function tabloOzeti(tablo: string, geriYukleme: string, sutunlar: string[], satirlar: unknown[][]): string {
  const ozet = createHash('sha256').update(JSON.stringify([tablo, geriYukleme, sutunlar]))
  for (const s of satirlar) ozet.update(JSON.stringify(sutunlar.map((_, i) => (s[i] === undefined || s[i] === '' ? null : s[i]))))
  return ozet.digest('hex')
}

function tabloyuAl(veri: YedekVerisi, tablo: string): YedekVerisi[string] {
  const t = veri[tablo]
  if (!t) throw new Error(`Tam veri yedeği: ${tablo} tablosu okunmamış.`)
  return t
}
