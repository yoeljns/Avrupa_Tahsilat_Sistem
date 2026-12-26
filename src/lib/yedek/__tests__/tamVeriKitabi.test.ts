import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { yedekOku } from '../../../../betikler/geri-yukle.mjs'
import { YEDEK_TABLOLARI, type YedekVerisi } from '../kapsam'
import { tamVeriKitabi } from '../tamVeriKitabi'

// Dosya ↔ geri yükleme betiği: veritabanı gerektirmeyen uç durumlar. Asıl gidiş-dönüş:
// src/lib/__tests__/yedekVeri.int.test.ts.

const veriyle = (yazilar: (string | null)[]): YedekVerisi =>
  Object.fromEntries(YEDEK_TABLOLARI.map(({ tablo }) => [tablo, { sutunlar: ['id', 'yazi'], satirlar: tablo === 'firms' ? yazilar.map((y, i) => [i, y]) : [] }]))

const gidisDonus = (yazilar: (string | null)[]) => {
  const dosya = tamVeriKitabi(veriyle(yazilar), { alindi: '2026-12-26 12:00' })
  const firmalar = yedekOku(dosya).find((t) => t.tablo === 'firms')!
  return { dosya, okunan: firmalar.satirlar.map((s) => s[1] ?? null) }
}

describe('tam veri kitabı', () => {
  it('Excel hücresinin sınırındaki yazı kaybolmaz: sığan hücrede, bir karakter uzunu ayrı sayfadadır', () => {
    const sigan = 'a'.repeat(32_767)
    const uzun = 'b'.repeat(32_768)
    const { dosya, okunan } = gidisDonus([sigan, uzun])
    expect(okunan.map((y) => y?.length)).toEqual([32_767, 32_768])
    expect(okunan).toEqual([sigan, uzun])
    const kitap = XLSX.read(dosya, { type: 'buffer' })
    expect(kitap.Sheets.firms.B2.v).toBe(sigan)
    expect(kitap.Sheets.firms.B3.v).toBe('⟦uzun metin 1⟧')
    const metinler = XLSX.utils.sheet_to_json<unknown[]>(kitap.Sheets['Uzun metinler'], { header: 1 }).slice(1)
    expect(metinler.map((s) => s[1])).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  })

  it('tek parçalık özel yazı da yerine döner; özel yazı yoksa ek sayfa açılmaz', () => {
    expect(gidisDonus(['⟦uzun metin 1⟧']).okunan).toEqual(['⟦uzun metin 1⟧'])
    const { dosya, okunan } = gidisDonus(['düz', '', null])
    expect(okunan).toEqual(['düz', '', null])
    expect(XLSX.read(dosya, { type: 'buffer', bookSheets: true }).SheetNames).toEqual(['Bilgi', 'Tablolar', ...YEDEK_TABLOLARI.map((t) => t.tablo)])
  })

  it('kaçış dizisine benzeyen yazı ve görünmez karakter olduğu gibi döner', () => {
    const yazilar = ['TEKLIF_X2026_SON.XLS', '_X0041_', '_X005F_', '_x005F_X0041_', '_x0041\u0001', '_x0041_x0042_', '__x0041_', '_x00e7_', 'a\u000Bb\u001Fc\u007F', '\uFFFE\uFFFF', '\r', 'x\r\n_x000D_']
    expect(gidisDonus(yazilar).okunan).toEqual(yazilar)
    // Zor parçaların rastgele (ama her koşuda aynı) dizilişleri
    const PARCA = ['_', 'x', 'X', '0', '0041', '005F', '000D', 'a', '\r', '\n', '\u0001', '\u000B', '\u007F', '&', '<', ' ', 'ş', '😀']
    let t = 7
    const rastgele = () => (t = (t * 48_271) % 2_147_483_647) / 2_147_483_647
    const karisik = Array.from({ length: 3000 }, () => Array.from({ length: 1 + Math.floor(rastgele() * 9) }, () => PARCA[Math.floor(rastgele() * PARCA.length)]).join(''))
    expect(gidisDonus(karisik).okunan).toEqual(karisik)
  })

  describe('bozulmuş ya da elle değiştirilmiş dosya yüklenmez', () => {
    const UZUN = 'ab'.repeat(20_000)
    const dosya = tamVeriKitabi(veriyle(['bir', '', UZUN, null]), { alindi: '' })
    type Sayfa = unknown[][]
    /** Dosyayı başka bir programda açılıp kaydedilmiş gibi yazar; `degis` sayfaların satırlarını değiştirir */
    const kaydet = (degis: (sayfalar: Map<string, Sayfa>) => void) => {
      const eski = XLSX.read(dosya, { type: 'buffer', raw: true })
      const sayfalar = new Map(eski.SheetNames.map((ad) => [ad, XLSX.utils.sheet_to_json<unknown[]>(eski.Sheets[ad], { header: 1, raw: true })]))
      degis(sayfalar)
      const yeni = XLSX.utils.book_new()
      for (const [ad, satirlar] of sayfalar) XLSX.utils.book_append_sheet(yeni, XLSX.utils.aoa_to_sheet(satirlar), ad)
      return XLSX.write(yeni, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    }
    const cikar = (sayfalar: Map<string, Sayfa>, ad: string, sira: number) => sayfalar.set(ad, sayfalar.get(ad)!.toSpliced(sira, 1))

    it('değiştirilmeden kaydedilen dosya okunur: boş yazı, boş hücre olarak dönse bile', () => {
      const firmalar = yedekOku(kaydet((s) => s.set('firms', s.get('firms')!.map((r) => r.map((d) => (d === '' ? undefined : d)))))).find((t) => t.tablo === 'firms')!
      expect(firmalar.satirlar.map((s) => s[1] ?? null)).toEqual(['bir', null, UZUN, null])
    })

    it.each<[string, (s: Map<string, Sayfa>) => void, RegExp]>([
      ['tek hücre', (s) => void (s.get('firms')![1][0] = 9), /"firms" sayfasının içeriği yedek alındığı günkü gibi değil.*Hiçbir şey yüklenmedi/],
      ['sütun başlığı', (s) => void (s.get('payments')![0][1] = 'baska'), /"payments" sayfasının içeriği/],
      ['yükleme kuralı', (s) => void (s.get('Tablolar')![1][3] = 'ekle'), /"profiles" sayfasının içeriği/],
      ['silinen satır', (s) => void cikar(s, 'firms', 1), /"firms" sayfasında 3 kayıt var, "Tablolar" sayfası 4 diyor/],
      ['"Tablolar"dan silinen ilk satır', (s) => void cikar(s, 'Tablolar', 1), /"Tablolar" sayfasında "profiles" satırı yok/],
      ['"Tablolar"dan silinen ara satır', (s) => void cikar(s, 'Tablolar', 9), /"Tablolar" sayfasında "payments" satırı yok/],
      ['silinen sayfa', (s) => void s.delete('firms'), /"firms" sayfası yok/],
      ['uzun metnin bir parçası', (s) => void cikar(s, 'Uzun metinler', 3), /"firms" sayfasının içeriği/],
      ['uzun metinlerin hepsi', (s) => void s.delete('Uzun metinler'), /1 numaralı metin yok/],
    ])('%s', (_ad, degis, ileti) => expect(() => yedekOku(kaydet(degis))).toThrow(ileti))

    it('Excel dosyası olmayan ya da yarısı inmiş dosya', () => {
      expect(() => yedekOku(dosya.subarray(0, dosya.length / 2))).toThrow('Dosya açılamadı')
      expect(() => yedekOku(Buffer.from('<html>'))).toThrow(/sayfası yok|Dosya açılamadı/)
    })
  })

  it('betik bütün tabloları, sırasıyla ve yükleme kuralıyla okur (hesaplar dahil)', () => {
    const okunan = yedekOku(tamVeriKitabi(veriyle([]), { alindi: '' }))
    expect(okunan.map((t) => [t.tablo, t.aciklama, t.geriYukleme, t.satirlar.length])).toEqual(YEDEK_TABLOLARI.map((t) => [t.tablo, t.aciklama, t.geriYukleme, 0]))
  })

  it('dosya sıkıştırılmıştır (e-posta sınırı)', () => {
    // Zip'in ilk kaydının başlığı: 8 = deflate, 0 = sıkıştırmasız
    expect(gidisDonus(['yazı']).dosya.readUInt16LE(8)).toBe(8)
  })

  it('okunmamış tabloyla dosya yazılmaz', () => {
    const { payments, ...eksik } = veriyle([])
    expect(payments.satirlar).toEqual([])
    expect(() => tamVeriKitabi(eksik, { alindi: '' })).toThrow('payments tablosu okunmamış')
  })
})
