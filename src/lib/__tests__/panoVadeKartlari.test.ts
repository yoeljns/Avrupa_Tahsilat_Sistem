import { describe, expect, it } from 'vitest'
import { panoKategoriMeta, panoVadeKartlari, satirParcalari, type PanoVadeGirdisi } from '@/lib/pano/vadeKartlari'
import type { PanoKategori, PanoOzeti } from '@/lib/queries'

// Pano'nun üç vade kartı: 0012 göçü uygulanmışsa Konsinye + Peşin birlikte ve altında kırılım;
// uygulanmamışsa önceki kartlar aynen (yalnız Konsinye). Bütün veriler uydurmadır.

/** tutar biçimi (ekranda `eur`): kırılım satırındaki rakamlar bununla yazılır */
const para = (kurus: number) => `${kurus} kr`

const pencere = (gecikmis: number, gun7: number, gun30: number) => ({ gecikmis, gun7, gun30 })

describe('panoVadeKartlari — 0012 uygulanmış (vade_tum var)', () => {
  it('rakamlar iki taraf birlikte; altında kırılım; gecikmiş kırmızı ve tıklanır', () => {
    const k = panoVadeKartlari(
      {
        vade: pencere(300_00, 50_00, 400_00), // yalnız Konsinye (eski anahtar) — kullanılmaz
        vade_tum: { ...pencere(500_00, 50_00, 460_00), taraflar: { VADELI: pencere(300_00, 50_00, 400_00), PESIN: pencere(200_00, 0, 60_00) } },
      },
      para,
    )
    expect(k.ikiTaraf).toBe(true)
    expect(k.gecikmis).toEqual({ baslik: 'Vadesi Geçmiş', tutar: 500_00, alt: 'Konsinye 30000 kr · Peşin 20000 kr', ton: 'red', tiklanir: true })
    // 7 gün: tamamı Konsinye — kart özeti olduğu için bu da yazılır
    expect(k.gun7).toEqual({ baslik: '7 Gün İçinde Vadesi Gelen', tutar: 50_00, alt: 'bugün dahil · tamamı Konsinye', ton: 'amber', tiklanir: false })
    // 30 gün: önceki kart gibi düz renk; yalnız gecikmiş kartı tıklanır
    expect(k.gun30).toEqual({
      baslik: '30 Gün İçinde Vadesi Gelen',
      tutar: 460_00,
      alt: 'bugün dahil · Konsinye 40000 kr · Peşin 6000 kr',
      ton: 'default',
      tiklanir: false,
    })
  })

  it('gecikmişin tamamı Peşin: eski anahtar sıfır dese de kart rakamı ve "tamamı Peşin" gösterir', () => {
    const k = panoVadeKartlari(
      { vade: pencere(0, 0, 0), vade_tum: { ...pencere(75_00, 0, 0), taraflar: { VADELI: pencere(0, 0, 0), PESIN: pencere(75_00, 0, 0) } } },
      para,
    )
    expect(k.gecikmis).toEqual({ baslik: 'Vadesi Geçmiş', tutar: 75_00, alt: 'tamamı Peşin', ton: 'red', tiklanir: true })
    expect(k.gun7).toEqual({ baslik: '7 Gün İçinde Vadesi Gelen', tutar: 0, alt: 'bugün dahil', ton: 'default', tiklanir: false })
    expect(k.gun30.alt).toBe('bugün dahil')
  })

  it('sıfır rakam "anahtar yok" değildir: başlık iki taraflı kalır, eski rakama dönülmez, tıklanmaz', () => {
    // yapay girdi: eski anahtar dolu, yenisi sıfır — yanlışlıkla "falsy" sınaması yapılırsa eski rakam görünürdü
    const k = panoVadeKartlari(
      { vade: pencere(999_00, 999_00, 999_00), vade_tum: { ...pencere(0, 0, 0), taraflar: { VADELI: pencere(0, 0, 0), PESIN: pencere(0, 0, 0) } } },
      para,
    )
    expect(k.ikiTaraf).toBe(true)
    expect(k.gecikmis).toEqual({ baslik: 'Vadesi Geçmiş', tutar: 0, alt: undefined, ton: 'default', tiklanir: false })
    expect(k.gun7).toEqual({ baslik: '7 Gün İçinde Vadesi Gelen', tutar: 0, alt: 'bugün dahil', ton: 'default', tiklanir: false })
    expect(k.gun30).toEqual({ baslik: '30 Gün İçinde Vadesi Gelen', tutar: 0, alt: 'bugün dahil', ton: 'default', tiklanir: false })
  })

  it('eksik taraf nesnesi ya da eksik rakam sıfır sayılır; çökmez', () => {
    // yalnız Peşin tarafı gelmiş
    const yalnizPesin = panoVadeKartlari({ vade: null, vade_tum: { ...pencere(200_00, 10_00, 10_00), taraflar: { PESIN: pencere(200_00, 10_00, 10_00) } } }, para)
    expect(yalnizPesin.gecikmis).toEqual({ baslik: 'Vadesi Geçmiş', tutar: 200_00, alt: 'tamamı Peşin', ton: 'red', tiklanir: true })
    expect(yalnizPesin.gun7.alt).toBe('bugün dahil · tamamı Peşin')
    // taraf kırılımı hiç gelmemiş: rakam yine iki taraflıdır, kırılım yazılmaz
    const kirilimsiz = panoVadeKartlari({ vade_tum: pencere(200_00, 10_00, 10_00) }, para)
    expect(kirilimsiz.gecikmis).toEqual({ baslik: 'Vadesi Geçmiş', tutar: 200_00, alt: undefined, ton: 'red', tiklanir: true })
    expect(kirilimsiz.gun7).toEqual({ baslik: '7 Gün İçinde Vadesi Gelen', tutar: 10_00, alt: 'bugün dahil', ton: 'amber', tiklanir: false })
    // taraflar null, rakamlar eksik
    const bos = panoVadeKartlari({ vade_tum: { taraflar: null } }, para)
    expect([bos.gecikmis.tutar, bos.gun7.tutar, bos.gun30.tutar]).toEqual([0, 0, 0])
    expect(bos.gecikmis.tiklanir).toBe(false)
  })
})

describe('panoVadeKartlari — eski veritabanı (vade_tum yok)', () => {
  it('önceki üç kart aynen: yalnız Konsinye rakamı, başlıkta / alt satırda "Konsinye", hiçbiri tıklanmaz', () => {
    expect(panoVadeKartlari({ vade: pencere(300_00, 50_00, 400_00) }, para)).toEqual({
      ikiTaraf: false,
      gecikmis: { baslik: 'Vadesi Geçmiş (Konsinye)', tutar: 300_00, alt: undefined, ton: 'red', tiklanir: false },
      gun7: { baslik: '7 Gün İçinde Vadesi Gelen', tutar: 50_00, alt: 'Konsinye · bugün dahil', ton: 'amber', tiklanir: false },
      gun30: { baslik: '30 Gün İçinde Vadesi Gelen', tutar: 400_00, alt: 'Konsinye · bugün dahil', ton: 'default', tiklanir: false },
    })
  })

  it('rakam sıfırsa renk düz; vade hiç yoksa (null) sıfır yazar', () => {
    const girdiler: PanoVadeGirdisi[] = [{ vade: pencere(0, 0, 0) }, { vade: null }, {}]
    for (const girdi of girdiler) {
      const k = panoVadeKartlari(girdi, para)
      expect(k.ikiTaraf).toBe(false)
      expect(k.gecikmis).toEqual({ baslik: 'Vadesi Geçmiş (Konsinye)', tutar: 0, alt: undefined, ton: 'default', tiklanir: false })
      expect(k.gun7).toEqual({ baslik: '7 Gün İçinde Vadesi Gelen', tutar: 0, alt: 'Konsinye · bugün dahil', ton: 'default', tiklanir: false })
    }
  })

  it('vade_tum null gelirse de (0012 üretmez) iki taraflı başlık yazılmaz: yalnız Konsinye kartları', () => {
    const k = panoVadeKartlari({ vade: pencere(300_00, 0, 0), vade_tum: null }, para)
    expect(k.ikiTaraf).toBe(false)
    expect(k.gecikmis.baslik).toBe('Vadesi Geçmiş (Konsinye)')
    expect(k.gecikmis.tutar).toBe(300_00)
    expect(k.gecikmis.tiklanir).toBe(false)
  })
})

describe('panoVadeKartlari — rpc_pano_ozeti yanıtının tipiyle', () => {
  const ozet: PanoOzeti = {
    run_id: 'kosu-1',
    kosu: null,
    bakiye: null,
    vade: pencere(100_00, 20_00, 30_00),
    inceleme: null,
  }

  it('yanıt doğrudan verilir: anahtar yoksa eski kartlar, varsa iki taraflı kartlar', () => {
    expect(panoVadeKartlari(ozet, para).gecikmis).toEqual({ baslik: 'Vadesi Geçmiş (Konsinye)', tutar: 100_00, alt: undefined, ton: 'red', tiklanir: false })
    const yeni: PanoOzeti = {
      ...ozet,
      vade_tum: { ...pencere(140_00, 20_00, 45_00), taraflar: { VADELI: pencere(100_00, 20_00, 30_00), PESIN: pencere(40_00, 0, 15_00) } },
    }
    expect(panoVadeKartlari(yeni, para).gecikmis).toEqual({ baslik: 'Vadesi Geçmiş', tutar: 140_00, alt: 'Konsinye 10000 kr · Peşin 4000 kr', ton: 'red', tiklanir: true })
  })
})

describe('satirParcalari — alt satırın ekranda bölünmeyen parçaları', () => {
  it('ayraç kendinden önceki parçada kalır; parçalar boşlukla birleşince yazı aynen geri gelir', () => {
    const satirlar = [
      'bugün dahil · Konsinye 40000 kr · Peşin 6000 kr',
      'Konsinye 30000 kr · Peşin 20000 kr',
      'Konsinye · bugün dahil',
      'tamamı Peşin',
      'bugün dahil',
    ]
    expect(satirlar.map(satirParcalari)).toEqual([
      ['bugün dahil ·', 'Konsinye 40000 kr ·', 'Peşin 6000 kr'],
      ['Konsinye 30000 kr ·', 'Peşin 20000 kr'],
      ['Konsinye ·', 'bugün dahil'],
      ['tamamı Peşin'],
      ['bugün dahil'],
    ])
    for (const s of satirlar) expect(satirParcalari(s).join(' ')).toBe(s)
    expect(satirParcalari('')).toEqual([])
  })

  it('kartların alt satırları parçalanınca tutar ile adı aynı parçada kalır', () => {
    const k = panoVadeKartlari(
      { vade_tum: { ...pencere(500_00, 50_00, 460_00), taraflar: { VADELI: pencere(300_00, 50_00, 400_00), PESIN: pencere(200_00, 0, 60_00) } } },
      para,
    )
    expect(satirParcalari(k.gecikmis.alt ?? '')).toEqual(['Konsinye 30000 kr ·', 'Peşin 20000 kr'])
    expect(satirParcalari(k.gun30.alt ?? '')).toEqual(['bugün dahil ·', 'Konsinye 40000 kr ·', 'Peşin 6000 kr'])
  })
})

describe('panoKategoriMeta — gecikme dökümü penceresinin kategori rozetleri', () => {
  const kategori = (kod: string, o: Partial<PanoKategori> = {}): PanoKategori => ({
    kod,
    ad: `Kategori ${kod}`,
    kisa_ad: kod,
    renk: 'mavi',
    taraf: 'VADELI',
    sira: 1,
    aktif: true,
    panoda_kart: false,
    acik: 0,
    gecikmis: 0,
    firma: 0,
    ...o,
  })

  it('Pano listesinden kurulur: rozetin okuduğu alanlar aynen taşınır', () => {
    const meta = panoKategoriMeta([kategori('A1', { renk: 'yesil', taraf: 'PESIN', sira: 3, panoda_kart: true, acik: 500_00 }), kategori('B2', { aktif: false, taraf: null })])
    expect(meta).toEqual([
      { kod: 'A1', ad: 'Kategori A1', kisa_ad: 'A1', renk: 'yesil', taraf: 'PESIN', sira: 3, aktif: true, panoda_kart: true, sistem: false, sayfada_suzgec: false },
      { kod: 'B2', ad: 'Kategori B2', kisa_ad: 'B2', renk: 'mavi', taraf: null, sira: 1, aktif: false, panoda_kart: false, sistem: false, sayfada_suzgec: false },
    ])
  })

  it('liste yoksa ya da boşsa undefined: pencere varsayılan kategorilerle çizer', () => {
    expect(panoKategoriMeta(undefined)).toBeUndefined()
    expect(panoKategoriMeta([])).toBeUndefined()
  })
})
