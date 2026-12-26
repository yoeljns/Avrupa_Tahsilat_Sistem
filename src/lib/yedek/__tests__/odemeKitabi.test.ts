import { describe, expect, it } from 'vitest'
import { kitapYaz } from '@/lib/export/exceljsYaz'
import { parseOdemelerXlsx } from '@/lib/import/odemelerParser'
import { ODEME_SUTUNLARI, kayitZamani, odemeKitabiPlanlari, type YedekOdemesi } from '../odemeKitabi'

const odeme = (kod: string, ek: Partial<YedekOdemesi> = {}): YedekOdemesi => ({
  ...(Object.fromEntries(
    ['islem_tarihi', 'gelen_tl', 'doviz_eur_cents', 'kur', 'toplam_tl', 'fark', 'odeme_sekli', 'aciklama', 'alacakli_durumu', 'alacakli_tl', 'alacakli_eur_cents', 'alacakli_islemi']
      .concat(['kdv15_durumu', 'kdv_fatura_referansi', 'kdv_fatura_toplami_eur_cents', 'kdv15_on_odeme_eur_cents', 'kdv_kalan_borc_eur_cents', 'kdv_taksit_sayisi', 'kdv_taksit_basi_eur_cents'])
      .concat(['kayit_durumu', 'eksik_alanlar', 'isleyen', 'islem_zamani_raw'])
      .map((k) => [k, null]),
  ) as unknown as YedekOdemesi),
  islem_kodu: kod,
  sheet_side: 'VADELI',
  firm_id: 'f',
  firma_raw: 'Örnek Firma',
  firma_kodu_raw: '00 X01',
  ...ek,
})

describe('gelen ödemeler kitabı', () => {
  it('satırlar işlem tarihine, aynı günde işlem koduna göredir; tarihsiz kayıt en üsttedir', () => {
    const [, vadeli] = odemeKitabiPlanlari(
      [
        odeme('ISL-3', { islem_tarihi: '2026-03-02T00:00:00Z' }),
        odeme('ISL-2', { islem_tarihi: '2026-03-02T00:00:00Z' }),
        odeme('ISL-9', { islem_tarihi: '2026-03-01T00:00:00Z' }),
        odeme('ISL-7'),
        odeme('ISL-1', { sheet_side: 'PESIN' }),
      ],
      new Map(),
    )
    expect(vadeli.hucreler.map((s) => s[0]?.deger)).toEqual(['İŞLEM KODU', 'ISL-7', 'ISL-9', 'ISL-2', 'ISL-3'])
  })

  it('kayıt zamanı tarih hücresidir ve yeniden içe aktarılınca aynı yazıya döner; yazı olan zaman olduğu gibi kalır', async () => {
    const HAM = ['46013.604861111111', '46013.5', '46013', '25.12.2026 14:31', '', null]
    expect(HAM.map(kayitZamani)).toEqual([46013.604861111111, 46013.5, 46013, '25.12.2026 14:31', '', null])
    const planlar = odemeKitabiPlanlari(HAM.map((h, i) => odeme(`ISL-${i}`, { islem_zamani_raw: h, doviz_eur_cents: 100 })), new Map())
    const son = ODEME_SUTUNLARI.length - 1
    expect([planlar[1].hucreler[1][son]?.bicim.sayiBicimi, planlar[1].hucreler[5][son]]).toEqual(['dd/mm/yyyy hh:mm', null])
    const { records } = parseOdemelerXlsx(await kitapYaz(planlar))
    expect(records.map((r) => r.islemZamaniRaw)).toEqual([String(46013.604861111111), '46013.5', '46013', '25.12.2026 14:31', '', ''])
  })

  it('görünmez karakter ve kaçış dizisine benzeyen yazı yeniden içe aktarılınca aynıdır (kayıt "güncellenen" sayılmaz)', async () => {
    const YAZILAR = ['Nisan\u000Bödemesi', 'a\u001Fb', 'dosya_X2026_1', '_x0041_', 'iki\nsatır', '<a> & "b"']
    const { records } = parseOdemelerXlsx(await kitapYaz(odemeKitabiPlanlari(YAZILAR.map((aciklama, i) => odeme(`ISL-${i}`, { aciklama, doviz_eur_cents: 100 })), new Map())))
    expect(records.map((r) => r.aciklama)).toEqual(YAZILAR)
  })
})
