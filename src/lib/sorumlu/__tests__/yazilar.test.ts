import { describe, expect, it } from 'vitest'
import { SATIR_DURUMLARI, type Hesap } from '../eslestir'
import {
  DURUM_YAZISI,
  SECIM_YAZISI,
  YOL_YAZISI,
  atlananSayfaIletisi,
  benzerlerYazisi,
  hesapKisaAdi,
  kontrolYazisi,
  okumaOzeti,
  sorumluAciklamasi,
  sorumlusuzUyarisi,
  sutunHarfi,
  takmaAdOzeti,
} from '../yazilar'

const hesap = (email: string, rol = 'pazarlamaci', aktif = true): Hesap => ({ email, ad: null, rol, aktif })

describe('sorumlu listesi: ekrandaki sözler', () => {
  it('her satır durumunun kısa adı ve açıklaması var; adlar birbirinden farklı', () => {
    expect(Object.keys(DURUM_YAZISI).sort()).toEqual([...SATIR_DURUMLARI].sort())
    const adlar = Object.values(DURUM_YAZISI).map((d) => d.ad)
    expect(new Set(adlar).size).toBe(adlar.length)
    for (const d of Object.values(DURUM_YAZISI)) expect(d.aciklama.length).toBeGreaterThan(10)
    expect(new Set(Object.values(YOL_YAZISI)).size).toBe(6)
    expect(new Set(Object.values(SECIM_YAZISI)).size).toBe(6)
  })

  it('eşleştirme dosyasının özeti: atlanan, sistemde olmayan ve çelişen kayıtlar sayılır', () => {
    const adlar = new Map([['A', ['34 T01']], ['B', ['99 X99']], ['C', ['34 T01', '34 T02']]])
    const kodVar = (k: string) => k.startsWith('34')
    expect(takmaAdOzeti({ adlar: new Map([['A', ['34 T01']]]), atlanan: 0 }, kodVar)).toBe('1 ad okundu.')
    expect(takmaAdOzeti({ adlar, atlanan: 2 }, kodVar)).toBe(
      '3 ad okundu; 2 kaydın kodu yok, atlandı; 1 adın kodu sistemde yok; 1 ad dosyada birden çok kodla geçiyor. Bunlar listenizde geçiyorsa firma sorulur.',
    )
  })

  it('okunmayan sayfa adıyla söylenir', () => {
    expect(atlananSayfaIletisi([])).toBeNull()
    expect(atlananSayfaIletisi(['Döküm', 'Arşiv'])).toMatch(/^“Döküm”, “Arşiv” okunmadı: 5\.000 satırı aşıyor\./)
  })

  it('kontrol kutusu kaç satırın başka bölümde durduğunu söyler', () => {
    expect(kontrolYazisi(3, 0)).toBe('Kısa addan eşleşen 3 satırı kontrol ettim.')
    expect(kontrolYazisi(3, 2)).toBe('Kısa addan eşleşen 3 satırı kontrol ettim (2 tanesi “Başkasına atanmış firmalar” bölümünde).')
  })

  it('daha zayıf uyan firmalar: en çok üçü yazılır, kalanı sayılır', () => {
    const f = (n: number) => ({ kod: `34 T0${n}`, ad: `FİRMA ${n}` })
    expect(benzerlerYazisi([])).toBeNull()
    expect(benzerlerYazisi([f(1), f(2)])).toBe('Şuna da benziyor: 34 T01 FİRMA 1 · 34 T02 FİRMA 2')
    expect(benzerlerYazisi([1, 2, 3, 4, 5].map(f))).toBe('Şuna da benziyor: 34 T01 FİRMA 1 · 34 T02 FİRMA 2 · 34 T03 FİRMA 3 ve 2 firma daha')
  })

  it('sütun harfi Excel’deki gibi', () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(sutunHarfi)).toEqual(['A', 'B', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA'])
  })

  it('hesabın kısa adı: Bayiler ve Sorumlular tablosundaki yazımla aynı', () => {
    expect(hesapKisaAdi('ali.veli@ornek.com')).toBe('ALI.VELI')
  })

  it('sorumlunun yanındaki açıklama nedeni söyler; kesin bulunanda boş', () => {
    expect(sorumluAciklamasi({ tur: 'bulundu', hesap: hesap('a@x.y'), yol: 'ad' })).toBe('')
    expect(sorumluAciklamasi({ tur: 'secim', adaylar: [hesap('a@x.y')] })).toContain('Yalnız benzeyen')
    expect(sorumluAciklamasi({ tur: 'secim', adaylar: [hesap('a@x.y'), hesap('b@x.y')] })).toBe('2 hesaba uyuyor; seçin')
    expect(sorumluAciklamasi({ tur: 'yok', neden: 'pasif', hesap: hesap('p@x.y', 'pazarlamaci', false) })).toBe('Hesabı pasif: p@x.y')
    expect(sorumluAciklamasi({ tur: 'yok', neden: 'rol', hesap: hesap('t@x.y', 'tahsilat_yoneticisi') })).toBe('Pazarlamacı hesabı değil: t@x.y (Tahsilat Yöneticisi)')
    expect(sorumluAciklamasi({ tur: 'yok', neden: 'hesap_yok', hesap: null })).toBe('Bu ada uyan hesap yok')
    expect(sorumluAciklamasi({ tur: 'bos' })).toBe('Listede sorumlu yazmıyor')
  })

  it('Pano uyarısı: sayı yoksa (pazarlamacı, göçsüz veritabanı) ya da sıfırsa yazılmaz', () => {
    expect(sorumlusuzUyarisi({ firma: 1173, borclu: 76 })).toBe('1.173 firmanın sorumlusu yok (76 tanesinin açık borcu var)')
    expect(sorumlusuzUyarisi({ firma: 4, borclu: 0 })).toBe('4 firmanın sorumlusu yok')
    for (const o of [undefined, null, { firma: 0, borclu: 0 }]) expect(sorumlusuzUyarisi(o)).toBeNull()
  })

  it('okuma özeti her satırı sayar: parçaların toplamı baştaki sayıdır', () => {
    expect(
      okumaOzeti({ satirlar: [1, 2, 3], yoksayilan: [{ neden: 'baslik' }, { neden: 'baslik' }, { neden: 'toplam' }, { neden: 'firma_yok' }], bos: 2 }),
    ).toBe('9 satır okundu: 3 firma satırı · 2 başlık satırı · 1 toplam satırı · 1 satırda firma hücresi boş · 2 boş satır')
    expect(okumaOzeti({ satirlar: [1], yoksayilan: [], bos: 0 })).toBe('1 satır okundu: 1 firma satırı')
  })
})
