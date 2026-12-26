import { describe, expect, it } from 'vitest'
import * as XLSX from 'xlsx'
import { bakiyeSayfasi, vadesiGecmisHaritasi } from '@/lib/export/vadesiGecmis'
import { aoaSheet } from '@/lib/export/xlsxUtil'
import { cronKarari, gecePenceresinde, trGunBasiUtc } from '@/lib/geceHesabi'
import { tetikAdi } from '@/lib/kosuEtiketleri'
import { oneriKurus } from '@/lib/odemeTutari'

// 0008 düzeltme paketinin saf yardımcıları.

describe('Excel "Vadesi Geçmiş": bugüne göre, Konsinye ve Peşin birlikte, firma başına', () => {
  const bugun = '2026-09-30'
  const satirlar = [
    { firm_id: 'a', side: 'VADELI', due_date: '2026-09-29', remaining_eur_cents: 1000 }, // dün → gecikmiş
    { firm_id: 'a', side: 'VADELI', due_date: '2026-09-30', remaining_eur_cents: 500 }, // bugün → gecikmemiş
    { firm_id: 'a', side: 'VADELI', due_date: '2026-08-01', remaining_eur_cents: 0 }, // ödenmiş
    { firm_id: 'a', side: 'PESIN', due_date: '2026-01-01', remaining_eur_cents: 700 }, // peşin de sayılır
    { firm_id: 'b', side: 'VADELI', due_date: '2026-07-15', remaining_eur_cents: 250 },
    { firm_id: 'b', side: 'VADELI', due_date: '2026-09-01', remaining_eur_cents: 250 },
    { firm_id: 'b', side: 'PESIN', due_date: '2026-09-30', remaining_eur_cents: 90 }, // peşin, bugün → gecikmemiş
    { firm_id: 'b', side: 'PESIN', due_date: '2026-09-29', remaining_eur_cents: 0 }, // peşin, ödenmiş
    { firm_id: 'c', side: 'PESIN', due_date: '2026-09-29', remaining_eur_cents: 40 }, // yalnız peşin, dün → gecikmiş
    { firm_id: 'c', side: 'PESIN', due_date: '2026-09-10', remaining_eur_cents: 2 },
    { firm_id: 'd', side: 'PESIN', due_date: '2026-09-30', remaining_eur_cents: 60 }, // yalnız bugün vadeli peşin
  ]
  it('iki taraf da: kalan > 0 ve vade < bugün toplanır; Konsinye ve Peşin payı ayrı', () => {
    const h = vadesiGecmisHaritasi(satirlar, bugun)
    expect(h.get('a')).toEqual({ toplam: 1700, vadeli: 1000, pesin: 700 })
    expect(h.get('b')).toEqual({ toplam: 500, vadeli: 500, pesin: 0 })
    expect(h.get('c')).toEqual({ toplam: 42, vadeli: 0, pesin: 42 })
    for (const g of h.values()) expect(g.toplam).toBe(g.vadeli + g.pesin)
    // bir gün sonra: bugün vadeli olanlar da gecikmiş sayılır
    const yarin = vadesiGecmisHaritasi(satirlar, '2026-10-01')
    expect(yarin.get('a')).toEqual({ toplam: 2200, vadeli: 1500, pesin: 700 })
    expect(yarin.get('b')).toEqual({ toplam: 590, vadeli: 500, pesin: 90 })
    expect(yarin.get('d')).toEqual({ toplam: 60, vadeli: 0, pesin: 60 })
  })
  it('gecikmişi olmayan firma haritada yok', () => {
    expect(Array.from(vadesiGecmisHaritasi(satirlar, bugun).keys()).sort()).toEqual(['a', 'b', 'c'])
    // 01.07: yalnız a'nın ocak vadeli peşin borcu gecikmiş
    const temmuz = vadesiGecmisHaritasi(satirlar, '2026-07-01')
    expect(temmuz.get('a')).toEqual({ toplam: 700, vadeli: 0, pesin: 700 })
    expect(Array.from(temmuz.keys())).toEqual(['a'])
    // vadesi bugün olan gecikmiş değildir (peşin tarafında da)
    expect(vadesiGecmisHaritasi(satirlar, '2026-01-01').size).toBe(0)
  })
  // Borç Raporu → "Bakiyeler ve Alacaklar": uç (api/export/borclar) sayfayı bakiyeSayfasi ile kurar.
  // Bakiyeler yukarıdaki taksitlerle tutarlıdır (30.09'da a: peşin 700 + konsinye 1500 açık …).
  const firma = (kod: string) => ({ code_norm: kod, name: `ÖRNEK FİRMA ${kod}` })
  const firmalar = new Map([
    ['a', firma('00 A01')],
    ['b', firma('00 B02')],
    ['c', firma('00 C03')],
    ['d', firma('00 D04')],
    ['e', firma('00 E05')],
    ['f', firma('00 F06')],
  ])
  const bakiye = (firm_id: string, pesin: number, vadeli: number, alacak: number, borc: number, odeme: number) => ({
    firm_id,
    pesin_open_eur_cents: pesin,
    vadeli_open_eur_cents: vadeli,
    credit_eur_cents: alacak,
    total_debt_eur_cents: borc,
    total_paid_eur_cents: odeme,
  })
  // bilerek karışık sırada
  const bakiyeler = [
    bakiye('c', 42, 0, 0, 5000, 4958),
    bakiye('a', 700, 1500, 0, 9000, 6800),
    bakiye('e', 0, 0, 0, 1000, 1000), // borcu da alacağı da yok → sayfada yer almaz
    bakiye('f', 0, 0, 250, 2000, 2250), // yalnız alacağı var
    bakiye('d', 60, 0, 0, 3000, 2940), // açık borcu var, gecikmişi yok (vadesi bugün)
    bakiye('b', 90, 500, 0, 4000, 3410),
  ]
  const BASLIKLAR = ['Firma Kodu', 'Firma', 'Peşin Açık €', 'Konsinye Açık €', 'Vadesi Geçmiş € (30.09.2026)', 'Vadesi Geçmiş Konsinye €', 'Vadesi Geçmiş Peşin €', 'Alacak €', 'Toplam Borç €', 'Toplam Ödeme €']

  it('"Bakiyeler ve Alacaklar" sayfası: vadesi geçmiş iki taraf birlikte, hemen ardından Konsinye ve Peşin payı; dosyadan geri okununca her sütun yerinde', () => {
    const s = bakiyeSayfasi(bakiyeler, firmalar, satirlar, bugun)
    // dosyaya yazılıp geri okunur (uçtaki gibi: aoaSheet + xlsx)
    const kitap = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(kitap, aoaSheet(s.satirlar, s.genislikler), 'Bakiyeler ve Alacaklar')
    const sayfa = XLSX.read(XLSX.write(kitap, { type: 'buffer', bookType: 'xlsx' }), { cellNF: true }).Sheets['Bakiyeler ve Alacaklar']
    expect(XLSX.utils.sheet_to_json(sayfa, { header: 1 })).toEqual([
      BASLIKLAR,
      //                               Peşin  Kons.  Vadesi geçmiş: tümü, Konsinye, Peşin   Alacak  Borç  Ödeme
      ['00 A01', 'ÖRNEK FİRMA 00 A01', 7, 15, 17, 10, 7, 0, 90, 68],
      ['00 B02', 'ÖRNEK FİRMA 00 B02', 0.9, 5, 5, 5, 0, 0, 40, 34.1],
      ['00 C03', 'ÖRNEK FİRMA 00 C03', 0.42, 0, 0.42, 0, 0.42, 0, 50, 49.58],
      ['00 D04', 'ÖRNEK FİRMA 00 D04', 0.6, 0, 0, 0, 0, 0, 30, 29.4],
      ['00 F06', 'ÖRNEK FİRMA 00 F06', 0, 0, 0, 0, 0, 2.5, 20, 22.5],
    ])
    expect(sayfa['!ref']).toBe('A1:J6')
    // yeni sütunlar eskilerle aynı sayı biçiminde; sonraki sütunlar (Alacak …) biçimini korur
    for (const sutun of ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J']) for (const satir of [2, 6]) expect(sayfa[`${sutun}${satir}`], `${sutun}${satir}`).toMatchObject({ t: 'n', z: '#,##0.00' })
    // genişlik her sütun için var; üç "Vadesi Geçmiş" başlığının tamamı görünür (kesilirse ayırt edilemezler)
    expect(s.genislikler).toHaveLength(BASLIKLAR.length)
    for (const i of [4, 5, 6]) expect(s.genislikler[i], BASLIKLAR[i]).toBeGreaterThanOrEqual(BASLIKLAR[i].length)
    // her satırda: iki taraf birlikte = Konsinye payı + Peşin payı (kuruş)
    for (const [, , , , tum, konsinye, pesin] of s.satirlar.slice(1)) expect(Math.round(Number(tum) * 100)).toBe(Math.round(Number(konsinye) * 100) + Math.round(Number(pesin) * 100))
  })
  it('"Bakiyeler ve Alacaklar": rakam ve başlıktaki tarih verilen güne göredir', () => {
    const yarin = bakiyeSayfasi(bakiyeler, firmalar, satirlar, '2026-10-01').satirlar
    expect(yarin[0][4]).toBe('Vadesi Geçmiş € (01.10.2026)')
    expect(yarin.map((r) => r.slice(4, 7)).slice(1)).toEqual([
      [22, 15, 7], // a: bugün vadeli konsinye 500 de gecikti
      [5.9, 5, 0.9], // b: bugün vadeli peşin 90 da gecikti
      [0.42, 0, 0.42],
      [0.6, 0, 0.6], // d: bugün vadeli peşin 60 gecikti
      [0, 0, 0],
    ])
    // taksit yoksa bütün firmalar sıfır yazar; sütun sayısı değişmez
    const bos = bakiyeSayfasi(bakiyeler, firmalar, [], bugun).satirlar
    expect(bos.map((r) => r.length)).toEqual([10, 10, 10, 10, 10, 10])
    expect(bos.slice(1).map((r) => r.slice(4, 7))).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]])
  })
})

describe('gece hesabı yardımcıları', () => {
  const gece = new Date('2026-12-22T00:20:00Z')
  const gunduz = new Date('2026-12-22T10:00:00Z')
  it('gece penceresi: 00:00–01:15 UTC', () => {
    expect(gecePenceresinde(new Date('2026-12-22T00:00:00Z'))).toBe(true)
    expect(gecePenceresinde(new Date('2026-12-22T00:59:59Z'))).toBe(true)
    expect(gecePenceresinde(new Date('2026-12-22T01:14:59Z'))).toBe(true)
    expect(gecePenceresinde(new Date('2026-12-22T01:15:00Z'))).toBe(false)
    expect(gecePenceresinde(new Date('2026-12-21T23:59:59Z'))).toBe(false)
    expect(gecePenceresinde(gunduz)).toBe(false)
  })
  it('CRON_SECRET yoksa uç yalnız gece penceresinde açıktır', () => {
    expect(cronKarari(null, null, gece)).toBe('pencere')
    expect(cronKarari('Bearer herhangi', null, gece)).toBe('pencere')
    expect(cronKarari(null, null, gunduz)).toBe('ret')
    expect(cronKarari('Bearer herhangi', null, gunduz)).toBe('ret')
    expect(cronKarari(null, '', gunduz)).toBe('ret')
  })
  it('CRON_SECRET varsa yalnız doğru Bearer başlığı (pencere fark etmez)', () => {
    for (const an of [gece, gunduz]) {
      expect(cronKarari('Bearer gizli-123', 'gizli-123', an)).toBe('anahtar')
      expect(cronKarari('Bearer gizli-124', 'gizli-123', an)).toBe('ret')
      expect(cronKarari('gizli-123', 'gizli-123', an)).toBe('ret')
      expect(cronKarari('bearer gizli-123', 'gizli-123', an)).toBe('ret')
      expect(cronKarari('Bearer gizli-123 ', 'gizli-123', an)).toBe('ret')
      expect(cronKarari('', 'gizli-123', an)).toBe('ret')
      expect(cronKarari(null, 'gizli-123', an)).toBe('ret')
    }
  })
  it('Türkiye gün başı UTC 21:00 (önceki gün)', () => {
    expect(trGunBasiUtc('2026-10-01')).toBe('2026-09-30T21:00:00.000Z')
    expect(trGunBasiUtc('2027-01-01')).toBe('2026-12-31T21:00:00.000Z')
  })
  it('hesap türü etiketleri', () => {
    expect(tetikAdi('cron')).toBe('gece (otomatik)')
    expect(tetikAdi('manual')).toBe('elle')
    expect(tetikAdi('bilinmeyen')).toBe('bilinmeyen')
  })
})

describe('EUR önerisi: GELEN TL ÷ kur', () => {
  it('930.000 TL, kur 53,5017 → 17.382,63 €', () => expect(oneriKurus(930000, 53.5017)).toBe(1738263))
  it('kur ya da TL yoksa öneri yok', () => {
    expect(oneriKurus(930000, null)).toBeNull()
    expect(oneriKurus(null, 53.5)).toBeNull()
    expect(oneriKurus(0, 53.5)).toBeNull()
    expect(oneriKurus(1000, 0)).toBeNull()
  })
})
