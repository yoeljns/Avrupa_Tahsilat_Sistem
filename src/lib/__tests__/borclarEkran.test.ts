import { describe, expect, it } from 'vitest'
import { ikiTarafVar, kapsamSozu, kutuKirilimi } from '@/lib/borclar/ekran'

// Borçlar sayfasının (takvim sekmesi) ekran kuralları: başlık cümlesindeki kapsam sözü ve
// kutuların Konsinye / Peşin alt satırı. Veriler uydurmadır.

describe('başlık cümlesindeki kapsam sözü', () => {
  it('süzgeç yoksa iki tarafın birlikte gösterildiğini söyler', () => {
    expect(kapsamSozu(null, null)).toBe('Konsinye ve Peşin birlikte')
  })

  it('taraf süzgecinde o tarafı adıyla söyler', () => {
    expect(kapsamSozu('VADELI', null)).toBe('yalnız Konsinye tarafı')
    expect(kapsamSozu('PESIN', null)).toBe('yalnız Peşin tarafı')
  })

  it('kategori süzgecinde kategoriyi ekrandaki adıyla söyler', () => {
    expect(kapsamSozu(null, 'Konsinye Peşin')).toBe('yalnız Konsinye Peşin kategorisi')
    expect(kapsamSozu(null, 'Proje Satışı')).toBe('yalnız Proje Satışı kategorisi')
  })

  it('"Konsinye" tarafı ile "Konsinye" kategorisi aynı sözü vermez', () => {
    expect(kapsamSozu('VADELI', null)).not.toBe(kapsamSozu(null, 'Konsinye'))
    expect(kapsamSozu(null, 'Konsinye')).toBe('yalnız Konsinye kategorisi')
  })

  it('taraf ile kategori birlikte gelirse (eski yer imi) ikisini de söyler', () => {
    expect(kapsamSozu('PESIN', 'Peşin')).toBe('yalnız Peşin tarafındaki Peşin kategorisi')
    expect(kapsamSozu('VADELI', 'Konsinye Peşin')).toBe('yalnız Konsinye tarafındaki Konsinye Peşin kategorisi')
  })

  it('süzgeç seçiliyken "birlikte" demez; boş kategori adı süzgeç sayılmaz', () => {
    for (const soz of [kapsamSozu('VADELI', null), kapsamSozu('PESIN', null), kapsamSozu(null, 'Peşin'), kapsamSozu('PESIN', 'Peşin')]) {
      expect(soz).not.toContain('birlikte')
      expect(soz.startsWith('yalnız ')).toBe(true)
    }
    expect(kapsamSozu(null, '')).toBe('Konsinye ve Peşin birlikte')
    expect(kapsamSozu('VADELI', '')).toBe('yalnız Konsinye tarafı')
  })
})

describe('kutuların Konsinye / Peşin alt satırı', () => {
  // seçili ayın taraf kırılımı (rpc_takvim → ay_taraflar) — kuruş
  type AyTarafi = { borc: number; odeme: number; kalan: number; gecikmis: number }
  type AyTaraflari = Partial<Record<'VADELI' | 'PESIN', AyTarafi>>
  const VADELI: AyTarafi = { borc: 900_000, odeme: 250_000, kalan: 650_000, gecikmis: 120_000 }
  const PESIN: AyTarafi = { borc: 310_000, odeme: 300_000, kalan: 10_000, gecikmis: 10_000 }
  const IKISI: AyTaraflari = { VADELI, PESIN }
  /** anahtar var ama o ayda hiç satır yok */
  const BOS: AyTaraflari = {}

  it('iki tarafın satırı var mı: yalnız ikisi de varken', () => {
    expect(ikiTarafVar(IKISI)).toBe(true)
    expect(ikiTarafVar({ VADELI })).toBe(false) // taraf süzgeci ya da veride tek taraf
    expect(ikiTarafVar({ PESIN })).toBe(false)
    expect(ikiTarafVar({})).toBe(false)
    expect(ikiTarafVar(undefined)).toBe(false)
    expect(ikiTarafVar(null)).toBe(false)
  })

  it('iki taraf varken kutunun rakamını iki tarafa böler', () => {
    expect(kutuKirilimi(true, 1_210_000, IKISI, 'borc')).toEqual({ VADELI: 900_000, PESIN: 310_000 })
    expect(kutuKirilimi(true, 660_000, IKISI, 'kalan')).toEqual({ VADELI: 650_000, PESIN: 10_000 })
    // iki parçanın toplamı kutunun rakamıdır (veritabanı böyle verir)
    const k = kutuKirilimi(true, 1_210_000, IKISI, 'borc')!
    expect(k.VADELI + k.PESIN).toBe(1_210_000)
  })

  it('o ayda satırı olmayan taraf 0 yazılır (görünümde iki taraf da var)', () => {
    expect(kutuKirilimi(true, 900_000, { VADELI }, 'borc')).toEqual({ VADELI: 900_000, PESIN: 0 })
    expect(kutuKirilimi(true, 10_000, { PESIN }, 'kalan')).toEqual({ VADELI: 0, PESIN: 10_000 })
  })

  it('kutunun rakamı 0 ise yazılmaz', () => {
    expect(kutuKirilimi(true, 0, IKISI, 'borc')).toBeNull()
    expect(kutuKirilimi(true, 0, BOS, 'kalan')).toBeNull()
  })

  it('görünümde tek taraf varsa (sayfa bir tarafa süzülmüş) yazılmaz', () => {
    expect(kutuKirilimi(ikiTarafVar({ VADELI }), 900_000, { VADELI }, 'borc')).toBeNull()
    expect(kutuKirilimi(ikiTarafVar({ PESIN }), 10_000, { PESIN }, 'kalan')).toBeNull()
    expect(kutuKirilimi(false, 1_210_000, IKISI, 'borc')).toBeNull()
  })

  it('veritabanı kırılımı vermiyorsa (anahtar yok) yazılmaz; boş nesne yokluk değildir', () => {
    // yeni anahtarı (ay_taraflar) henüz taşımayan veritabanı: anahtar hiç gelmez
    const eski: { ay_taraflar?: AyTaraflari | null } = {}
    expect(kutuKirilimi(true, 1_210_000, eski.ay_taraflar, 'borc')).toBeNull()
    expect(kutuKirilimi(true, 1_210_000, eski.ay_taraflar, 'kalan')).toBeNull()
    eski.ay_taraflar = null
    expect(kutuKirilimi(true, 1_210_000, eski.ay_taraflar, 'borc')).toBeNull()
    // anahtar var ama o ayda hiç satır yok: {} gelir. Bu yokluk DEĞİLDİR; satırı rakamın 0 olması
    // kapatır (ay özeti de 0'dır). Kuralın "yok" ile "boş"u ayırdığı, rakam 0 değilken görülür.
    expect(kutuKirilimi(true, 0, BOS, 'borc')).toBeNull()
    expect(kutuKirilimi(true, 500, BOS, 'borc')).toEqual({ VADELI: 0, PESIN: 0 })
  })

  it('tüm ayların kutularında da aynı kural (ozet.taraflar; alan adı kutuya göre)', () => {
    const taraflar = {
      VADELI: { kalan: 4_000_000, gecikmis: 700_000, yakin_7: 0, yas_90p: 50_000 },
      PESIN: { kalan: 600_000, gecikmis: 0, yakin_7: 80_000, yas_90p: 0 },
    }
    const iki = ikiTarafVar(taraflar)
    expect(kutuKirilimi(iki, 4_600_000, taraflar, 'kalan')).toEqual({ VADELI: 4_000_000, PESIN: 600_000 })
    // rakamın tamamı tek taraftaysa öbür taraf 0 olarak yine yazılır
    expect(kutuKirilimi(iki, 700_000, taraflar, 'gecikmis')).toEqual({ VADELI: 700_000, PESIN: 0 })
    expect(kutuKirilimi(iki, 80_000, taraflar, 'yakin_7')).toEqual({ VADELI: 0, PESIN: 80_000 })
    expect(kutuKirilimi(iki, 50_000, taraflar, 'yas_90p')).toEqual({ VADELI: 50_000, PESIN: 0 })
  })
})
