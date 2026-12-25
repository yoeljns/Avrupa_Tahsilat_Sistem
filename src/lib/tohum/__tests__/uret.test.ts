import { describe, expect, it } from 'vitest'
import { addDaysISO, excelSerialToISO } from '@/lib/engine/dates'
import { parseBayilerXlsx } from '@/lib/import/bayilerParser'
import { parseIrsaliyeXls } from '@/lib/import/irsaliyeParser'
import { parseOdemelerXlsx } from '@/lib/import/odemelerParser'
import { tohumKitaplari } from '../kitap'
import {
  ODEME_BASLIKLARI,
  TOHUM_AD_ONEKI,
  TOHUM_ALC_ONEKI,
  TOHUM_FIRMA_SAYISI,
  TOHUM_FIS_ONEKI,
  TOHUM_ISLEM_ONEKI,
  TOHUM_KOD_ONEKI,
  eurMetni,
  excelSeriNo,
  tohumUret,
} from '../uret'

// Uydurma veri üreticisi: sayılar, tekrarlanabilirlik, "gerçek ad yok" ve üretilen
// dosyaların gerçek ayrıştırıcılardan hatasız geçmesi.

const BUGUN = '2026-12-25'
const v = tohumUret({ bugun: BUGUN })

describe('uydurma veri: kapsam', () => {
  it('istenen büyüklükte: 30–40 firma, 300+ irsaliye, ödemeler ve özel örnekler', () => {
    expect(v.ozet.firma).toBe(TOHUM_FIRMA_SAYISI)
    expect(v.ozet.firma).toBeGreaterThanOrEqual(30)
    expect(v.ozet.firma).toBeLessThanOrEqual(40)
    expect(v.ozet.bayiListesi).toBe(TOHUM_FIRMA_SAYISI - 1) // biri irsaliyeden kendiliğinden oluşur
    expect(v.ozet.irsaliye).toBeGreaterThanOrEqual(320)
    expect(v.ozet.odeme).toBeGreaterThanOrEqual(150)
    expect(v.ozet.kdv).toBeGreaterThanOrEqual(5) // KDV 1/5
    expect(v.ozet.alc).toBe(4) // alacak
    expect(v.ozet.eksik).toBe(5) // tamamlanmamış kayıt
    expect(v.ozet.iptal).toBe(3)
    expect(v.ozet.iade).toBe(4)
    expect(v.ozet.devir).toBe(2)
    expect(v.ozet.inceleme).toBe(5)
    expect(v.iadeOnaylari).toHaveLength(1)
  })

  it('her ödeme alışkanlığından firma var', () => {
    const say = (p: string) => v.firmalar.filter((f) => f.profil === p).length
    expect(say('duzenli')).toBe(10)
    expect(say('gecikmeli')).toBe(12)
    expect(say('sorunlu')).toBe(8)
    expect(say('odemesiz')).toBe(3)
    expect(say('alacakli')).toBe(3)
    // Hiç ödemesi olmayan firmaların ödeme kaydı yoktur
    const odemesiz = new Set(v.firmalar.filter((f) => f.profil === 'odemesiz').map((f) => f.sira))
    expect(v.odemeKayitlari.filter((o) => odemesiz.has(o.firma))).toHaveLength(0)
    // "Sorunlu" firmaların son olağan ödemesi 30 günden eskidir
    const sorunlu = new Set(v.firmalar.filter((f) => f.profil === 'sorunlu').map((f) => f.sira))
    const sorunluOdemeler = v.odemeKayitlari.filter((o) => sorunlu.has(o.firma) && o.tur === 'olagan')
    expect(sorunluOdemeler.length).toBeGreaterThan(0)
    expect(Math.min(...sorunluOdemeler.map((o) => o.ofset))).toBeGreaterThan(30)
  })
})

describe('uydurma veri: gerçek ad, kod ya da numara içermez', () => {
  it('firmalar "Örnek Bayi", kodlar "00 U", fişler "AVI0000", işlem kodları "ORNEK" taşır', () => {
    for (const f of v.firmalar) {
      expect(f.ad.startsWith(TOHUM_AD_ONEKI), f.ad).toBe(true)
      expect(f.kod.startsWith(TOHUM_KOD_ONEKI), f.kod).toBe(true)
    }
    for (const k of v.irsaliyeKayitlari) expect(k.fisNo.startsWith(TOHUM_FIS_ONEKI), k.fisNo).toBe(true)
    for (const o of v.odemeKayitlari) {
      expect(o.islemKodu.startsWith(TOHUM_ISLEM_ONEKI) || o.islemKodu.startsWith(TOHUM_ALC_ONEKI), o.islemKodu).toBe(true)
    }
  })

  it('dosya satırlarındaki firma adı ve kodu yalnız üretilen firmalardandır', () => {
    const adlar = new Set(v.firmalar.map((f) => f.ad))
    const kodlar = new Set(v.firmalar.map((f) => f.kod))
    for (const satir of v.irsaliyeler.slice(1)) {
      expect(kodlar.has(String(satir[8]))).toBe(true)
      expect(adlar.has(String(satir[9]))).toBe(true)
    }
    for (const satir of [...v.odemeler.pesin.slice(1), ...v.odemeler.vadeli.slice(1)]) {
      expect(kodlar.has(String(satir[2]))).toBe(true)
      expect(adlar.has(String(satir[3]))).toBe(true)
    }
  })
})

describe('uydurma veri: tekrarlanabilir', () => {
  it('aynı gün için birebir aynı sonuç', () => {
    expect(tohumUret({ bugun: BUGUN })).toEqual(v)
  })

  it('başka bir günde aynı kayıtlar, yalnız tarihleri kaymış olarak üretilir', () => {
    const kayma = 47 // yıl sınırını da aşar
    const w = tohumUret({ bugun: addDaysISO(BUGUN, kayma) })
    expect(w.irsaliyeKayitlari.map((k) => k.fisNo)).toEqual(v.irsaliyeKayitlari.map((k) => k.fisNo))
    expect(w.odemeKayitlari.map((o) => [o.islemKodu, o.firma, o.eurKurus, o.ofset])).toEqual(v.odemeKayitlari.map((o) => [o.islemKodu, o.firma, o.eurKurus, o.ofset]))
    for (let i = 0; i < v.irsaliyeKayitlari.length; i++) {
      const a = v.irsaliyeKayitlari[i]
      const b = w.irsaliyeKayitlari[i]
      expect([b.firma, b.tutarKurus, b.belgeNo, b.turu, b.ozellik]).toEqual([a.firma, a.tutarKurus, a.belgeNo, a.turu, a.ozellik])
      if (a.ozellik !== 'devir') expect(b.tarih).toBe(addDaysISO(a.tarih, kayma))
    }
    expect(w.iptaller).toEqual(v.iptaller)
    expect(w.iadeOnaylari).toEqual(v.iadeOnaylari)
  })

  it('geçersiz tarihte fırlatır', () => {
    expect(() => tohumUret({ bugun: '2026-13-40' })).toThrow()
    expect(() => tohumUret({ bugun: '' })).toThrow()
  })
})

describe('uydurma veri: tarih ve para', () => {
  it('hiçbir kayıt bugünden ileri tarihli değildir', () => {
    for (const k of v.irsaliyeKayitlari) expect(k.tarih <= BUGUN, k.fisNo).toBe(true)
    for (const o of v.odemeKayitlari) {
      expect(o.tarih <= BUGUN, o.islemKodu).toBe(true)
      expect(o.ofset).toBeGreaterThanOrEqual(0)
    }
  })

  it('tutarlar tam kuruştur; işlem kodları ve fiş numaraları tekrarsızdır', () => {
    for (const k of v.irsaliyeKayitlari) {
      expect(Number.isInteger(k.tutarKurus)).toBe(true)
      expect(k.tutarKurus).toBeGreaterThan(0)
    }
    for (const o of v.odemeKayitlari) if (o.eurKurus !== null) expect(Number.isInteger(o.eurKurus) && o.eurKurus > 0, o.islemKodu).toBe(true)
    expect(new Set(v.irsaliyeKayitlari.map((k) => k.fisNo)).size).toBe(v.irsaliyeKayitlari.length)
    expect(new Set(v.odemeKayitlari.map((o) => o.islemKodu)).size).toBe(v.odemeKayitlari.length)
    // KDV eşleşmesi fiş numarasının son 4 hanesiyle yapılır: firma içinde tekrarsız olmalı
    for (const f of v.firmalar) {
      const son4 = v.irsaliyeKayitlari.filter((k) => k.firma === f.sira).map((k) => k.fisNo.slice(-4))
      expect(new Set(son4).size).toBe(son4.length)
    }
  })

  it('Excel seri numarası ve tutar yazımı ayrıştırıcının okuduğu biçimdedir', () => {
    for (const iso of ['2026-01-05', '2025-12-31', '2028-02-29', BUGUN]) expect(excelSerialToISO(excelSeriNo(iso))).toBe(iso)
    expect(eurMetni(123456)).toBe('1.234,56')
    expect(eurMetni(5)).toBe('0,05')
    expect(eurMetni(100000000)).toBe('1.000.000,00')
  })
})

describe('uydurma veri: gerçek ayrıştırıcılardan geçer', () => {
  const kitaplar = tohumKitaplari(v)

  it('bayi listesi', () => {
    const p = parseBayilerXlsx(kitaplar.bayiler)
    expect(p.invalids).toEqual([])
    expect(p.records).toHaveLength(v.ozet.bayiListesi)
    // Sorumlu sütunu yoktur: yeniden yükleme var olan atamalara dokunmaz
    expect(p.records[0].kolonlar.pazarlamaciEmail).toBe(false)
    expect(p.records[0].name.startsWith(TOHUM_AD_ONEKI)).toBe(true)
  })

  it('irsaliye dökümü: her satır okunur, tutarlar kuruşu kuruşuna aynıdır', () => {
    const p = parseIrsaliyeXls(kitaplar.irsaliyeler)
    expect(p.invalids).toEqual([])
    expect(p.warnings).toEqual([])
    expect(p.records).toHaveLength(v.ozet.irsaliye)
    const uretilen = new Map(v.irsaliyeKayitlari.map((k) => [k.fisNo, k]))
    for (const r of p.records) {
      const k = uretilen.get(r.fisNo)!
      expect(r.amountEurCents, r.fisNo).toBe(k.tutarKurus)
      expect(r.invoiceDateISO, r.fisNo).toBe(k.tarih)
      expect(r.fisnoNonstandard).toBe(false)
    }
  })

  it('irsaliye dökümü: bütün satış türleri, inceleme, iade ve devir örnekleri vardır', () => {
    const p = parseIrsaliyeXls(kitaplar.irsaliyeler)
    const tur = (t: string) => p.records.filter((r) => r.saleTypeAuto === t).length
    expect(tur('KONSINYE')).toBeGreaterThan(100)
    expect(tur('KONSINYE_PESIN')).toBeGreaterThan(20)
    expect(tur('PESIN')).toBeGreaterThan(70)
    expect(p.records.filter((r) => r.is3112)).toHaveLength(v.ozet.devir)
    const uretilen = new Map(v.irsaliyeKayitlari.map((k) => [k.fisNo, k]))
    // İnceleme kuyruğuna düşenler: tam olarak "inceleme" ve "iade" diye üretilenler
    const incelemelik = p.records.filter((r) => r.needsReview).map((r) => uretilen.get(r.fisNo)!.ozellik)
    expect(incelemelik.filter((o) => o === 'inceleme')).toHaveLength(v.ozet.inceleme)
    expect(incelemelik.filter((o) => o === 'iade')).toHaveLength(v.ozet.iade)
    expect(incelemelik.filter((o) => o !== 'inceleme' && o !== 'iade')).toEqual([])
    // Plan biçimlerinin hepsi çözülür (yalnız bilerek konan bir tanesi çözülmez)
    const durum = (d: string) => p.records.filter((r) => r.planParseStatus === d).length
    expect(durum('unparsed')).toBe(1)
    expect(durum('ok')).toBeGreaterThan(60)
    expect(durum('net_days')).toBeGreaterThan(20)
    expect(durum('cash')).toBeGreaterThan(50)
    expect(durum('empty_default')).toBeGreaterThan(10)
    expect(p.records.filter((r) => r.dueDates.length >= 2).length).toBeGreaterThan(50)
  })

  it('ödeme kitabı: 26 sütun, her satır okunur; KDV, alacak ve tamamlanmamış kayıtlar ayrışır', () => {
    expect(ODEME_BASLIKLARI).toHaveLength(26)
    const p = parseOdemelerXlsx(kitaplar.odemeler)
    expect(p.invalids).toEqual([])
    expect(p.warnings).toEqual([])
    expect(p.records).toHaveLength(v.ozet.odeme)
    expect(p.records.every((r) => r.hasKodu && r.hasDetails)).toBe(true)
    expect(p.records.filter((r) => r.isKdv)).toHaveLength(v.ozet.kdv)
    expect(p.records.filter((r) => r.isAlc)).toHaveLength(v.ozet.alc)
    expect(p.records.filter((r) => !r.isComplete)).toHaveLength(v.ozet.eksik)
    expect(p.records.filter((r) => r.sheetSide === 'PESIN').length).toBeGreaterThan(20)
    expect(p.records.filter((r) => r.sheetSide === 'VADELI').length).toBeGreaterThan(50)
    const uretilen = new Map(v.odemeKayitlari.map((o) => [o.islemKodu, o]))
    for (const r of p.records) {
      const o = uretilen.get(r.islemKodu)!
      expect(r.dovizEurCents, r.islemKodu).toBe(o.eurKurus)
      expect(r.islemTarihiISO?.slice(0, 10), r.islemKodu).toBe(o.tarih)
    }
    // KDV referansı, firmanın bir irsaliyesinin son 4 hanesidir (biri bilerek eşleşmez)
    const eslesmeyen = p.records.filter((r) => r.isKdv && !v.irsaliyeKayitlari.some((k) => k.fisNo.slice(-4) === r.kdvFaturaReferansi))
    expect(eslesmeyen.map((r) => r.kdvFaturaReferansi)).toEqual(['9999'])
  })
})
