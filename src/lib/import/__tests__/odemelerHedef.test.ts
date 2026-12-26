import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { odemeChangedFields } from '@/lib/import/commitOdemeler'
import { parseOdemelerXlsx, type OdemeRecord } from '@/lib/import/odemelerParser'

// HEDEF FİŞ NO / HEDEF AÇIK EUR kolonları dosyada yoksa kayıtlı değerler korunur: 26 sütunlu
// yedekte (uygulamanın kendi yedeği de öyledir) bu iki kolon bulunmaz. Veritabanına yazılması:
// src/lib/__tests__/yedekVeri.int.test.ts.

const TEMEL = ['İŞLEM KODU', 'İŞLEM TARİHİ', 'FİRMA', 'FİRMA KODU', 'GELEN TL', 'DÖVİZ EURO', 'KUR', 'TOPLAM TL', 'AÇIKLAMA', 'KAYIT DURUMU']
const SATIR = ['ISL-1', 46_000, 'ÖRNEK BAYİ', '34 T01', 4_000, 100, 40, 4_000, 'not', 'TAMAMLANDI']

function oku(basliklar: string[], satir: unknown[]): OdemeRecord {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([basliklar, satir]), 'VADELİ')
  const { records, invalids, warnings } = parseOdemelerXlsx(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer)
  expect([records.length, invalids, warnings]).toEqual([1, [], []])
  return records[0]
}

const KAYITLI: Parameters<typeof odemeChangedFields>[1] = {
  id: '1',
  islem_kodu: 'ISL-1',
  sheet_side: 'VADELI',
  islem_tarihi: oku(TEMEL, SATIR).islemTarihiISO,
  firma_kodu_raw: '34 T01',
  gelen_tl: 4_000,
  doviz_eur_cents: 10_000,
  kur: 40,
  aciklama: 'not',
  kayit_durumu: 'TAMAMLANDI',
  hedef_fis_no: 'AVI1',
}

describe('ödeme içe aktarma: HEDEF kolonları', () => {
  it('dosyada yoksa değişiklik sayılmaz', () => {
    const rec = oku(TEMEL, SATIR)
    expect(rec.hasHedef).toBe(false)
    expect(odemeChangedFields(rec, KAYITLI)).toEqual([])
  })

  it('biri bile varsa dosyadaki geçerlidir: boş hücre kayıtlı değeri siler', () => {
    const ayni = oku([...TEMEL, 'HEDEF FİŞ NO'], [...SATIR, 'AVI1'])
    expect([ayni.hasHedef, ayni.hedefFisNo, odemeChangedFields(ayni, KAYITLI)]).toEqual([true, 'AVI1', []])
    const bos = oku([...TEMEL, 'HEDEF AÇIK EUR'], [...SATIR, 5])
    expect([bos.hasHedef, bos.hedefAcikEurRaw, odemeChangedFields(bos, KAYITLI)]).toEqual([true, '5', ['hedef_fis_no']])
  })

  it('önceki sürümün hazırladığı önizleme (alan yok) önceki gibi uygulanır', () => {
    const eski = { ...oku(TEMEL, SATIR), hasHedef: undefined }
    expect(odemeChangedFields(eski, KAYITLI)).toEqual(['hedef_fis_no'])
    expect(odemeChangedFields({ ...eski, hasDetails: false }, KAYITLI)).toEqual([])
  })
})
