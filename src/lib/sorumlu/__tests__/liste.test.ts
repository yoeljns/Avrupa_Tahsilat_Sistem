import { describe, expect, it } from 'vitest'
import { ayracBul, satirlariAyir, sutunlariBul, yapistirilaniOku } from '@/lib/sorumlu/liste'

const hicbiri = () => false
const sorumlular = (...adlar: string[]) => (m: string) => adlar.includes(m)

describe('yapıştırılan metin → ızgara', () => {
  it('Excel’den kopyalanan sekmeli metin; satır sonu biçimi ve sondaki boş satır önemsiz', () => {
    const beklenen = [
      ['ÖRNEK BOYA', 'ALİ'],
      ['DENEME YAPI', 'VELİ'],
    ]
    for (const son of ['\n', '\r\n', '\r']) expect(yapistirilaniOku(['ÖRNEK BOYA\tALİ', 'DENEME YAPI\tVELİ', '', ''].join(son))).toEqual(beklenen)
  })

  it('hücre içi boşluk ve satır sonu düzelir; tırnaklı hücre bölünmez', () => {
    expect(yapistirilaniOku('"ÖRNEK\nBOYA"\t ALİ \n"A ""B"" C"\tVELİ')).toEqual([
      ['ÖRNEK BOYA', 'ALİ'],
      ['A "B" C', 'VELİ'],
    ])
  })

  it('hücre ortasındaki tırnak olduğu gibi kalır (1/2" gibi)', () => {
    expect(yapistirilaniOku('BORU 1/2" LTD\tALİ\nDENEME\tVELİ')).toEqual([
      ['BORU 1/2" LTD', 'ALİ'],
      ['DENEME', 'VELİ'],
    ])
  })

  it('“aynısı” anlamındaki tek tırnak ve kapanmayan tırnak sonraki satırları yutmaz', () => {
    expect(yapistirilaniOku('ÖRNEK\tALİ\nDENEME\t"\nBAŞKA\tVELİ')).toEqual([['ÖRNEK', 'ALİ'], ['DENEME', '"'], ['BAŞKA', 'VELİ']])
    expect(yapistirilaniOku('ÖRNEK\tALİ\nDENEME\t"\nBAŞKA\t"\nSON\tVELİ')).toEqual([['ÖRNEK', 'ALİ'], ['DENEME', '"'], ['BAŞKA', '"'], ['SON', 'VELİ']])
    expect(yapistirilaniOku('"ÖRNEK\tALİ\nDENEME\tVELİ')).toEqual([['"ÖRNEK', 'ALİ'], ['DENEME', 'VELİ']])
    // tek sütunda alt alta tırnaklar: satır sonundan ibaret "hücre" olmaz
    expect(yapistirilaniOku('A\t"\n"\tB')).toEqual([['A', '"'], ['"', 'B']])
    // elle yazılan listede tırnak satır sonunu aşmaz
    expect(yapistirilaniOku('ÖRNEK;"\nDENEME;"\nBAŞKA;ALİ')).toEqual([['ÖRNEK', '"'], ['DENEME', '"'], ['BAŞKA', 'ALİ']])
  })

  it('tırnaklı hücre: kapanıştan sonra ayraç, satır sonu ya da metin sonu gelmelidir', () => {
    expect(yapistirilaniOku('"ÖZ" YAPI\tALİ\n"ADA"\tVELİ')).toEqual([['"ÖZ" YAPI', 'ALİ'], ['ADA', 'VELİ']])
    expect(yapistirilaniOku('"A; B";ALİ\r\n"C";"VELİ"')).toEqual([['A; B', 'ALİ'], ['C', 'VELİ']])
    expect(yapistirilaniOku('""\tALİ\nB\t""')).toEqual([['', 'ALİ'], ['B', '']])
    // yalnız tırnaktan oluşan içerik: Excel'in '"' hücresi panoya dört tırnakla yazılır
    expect(yapistirilaniOku(`B\t${'"'.repeat(4)}\nC\tALİ`)).toEqual([['B', '"'], ['C', 'ALİ']])
  })

  it('elle yazılan listede ; | , ayraçları; adın içindeki tek virgül listeyi bölmez', () => {
    expect(yapistirilaniOku('ÖRNEK;ALİ\nDENEME;VELİ')).toEqual([['ÖRNEK', 'ALİ'], ['DENEME', 'VELİ']])
    expect(yapistirilaniOku('ÖRNEK | ALİ\nDENEME | VELİ')).toEqual([['ÖRNEK', 'ALİ'], ['DENEME', 'VELİ']])
    expect(yapistirilaniOku('ÖRNEK, ALİ\nDENEME, VELİ')).toEqual([['ÖRNEK', 'ALİ'], ['DENEME', 'VELİ']])
    expect(ayracBul('ÖRNEK, OĞULLARI\nDENEME\nBAŞKA')).toBe('\t')
    // sekme varsa başka ayraca bakılmaz
    expect(yapistirilaniOku('ÖRNEK, OĞULLARI\tALİ\nDENEME, KARDEŞLER\tVELİ')).toEqual([['ÖRNEK, OĞULLARI', 'ALİ'], ['DENEME, KARDEŞLER', 'VELİ']])
  })

  it('boş metin: boş ızgara', () => {
    for (const m of ['', '\n\n', '  \n\t']) expect(yapistirilaniOku(m)).toEqual([])
  })

  it('ortadaki boş satır korunur: satır numarası kaynaktakiyle aynı kalır', () => {
    expect(yapistirilaniOku('A\tX\n\nB\tY')).toEqual([['A', 'X'], [''], ['B', 'Y']])
  })
})

describe('sütunları bulma', () => {
  it('başlık satırı: hangi satırda ve sırada olursa olsun; kod sütunu ada yeğlenir', () => {
    expect(sutunlariBul([['İRS:1'], [], ['SORUMLU', 'SENET ÇEK', 'FİRMA ADI', 'TOPLAM SATIŞ'], ['ALİ', '', 'ÖRNEK', '1']], hicbiri)).toEqual({ baslik: 2, firma: 2, sorumlu: 0 })
    expect(sutunlariBul([['Firma Adı', 'Firma Kodu', 'Pazarlamacı']], hicbiri)).toEqual({ baslik: 0, firma: 1, sorumlu: 2 })
    expect(sutunlariBul([['logo_kodu', 'bayi_adi', 'segment', 'pazarlamaci_email']], hicbiri)).toEqual({ baslik: 0, firma: 0, sorumlu: 3 })
  })

  it('başlık ilk 20 satırda aranır: listenin ortasındaki yinelenen başlık, üstündeki satırları liste dışı bırakmaz', () => {
    const satir = ['ÖRNEK', 'ALİ']
    const baslik = ['FİRMA', 'SORUMLU']
    const izgara = (kacinci: number) => [...Array.from({ length: kacinci - 1 }, () => satir), baslik, satir]
    expect(sutunlariBul(izgara(20), sorumlular('ALİ'))).toEqual({ baslik: 19, firma: 0, sorumlu: 1 })
    expect(sutunlariBul(izgara(21), sorumlular('ALİ'))).toEqual({ baslik: -1, firma: 0, sorumlu: 1 })
  })

  it('başlık yoksa bilinen sorumlu adı geçen sütun sorumludur (sıra önemsiz)', () => {
    const bilinen = sorumlular('ALİ', 'VELİ')
    expect(sutunlariBul([['ÖRNEK', 'ALİ'], ['DENEME', 'VELİ']], bilinen)).toEqual({ baslik: -1, firma: 0, sorumlu: 1 })
    expect(sutunlariBul([['ALİ', 'ÖRNEK'], ['VELİ', 'DENEME']], bilinen)).toEqual({ baslik: -1, firma: 1, sorumlu: 0 })
  })

  it('bilinen ad da yoksa farklı değeri az olan sütun sorumludur; eşitlikte ikinci sütun', () => {
    expect(sutunlariBul([['X', 'ÖRNEK'], ['X', 'DENEME'], ['Y', 'BAŞKA']], hicbiri)).toEqual({ baslik: -1, firma: 1, sorumlu: 0 })
    expect(sutunlariBul([['ÖRNEK', 'X']], hicbiri)).toEqual({ baslik: -1, firma: 0, sorumlu: 1 })
  })

  it('en dolu iki sütun alınır (aradaki boş / seyrek sütun değil)', () => {
    expect(sutunlariBul([['ÖRNEK', '', 'ALİ'], ['DENEME', 'not', 'ALİ'], ['BAŞKA', '', 'VELİ']], sorumlular('ALİ', 'VELİ'))).toEqual({ baslik: -1, firma: 0, sorumlu: 2 })
  })

  it('başlıksız üç dolu sütunda (kod · ad · sorumlu) sorumlu sütunu atlanmaz; firma soldaki dolu sütundur', () => {
    const uc = [['34 T01', 'ÖRNEK YAPI', 'ALİ'], ['34 T02', 'DENEME BOYA', 'VELİ'], ['34 T03', 'BAŞKA NALBURİYE', 'ALİ']]
    expect(sutunlariBul(uc, sorumlular('ALİ', 'VELİ'))).toEqual({ baslik: -1, firma: 0, sorumlu: 2 })
    // sorumlu ortada ya da başta da olsa aynı kural
    expect(sutunlariBul(uc.map(([k, a, s]) => [k, s, a]), sorumlular('ALİ', 'VELİ'))).toEqual({ baslik: -1, firma: 0, sorumlu: 1 })
    expect(sutunlariBul(uc.map(([k, a, s]) => [s, k, a]), sorumlular('ALİ', 'VELİ'))).toEqual({ baslik: -1, firma: 1, sorumlu: 0 })
  })

  it('bilinen sorumlu seyrek bir sütunda da olsa o sütun seçilir', () => {
    expect(sutunlariBul([['34 T01', 'ÖRNEK', ''], ['34 T02', 'DENEME', 'ALİ'], ['34 T03', 'BAŞKA', '']], sorumlular('ALİ'))).toEqual({ baslik: -1, firma: 0, sorumlu: 2 })
  })

  it('tek dolu sütun ya da boş liste: bulunamadı', () => {
    expect(sutunlariBul([['ÖRNEK'], ['DENEME']], hicbiri)).toBeNull()
    expect(sutunlariBul([['ÖRNEK', ''], ['DENEME', '']], hicbiri)).toBeNull()
    expect(sutunlariBul([], hicbiri)).toBeNull()
  })
})

describe('satırları ayırma', () => {
  const izgara = [
    ['İRS:1 (24.12)', '', ''],
    ['', '', ''],
    ['SORUMLU', 'SENET ÇEK', 'FİRMA ADI'],
    ['ALİ', '', 'ÖRNEK'],
    ['', '', 'SORUMLUSUZ FİRMA'],
    ['VELİ', '', ''],
    ['', '', ''],
    ['', '', 'TOPLAM'],
  ]

  it('her satır tam bir yerde sayılır: veri + yok sayılan (nedeniyle) + boş', () => {
    const r = satirlariAyir(izgara, { baslik: 2, firma: 2, sorumlu: 0 })
    expect(r.satirlar).toEqual([
      { satirNo: 4, firma: 'ÖRNEK', sorumlu: 'ALİ' },
      { satirNo: 5, firma: 'SORUMLUSUZ FİRMA', sorumlu: '' },
    ])
    expect(r.yoksayilan).toEqual([
      { satirNo: 1, metin: 'İRS:1 (24.12)', neden: 'baslik' },
      { satirNo: 3, metin: 'SORUMLU · SENET ÇEK · FİRMA ADI', neden: 'baslik' },
      { satirNo: 6, metin: 'VELİ', neden: 'firma_yok' },
      { satirNo: 8, metin: 'TOPLAM', neden: 'toplam' },
    ])
    // 2. satır (başlıktan önce) ve 7. satır boş
    expect(r.bos).toBe(2)
    expect(r.satirlar.length + r.yoksayilan.length + r.bos).toBe(izgara.length)
  })

  it('adında TOPLAM geçen firma toplam satırı sayılmaz', () => {
    const r = satirlariAyir([['TOPLAM YAPI LTD', 'ALİ'], ['Genel Toplam', '']], { baslik: -1, firma: 0, sorumlu: 1 })
    expect(r.satirlar.map((s) => s.firma)).toEqual(['TOPLAM YAPI LTD'])
    expect(r.yoksayilan.map((s) => s.neden)).toEqual(['toplam'])
  })
})
