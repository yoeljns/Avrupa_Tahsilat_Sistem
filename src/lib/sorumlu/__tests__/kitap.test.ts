import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { bakiyeModeliKur, type BakiyeHucreSatiri } from '@/lib/bakiye/model'
import { kitapYaz } from '@/lib/export/exceljsYaz'
import { vadeliBakiyelerPlani } from '@/lib/bakiye/sayfaPlani'
import { VARSAYILAN_KATEGORILER } from '@/lib/kategoriMeta'
import { EN_COK_DOSYA_MB, dosyaOku, dosyaRedNedeni } from '@/lib/sorumlu/dosya'
import { sayfaIzgarasi, varsayilanSayfa, type HamSayfa } from '@/lib/sorumlu/kitap'
import { EN_COK_SATIR, satirlariAyir, sutunlariBul } from '@/lib/sorumlu/liste'

// Bütün adlar uydurmadır.

const tampon = (b: Uint8Array): ArrayBuffer => new Uint8Array(b).buffer
function kitap(sayfalar: Array<{ ad: string; veri: unknown[][]; gizli?: boolean; birlesim?: string[] }>, tur: 'xlsx' | 'xlsm' = 'xlsx'): ArrayBuffer {
  const wb = XLSX.utils.book_new()
  for (const s of sayfalar) {
    const ws = XLSX.utils.aoa_to_sheet(s.veri)
    if (s.birlesim) ws['!merges'] = s.birlesim.map((b) => XLSX.utils.decode_range(b))
    XLSX.utils.book_append_sheet(wb, ws, s.ad)
  }
  wb.Workbook = { Sheets: sayfalar.map((s) => ({ name: s.ad, Hidden: s.gizli ? 1 : 0 })) }
  return tampon(XLSX.write(wb, { type: 'buffer', bookType: tur }) as Uint8Array)
}
async function oku(veri: ArrayBuffer): Promise<HamSayfa[]> {
  const r = await dosyaOku(veri)
  if (!r.ok) throw new Error(r.ileti)
  expect(r.atlanan).toEqual([])
  return r.sayfalar
}
const hicbiri = () => false

describe('uygulamanın kendi "Vadeli Bakiyeler" Excel’i', () => {
  const h = (fi: number, vade: string, borc: number, kalan: number): BakiyeHucreSatiri => [fi, 'VADELI', 'KONSINYE', vade, borc, kalan, 1, false]
  const model = bakiyeModeliKur(
    {
      firmalar: [
        { id: 'f1', kod: '34 K02', ad: 'ÖRNEK BOYA LTD', sorumlu: 'ALİ' },
        { id: 'f2', kod: '34 B01', ad: 'DENEME YAPI', sorumlu: 'ALİ' },
        { id: 'f3', kod: '06 Ç01', ad: 'ÇINAR OTO', sorumlu: null },
      ],
      hucreler: [h(0, '2026-10-05', 200000, 60000), h(1, '2026-11-05', 100000, 100000), h(2, '2026-12-05', 50000, 50000)],
      kategoriler: VARSAYILAN_KATEGORILER,
    },
    '2026-11-11',
  )

  it('sayfa, başlık satırı ve iki sütun kendiliğinden bulunur; toplam satırları veri sayılmaz', async () => {
    const sayfalar = await oku(tampon(await kitapYaz([vadeliBakiyelerPlani(model, 'SON İRSALİYE: 01.11.2026')])))
    const sayfa = varsayilanSayfa(sayfalar, [])!
    expect(sayfa.ad).toBe('Vadeli Bakiyeler')
    const izgara = sayfaIzgarasi(sayfa)
    const sutunlar = sutunlariBul(izgara, hicbiri)!
    expect(sutunlar).toEqual({ baslik: 2, firma: 2, sorumlu: 0 })
    const liste = satirlariAyir(izgara, sutunlar)
    expect(liste.satirlar.map((s) => [s.firma, s.sorumlu]).sort()).toEqual([
      ['DENEME YAPI', 'ALİ'],
      ['ÇINAR OTO', ''],
      ['ÖRNEK BOYA LTD', 'ALİ'],
    ].sort())
    expect(liste.yoksayilan.map((s) => s.neden)).toContain('toplam')
    // satır numarası Excel'dekiyle aynı: veri 4. satırda başlar
    expect(Math.min(...liste.satirlar.map((s) => s.satirNo))).toBe(4)
  })
})

describe('dosya okuma', () => {
  it('.xlsm ve .xlsx; sayfa 1. satırdan ve A sütunundan başlamasa da yerler Excel’dekiyle aynı', async () => {
    for (const tur of ['xlsx', 'xlsm'] as const) {
      const wb = XLSX.utils.book_new()
      const ws = XLSX.utils.sheet_add_aoa({}, [['Firma', 'Sorumlu'], ['ÖRNEK', 'ALİ']], { origin: 'C4' })
      XLSX.utils.book_append_sheet(wb, ws, 'Liste')
      const [sayfa] = await oku(tampon(XLSX.write(wb, { type: 'buffer', bookType: tur }) as Uint8Array))
      const izgara = sayfaIzgarasi(sayfa)
      const sutunlar = sutunlariBul(izgara, hicbiri)!
      expect(sutunlar).toEqual({ baslik: 3, firma: 2, sorumlu: 3 })
      expect(satirlariAyir(izgara, sutunlar).satirlar).toEqual([{ satirNo: 5, firma: 'ÖRNEK', sorumlu: 'ALİ' }])
    }
  })

  it('dikey birleştirilmiş sorumlu kapsadığı satırlara yazılır; yatay birleşime dokunulmaz', async () => {
    const [sayfa] = await oku(
      kitap([{ ad: 'Liste', veri: [['BAŞLIK'], ['SORUMLU', 'FİRMA'], ['ALİ', 'BİR'], ['', 'İKİ'], ['', 'ÜÇ'], ['VELİ', 'DÖRT']], birlesim: ['A1:B1', 'A3:A5'] }]),
    )
    const izgara = sayfaIzgarasi(sayfa)
    expect(izgara[0]).toEqual(['BAŞLIK'])
    expect(satirlariAyir(izgara, sutunlariBul(izgara, hicbiri)!).satirlar.map((s) => `${s.firma}:${s.sorumlu}`)).toEqual(['BİR:ALİ', 'İKİ:ALİ', 'ÜÇ:ALİ', 'DÖRT:VELİ'])
  })

  it('hem yana hem aşağı birleştirilmiş alan (iki satırlık sayfa başlığı) aşağı yazılmaz', async () => {
    const [sayfa] = await oku(kitap([{ ad: 'Liste', veri: [['LİSTE', ''], ['', ''], ['FİRMA', 'SORUMLU'], ['BİR', 'ALİ']], birlesim: ['A1:B2'] }]))
    const izgara = sayfaIzgarasi(sayfa)
    expect(izgara[1].join('')).toBe('')
    expect(satirlariAyir(izgara, sutunlariBul(izgara, hicbiri)!).satirlar).toEqual([{ satirNo: 4, firma: 'BİR', sorumlu: 'ALİ' }])
  })

  it('sayfa seçimi: tanıdık ad > tanınan başlık > ilk görünür; gizli sayfa kendiliğinden seçilmez', async () => {
    const liste = [['FİRMA', 'SORUMLU'], ['ÖRNEK', 'ALİ']]
    const ad = async (...s: Parameters<typeof kitap>[0]) => varsayilanSayfa(await oku(kitap(s)), [])?.ad ?? null
    expect(await ad({ ad: 'Notlar', veri: [['x']] }, { ad: 'Atama', veri: liste }, { ad: 'VADELİ BAKİYELER', veri: liste })).toBe('VADELİ BAKİYELER')
    expect(await ad({ ad: 'Notlar', veri: [['x']] }, { ad: 'Atama', veri: liste })).toBe('Atama')
    expect(await ad({ ad: 'Gizli', veri: liste, gizli: true }, { ad: 'Notlar', veri: [['x']] })).toBe('Notlar')
    expect(await ad({ ad: 'Vadeli Bakiyeler', veri: liste, gizli: true }, { ad: 'Atama', veri: liste })).toBe('Atama')
  })

  it('emin olunamayan yerde sayfayı kullanıcı seçer: yalnız gizli sayfa varsa ya da bir sayfa okunamadıysa', async () => {
    const sayfa = (ad: string, gizli = false): HamSayfa => ({ ad, gizli, hucreler: [['FİRMA', 'SORUMLU'], ['ÖRNEK', 'ALİ']], birlesimler: [] })
    expect(varsayilanSayfa([sayfa('Gizli', true)], [])).toBeNull()
    expect(varsayilanSayfa([sayfa('Atama')], ['Uzun'])).toBeNull()
    // aranan sayfa okunduysa atlanan başka sayfanın önemi yok
    expect(varsayilanSayfa([sayfa('Atama'), sayfa('Vadeli Bakiyeler')], ['Uzun'])?.ad).toBe('Vadeli Bakiyeler')
    expect(varsayilanSayfa([], [])).toBeNull()
  })

  it('sayı ve formül hücreleri de metin olarak okunur (formülün kayıtlı sonucu)', async () => {
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet([['KOD', 'SORUMLU'], [3401, 'ALİ']])
    ws['A3'] = { t: 's', v: 'ÖRNEK', f: 'CONCATENATE("ÖR","NEK")' }
    ws['B3'] = { t: 's', v: 'VELİ' }
    ws['!ref'] = 'A1:B3'
    XLSX.utils.book_append_sheet(wb, ws, 'Liste')
    const [sayfa] = await oku(tampon(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Uint8Array))
    expect(sayfaIzgarasi(sayfa)).toEqual([['KOD', 'SORUMLU'], ['3401', 'ALİ'], ['ÖRNEK', 'VELİ']])
  })

  it('boş sayfa listelenmez', async () => {
    expect((await oku(kitap([{ ad: 'Boş', veri: [] }, { ad: 'Liste', veri: [['FİRMA', 'SORUMLU'], ['ÖRNEK', 'ALİ']] }]))).map((s) => s.ad)).toEqual(['Liste'])
  })

  it('yalnız biçimi olan uzak hücreler sayfayı uzatmaz (biçimi son satıra taşmış dosyalar)', async () => {
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet([['FİRMA', 'SORUMLU'], ['ÖRNEK', 'ALİ']])
    ws['B9000'] = { t: 's', v: '' }
    ws['!ref'] = 'A1:B9000'
    XLSX.utils.book_append_sheet(wb, ws, 'Liste')
    const [sayfa] = await oku(tampon(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Uint8Array))
    expect(sayfa.hucreler).toHaveLength(2)
  })

  it('satır sınırı: çok uzun sayfa okunmaz ama ADI döner; geriye sayfa kalmazsa açık ileti', async () => {
    const uzun = Array.from({ length: EN_COK_SATIR + 1 }, (_, i) => [`F${i}`, 'ALİ'])
    const r = await dosyaOku(kitap([{ ad: 'Uzun', veri: uzun }]))
    expect(r).toEqual({ ok: false, ileti: expect.stringContaining('5.000') })
    const karma = await dosyaOku(kitap([{ ad: 'Uzun', veri: uzun }, { ad: 'Kısa', veri: [['a', 'b']] }]))
    expect(karma).toMatchObject({ ok: true, sayfalar: [{ ad: 'Kısa' }], atlanan: ['Uzun'] })
    // sınırdaki sayfa okunur
    expect(await dosyaOku(kitap([{ ad: 'Tam', veri: uzun.slice(1) }]))).toMatchObject({ ok: true, atlanan: [] })
  })
})

describe('açılmayan dosyalar: açık ileti, çökme yok', () => {
  const bayt = (...b: number[]) => new Uint8Array(b)

  it('boş, çok büyük, şifreli / .xls, Excel olmayan, bozuk', async () => {
    expect(dosyaRedNedeni(bayt())).toBe('Dosya boş.')
    const buyuk = new Uint8Array(EN_COK_DOSYA_MB * 1024 * 1024 + 1)
    buyuk.set([0x50, 0x4b, 0x03, 0x04])
    expect(dosyaRedNedeni(buyuk)).toContain('15 MB')
    expect(dosyaRedNedeni(bayt(0xd0, 0xcf, 0x11, 0xe0, 0xa1))).toContain('.xls')
    expect(dosyaRedNedeni(new TextEncoder().encode('firma;sorumlu'))).toContain('Excel dosyası değil')
    expect(dosyaRedNedeni(bayt(0x50, 0x4b, 0x03, 0x04, 0, 0))).toBeNull()
    expect(await dosyaOku(tampon(bayt(0x50, 0x4b, 0x03, 0x04, 1, 2, 3)))).toEqual({ ok: false, ileti: expect.stringContaining('okunamadı') })
  })
})
