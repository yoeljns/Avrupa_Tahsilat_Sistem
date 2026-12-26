import { describe, expect, it } from 'vitest'
import { firmaGecikmeKirilimi, firmaVadeOzeti, taksitDurumu, type VadeTaksiti } from '@/lib/firma/vadeOzeti'

// Firma kartı: taksitlerden bugüne göre taraf taraf ve iki taraf birlikte "vadesi geçmiş" ve
// "ilk vade"; vade takvimindeki durum rozeti. Bütün veriler uydurmadır.

const BUGUN = '2026-06-15'
const para = (kurus: number) => `${kurus} kr`
const t = (side: string, due_date: string, remaining_eur_cents: number | null): VadeTaksiti => ({ side, due_date, remaining_eur_cents })

describe('firmaVadeOzeti', () => {
  const TAKSITLER: VadeTaksiti[] = [
    t('VADELI', '2026-07-05', 500_00), // ileride
    t('VADELI', '2026-05-05', 300_00), // gecikmiş Konsinye
    t('PESIN', '2026-06-15', 80_00), // vadesi bugün: gecikmiş değil
    t('PESIN', '2026-04-20', 120_00), // gecikmiş Peşin — iki tarafın en erken açık vadesi
    t('VADELI', '2026-03-05', 0), // ödenmiş: açık değil
    t('PESIN', '2026-01-10', null), // kalanı hesaplanmamış (tahsise girmiyor): açık değil
  ]

  it('taraf taraf ve iki taraf birlikte: vadesi geçmiş kalan, ilk açık vade, açık taksit sayısı', () => {
    const o = firmaVadeOzeti(TAKSITLER, BUGUN)
    expect(o.VADELI).toEqual({ acikTaksit: 2, gecikmis: 300_00, ilkVade: '2026-05-05' })
    expect(o.PESIN).toEqual({ acikTaksit: 2, gecikmis: 120_00, ilkVade: '2026-04-20' })
    expect(o.tum).toEqual({ acikTaksit: 4, gecikmis: 420_00, ilkVade: '2026-04-20' })
    // iki parça her zaman toplamı verir
    expect(o.VADELI.gecikmis + o.PESIN.gecikmis).toBe(o.tum.gecikmis)
    expect(o.VADELI.acikTaksit + o.PESIN.acikTaksit).toBe(o.tum.acikTaksit)
  })

  it('sonuç taksitlerin sırasına bağlı değildir', () => {
    expect(firmaVadeOzeti(TAKSITLER.slice().reverse(), BUGUN)).toEqual(firmaVadeOzeti(TAKSITLER, BUGUN))
  })

  it('sınır: vadesi bugün olan gecikmiş değildir, dün olan gecikmiştir', () => {
    expect(firmaVadeOzeti([t('VADELI', '2026-06-15', 10_00)], BUGUN).tum.gecikmis).toBe(0)
    expect(firmaVadeOzeti([t('VADELI', '2026-06-14', 10_00)], BUGUN).tum.gecikmis).toBe(10_00)
    // aynı taksitler, bir gün sonra: bugünün taksiti de gecikmişe geçer
    expect(firmaVadeOzeti(TAKSITLER, '2026-06-16').PESIN.gecikmis).toBe(200_00)
  })

  it('yalnız Peşin tarafında açık taksit: Konsinye boş kalır, toplam Peşin ile aynıdır', () => {
    const o = firmaVadeOzeti([t('PESIN', '2026-06-01', 40_00), t('VADELI', '2026-02-01', 0)], BUGUN)
    expect(o.VADELI).toEqual({ acikTaksit: 0, gecikmis: 0, ilkVade: null })
    expect(o.PESIN).toEqual({ acikTaksit: 1, gecikmis: 40_00, ilkVade: '2026-06-01' })
    expect(o.tum).toEqual(o.PESIN)
  })

  it('ilk vade gecikmiş olsa da kalanı olan EN ERKEN vadedir; ödenmiş taksitin vadesi sayılmaz', () => {
    const o = firmaVadeOzeti([t('VADELI', '2026-01-05', 0), t('VADELI', '2026-02-05', 10_00), t('VADELI', '2026-09-05', 10_00)], BUGUN)
    expect(o.VADELI.ilkVade).toBe('2026-02-05')
    expect(o.tum.ilkVade).toBe('2026-02-05')
  })

  it('açık taksit yoksa her şey sıfır / boş', () => {
    const bos = { acikTaksit: 0, gecikmis: 0, ilkVade: null }
    expect(firmaVadeOzeti([], BUGUN)).toEqual({ VADELI: bos, PESIN: bos, tum: bos })
    expect(firmaVadeOzeti([t('VADELI', '2026-01-05', 0), t('PESIN', '2026-01-05', null)], BUGUN)).toEqual({ VADELI: bos, PESIN: bos, tum: bos })
  })
})

describe('firmaGecikmeKirilimi — şeritteki "vadesi geçmiş" toplamının altındaki yazı', () => {
  it('iki tarafta gecikmiş: iki tutar; tek tarafta: "tamamı …"; gecikmiş yoksa boş', () => {
    expect(firmaGecikmeKirilimi(firmaVadeOzeti([t('VADELI', '2026-05-05', 300_00), t('PESIN', '2026-04-20', 120_00)], BUGUN), para)).toBe(
      'Konsinye 30000 kr · Peşin 12000 kr',
    )
    expect(firmaGecikmeKirilimi(firmaVadeOzeti([t('VADELI', '2026-05-05', 300_00), t('PESIN', '2026-08-20', 120_00)], BUGUN), para)).toBe('tamamı Konsinye')
    expect(firmaGecikmeKirilimi(firmaVadeOzeti([t('VADELI', '2026-09-05', 300_00), t('PESIN', '2026-04-20', 120_00)], BUGUN), para)).toBe('tamamı Peşin')
    // açık taksit var ama hiçbiri gecikmemiş
    expect(firmaGecikmeKirilimi(firmaVadeOzeti([t('VADELI', '2026-09-05', 300_00)], BUGUN), para)).toBe('')
    expect(firmaGecikmeKirilimi(firmaVadeOzeti([], BUGUN), para)).toBe('')
  })
})

describe('taksitDurumu — vade takvimindeki "Durum" rozeti', () => {
  const durum = (due_date: string, kalan: number | null, bugun = BUGUN) => taksitDurumu({ due_date, remaining_eur_cents: kalan }, bugun)

  it('kalanı yoksa "Ödendi" (vadesi geçmiş olsa da)', () => {
    expect(durum('2026-01-05', 0)).toEqual({ tur: 'odendi', metin: 'Ödendi' })
    expect(durum('2026-09-05', 0)).toEqual({ tur: 'odendi', metin: 'Ödendi' })
  })

  it('gecikme günü tek kaynaktan ("N gün") ve yanında durumu: "N gün gecikti"', () => {
    expect(durum('2026-06-14', 10_00)).toEqual({ tur: 'gecikti', metin: '1 gün gecikti' })
    expect(durum('2026-06-03', 10_00)).toEqual({ tur: 'gecikti', metin: '12 gün gecikti' })
    // yıl sınırını aşan gecikme
    expect(durum('2025-12-31', 10_00, '2026-01-02')).toEqual({ tur: 'gecikti', metin: '2 gün gecikti' })
  })

  it('bugün · bugünden sonraki 6 gün "kaldı" · daha ilerisi "sonra"', () => {
    expect(durum('2026-06-15', 10_00)).toEqual({ tur: 'bugun', metin: 'Bugün' })
    expect(durum('2026-06-16', 10_00)).toEqual({ tur: 'yakin', metin: '1 gün kaldı' })
    expect(durum('2026-06-21', 10_00)).toEqual({ tur: 'yakin', metin: '6 gün kaldı' })
    expect(durum('2026-06-22', 10_00)).toEqual({ tur: 'ileri', metin: '7 gün sonra' })
    // ay sınırını aşan yakın vade
    expect(durum('2026-07-02', 10_00, '2026-06-29')).toEqual({ tur: 'yakin', metin: '3 gün kaldı' })
  })

  it('durum ile özet aynı sınırı kullanır: "gecikti" olan taksit özetin gecikmişine girer', () => {
    for (const vade of ['2026-06-13', '2026-06-14', '2026-06-15', '2026-06-16']) {
      const gecikti = durum(vade, 10_00).tur === 'gecikti'
      expect(firmaVadeOzeti([t('VADELI', vade, 10_00)], BUGUN).tum.gecikmis > 0).toBe(gecikti)
    }
  })
})
