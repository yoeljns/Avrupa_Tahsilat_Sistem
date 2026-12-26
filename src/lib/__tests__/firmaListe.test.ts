import { describe, expect, it } from 'vitest'
import {
  BOS_FIRMA_SUZGECI,
  FIRMA_DURUM_ETIKETLERI,
  SORUMLUSUZ_FIRMA,
  firmaGecikmeHucresi,
  firmaGecikmeParcalari,
  firmaGecikmisi,
  firmaIlkVadesi,
  firmaListesiIkiTarafli,
  firmaSorumlulari,
  firmaSorumlusu,
  firmaToplamKirilimi,
  firmaToplami,
  firmalariSirala,
  firmalariSuz,
  kapsamliAd,
  siralamaDegistir,
  varsayilanYon,
} from '@/lib/firmaListe'
import type { FirmaListeSatiri } from '@/lib/queries'

// Firmalar listesi: arama, süzme, sıralama, toplam.

const f = (kod: string, ad: string, o: Partial<FirmaListeSatiri> = {}): FirmaListeSatiri => ({
  id: kod,
  kod,
  ad,
  sehir: null,
  sorumlu: null,
  oto: false,
  pesin: 0,
  vadeli: 0,
  alacak: 0,
  gecikmis: 0,
  ilk_vade: null,
  ...o,
})

const LISTE: FirmaListeSatiri[] = [
  f('34 K02', 'KARSEL BOYA', { sehir: 'İSTANBUL', sorumlu: 'ercan', pesin: 1000, vadeli: 50000, gecikmis: 20000, ilk_vade: '2026-08-05' }),
  f('06 Ç01', 'ÇAĞPAŞ BOYA', { sehir: 'ANKARA', sorumlu: 'levent', vadeli: 30000, ilk_vade: '2026-12-05' }),
  f('35 Z09', 'ZAFER HIRDAVAT', { sehir: 'İZMİR', alacak: 12000 }),
  f('34 B01', 'BAKSAN', { sorumlu: 'ercan', pesin: 7000 }),
  f('16 Ö03', 'ÖZGÜVEN', { sehir: 'BURSA' }),
]
const kodlar = (l: FirmaListeSatiri[]) => l.map((x) => x.kod)

describe('firmalariSuz', () => {
  it('arama: kod, ad ve şehirde; Türkçe harf ve büyük/küçük duyarsız', () => {
    expect(kodlar(firmalariSuz(LISTE, { ...BOS_FIRMA_SUZGECI, arama: 'cagpas' }))).toEqual(['06 Ç01'])
    expect(kodlar(firmalariSuz(LISTE, { ...BOS_FIRMA_SUZGECI, arama: 'ÖZGÜ' }))).toEqual(['16 Ö03'])
    expect(kodlar(firmalariSuz(LISTE, { ...BOS_FIRMA_SUZGECI, arama: '34k' }))).toEqual(['34 K02'])
    expect(kodlar(firmalariSuz(LISTE, { ...BOS_FIRMA_SUZGECI, arama: 'izmir' }))).toEqual(['35 Z09'])
    expect(firmalariSuz(LISTE, { ...BOS_FIRMA_SUZGECI, arama: 'yok böyle' })).toEqual([])
    expect(firmalariSuz(LISTE, BOS_FIRMA_SUZGECI)).toHaveLength(5)
  })

  it('durum süzgeçleri', () => {
    const durum = (d: 'borclu' | 'gecikmis' | 'alacakli' | 'temiz') => kodlar(firmalariSuz(LISTE, { ...BOS_FIRMA_SUZGECI, durum: d }))
    expect(durum('borclu')).toEqual(['34 K02', '06 Ç01', '34 B01'])
    expect(durum('gecikmis')).toEqual(['34 K02'])
    expect(durum('alacakli')).toEqual(['35 Z09'])
    expect(durum('temiz')).toEqual(['16 Ö03'])
  })

  it('sorumlu süzgeci: ad büyük harfle karşılaştırılır; "-" sorumlusuzları verir; süzgeçler birlikte çalışır', () => {
    expect(kodlar(firmalariSuz(LISTE, { ...BOS_FIRMA_SUZGECI, sorumlu: 'ERCAN' }))).toEqual(['34 K02', '34 B01'])
    expect(kodlar(firmalariSuz(LISTE, { ...BOS_FIRMA_SUZGECI, sorumlu: SORUMLUSUZ_FIRMA }))).toEqual(['35 Z09', '16 Ö03'])
    expect(kodlar(firmalariSuz(LISTE, { arama: 'bak', durum: 'borclu', sorumlu: 'ERCAN' }))).toEqual(['34 B01'])
    expect(firmaSorumlusu({ sorumlu: ' ercan ' })).toBe('ERCAN')
    expect(firmaSorumlusu({ sorumlu: '' })).toBeNull()
    expect(firmaSorumlulari(LISTE)).toEqual({ sorumlular: ['ERCAN', 'LEVENT'], sorumlusuzVar: true })
  })
})

describe('firmalariSirala', () => {
  it('metin sütunları Türkçe sırayla; özgün liste değişmez', () => {
    expect(kodlar(firmalariSirala(LISTE, { alan: 'ad', yon: 'artan' }))).toEqual(['34 B01', '06 Ç01', '34 K02', '16 Ö03', '35 Z09'])
    expect(kodlar(firmalariSirala(LISTE, { alan: 'ad', yon: 'azalan' }))).toEqual(['35 Z09', '16 Ö03', '34 K02', '06 Ç01', '34 B01'])
    expect(kodlar(firmalariSirala(LISTE, { alan: 'kod', yon: 'artan' }))).toEqual(['06 Ç01', '16 Ö03', '34 B01', '34 K02', '35 Z09'])
    expect(kodlar(LISTE)).toEqual(['34 K02', '06 Ç01', '35 Z09', '34 B01', '16 Ö03'])
  })

  it('tutar sütunları; toplam = peşin + konsinye; eşitlikte kod sırası', () => {
    expect(kodlar(firmalariSirala(LISTE, { alan: 'toplam', yon: 'azalan' }))).toEqual(['34 K02', '06 Ç01', '34 B01', '16 Ö03', '35 Z09'])
    expect(kodlar(firmalariSirala(LISTE, { alan: 'pesin', yon: 'azalan' })).slice(0, 2)).toEqual(['34 B01', '34 K02'])
    expect(kodlar(firmalariSirala(LISTE, { alan: 'alacak', yon: 'azalan' }))[0]).toBe('35 Z09')
    expect(kodlar(firmalariSirala(LISTE, { alan: 'gecikmis', yon: 'artan' })).slice(-1)).toEqual(['34 K02'])
  })

  it('boş değerler (ilk vade, şehir, sorumlu) iki yönde de sonda kalır', () => {
    expect(kodlar(firmalariSirala(LISTE, { alan: 'ilk_vade', yon: 'artan' })).slice(0, 2)).toEqual(['34 K02', '06 Ç01'])
    expect(kodlar(firmalariSirala(LISTE, { alan: 'ilk_vade', yon: 'azalan' })).slice(0, 2)).toEqual(['06 Ç01', '34 K02'])
    expect(kodlar(firmalariSirala(LISTE, { alan: 'sehir', yon: 'artan' }))).toEqual(['06 Ç01', '16 Ö03', '34 K02', '35 Z09', '34 B01'])
    expect(kodlar(firmalariSirala(LISTE, { alan: 'sehir', yon: 'azalan' })).slice(-1)).toEqual(['34 B01'])
    expect(kodlar(firmalariSirala(LISTE, { alan: 'sorumlu', yon: 'artan' })).slice(0, 3)).toEqual(['34 B01', '34 K02', '06 Ç01'])
  })

  it('başlığa tıklama: aynı sütun yönü çevirir; yeni sütun kendi varsayılan yönüyle başlar', () => {
    expect(siralamaDegistir({ alan: 'kod', yon: 'artan' }, 'kod')).toEqual({ alan: 'kod', yon: 'azalan' })
    expect(siralamaDegistir({ alan: 'kod', yon: 'artan' }, 'toplam')).toEqual({ alan: 'toplam', yon: 'azalan' })
    expect(siralamaDegistir({ alan: 'toplam', yon: 'azalan' }, 'ad')).toEqual({ alan: 'ad', yon: 'artan' })
    expect(varsayilanYon('ilk_vade')).toBe('artan')
    expect(varsayilanYon('gecikmis')).toBe('azalan')
  })
})

describe('firmaToplami', () => {
  it('toplamlar ve sayımlar', () => {
    expect(firmaToplami(LISTE)).toEqual({ firma: 5, pesin: 8000, vadeli: 80000, toplam: 88000, gecikmis: 20000, alacak: 12000, borclu: 3, geciken: 1, alacakli: 1 })
    expect(firmaToplami([])).toMatchObject({ firma: 0, toplam: 0 })
  })
})

// ---------------------------------------------------------------------------
// 0012: "Vadesi geçmiş" ve "İlk vade" Konsinye + Peşin tarafını BİRLİKTE sayar
// ---------------------------------------------------------------------------
// Satırdaki yeni anahtarlar: gecikmis_tum (iki taraf), gecikmis_pesin (Peşin payı), ilk_vade_tum.
// Eski anahtarlar (gecikmis, ilk_vade) yalnız Konsinye'dir ve satırda durmaya devam eder.
// Yukarıdaki LISTE yeni anahtarları TAŞIMAZ: göç uygulanmamış veritabanının satırlarıdır.
// Aşağıdaki satırlar uydurmadır.

/** tutar biçimi (ekranda `eur`) */
const para = (kurus: number) => `${kurus} kr`

const IKI_TARAF: FirmaListeSatiri[] = [
  // gecikmiş iki tarafta: Konsinye 30000 + Peşin 20000; ilk açık vade Peşin tarafında (daha erken)
  f('01 A01', 'FİRMA A', { vadeli: 90000, pesin: 20000, gecikmis: 30000, gecikmis_tum: 50000, gecikmis_pesin: 20000, ilk_vade: '2026-03-10', ilk_vade_tum: '2026-02-01' }),
  // gecikmişin tamamı Peşin: eski anahtarlar "gecikmiş yok, vade yok" der
  f('02 B01', 'FİRMA B', { pesin: 7000, gecikmis: 0, gecikmis_tum: 7000, gecikmis_pesin: 7000, ilk_vade: null, ilk_vade_tum: '2026-01-15' }),
  // gecikmişin tamamı Konsinye
  f('03 C01', 'FİRMA C', { vadeli: 40000, gecikmis: 40000, gecikmis_tum: 40000, gecikmis_pesin: 0, ilk_vade: '2026-04-01', ilk_vade_tum: '2026-04-01' }),
  // borcu var, gecikmişi yok
  f('04 D01', 'FİRMA D', { vadeli: 10000, gecikmis: 0, gecikmis_tum: 0, gecikmis_pesin: 0, ilk_vade: '2026-09-05', ilk_vade_tum: '2026-09-05' }),
  // borcu yok
  f('05 E01', 'FİRMA E', { gecikmis: 0, gecikmis_tum: 0, gecikmis_pesin: 0, ilk_vade: null, ilk_vade_tum: null }),
]

describe('vadesi geçmiş: iki taraf birlikte (gecikmis_tum)', () => {
  it('firmaGecikmisi: anahtar varsa iki taraflı rakam, yoksa eski (yalnız Konsinye) rakam', () => {
    expect(IKI_TARAF.map(firmaGecikmisi)).toEqual([50000, 7000, 40000, 0, 0])
    // göç uygulanmamış satırlar: eski rakam aynen
    expect(LISTE.map(firmaGecikmisi)).toEqual([20000, 0, 0, 0, 0])
    // "anahtar yok" === undefined demektir; SIFIR geçerli bir rakamdır, eski rakama dönülmez
    // (yapay satır: sınama "falsy" ile yapılsaydı 500 dönerdi)
    expect(firmaGecikmisi({ gecikmis: 500, gecikmis_tum: 0 })).toBe(0)
  })

  it('durum süzgeci "Vadesi geçmiş borcu olanlar": yalnız Peşin tarafında gecikmişi olan firma da girer', () => {
    expect(kodlar(firmalariSuz(IKI_TARAF, { ...BOS_FIRMA_SUZGECI, durum: 'gecikmis' }))).toEqual(['01 A01', '02 B01', '03 C01'])
  })

  it('özet düğmesindeki sayı ve alt toplam hücrelerdeki rakamlarla aynı kaynaktan', () => {
    const t = firmaToplami(IKI_TARAF)
    expect(t.geciken).toBe(3) // eski anahtarla 2 olurdu (FİRMA B sayılmazdı)
    expect(t.gecikmis).toBe(97000) // eski anahtarla 70000 olurdu
    expect(t.gecikmis).toBe(IKI_TARAF.reduce((s, x) => s + firmaGecikmisi(x), 0))
    // süzülmüş satırların toplamı (alt toplam satırı süzgece uyar)
    const suzulmus = firmalariSuz(IKI_TARAF, { ...BOS_FIRMA_SUZGECI, arama: 'firma b' })
    expect(firmaToplami(suzulmus)).toMatchObject({ firma: 1, gecikmis: 7000, geciken: 1 })
  })

  it('sıralama: hücredeki rakama göre (iki taraf); eşitlikte kod sırası', () => {
    // eski anahtarla sıra C (40000) · A (30000) · B (0) olurdu
    expect(kodlar(firmalariSirala(IKI_TARAF, { alan: 'gecikmis', yon: 'azalan' }))).toEqual(['01 A01', '03 C01', '02 B01', '04 D01', '05 E01'])
    expect(kodlar(firmalariSirala(IKI_TARAF, { alan: 'gecikmis', yon: 'artan' }))).toEqual(['04 D01', '05 E01', '02 B01', '03 C01', '01 A01'])
  })

  it('firmaGecikmeParcalari: Konsinye = tümü − Peşin; anahtarlar yoksa null', () => {
    expect(IKI_TARAF.map(firmaGecikmeParcalari)).toEqual([
      { vadeli: 30000, pesin: 20000 },
      { vadeli: 0, pesin: 7000 },
      { vadeli: 40000, pesin: 0 },
      { vadeli: 0, pesin: 0 },
      { vadeli: 0, pesin: 0 },
    ])
    expect(firmaGecikmeParcalari(LISTE[0])).toBeNull()
    // Konsinye parçası eski anahtarla aynıdır
    for (const x of IKI_TARAF) expect(firmaGecikmeParcalari(x)?.vadeli).toBe(x.gecikmis)
  })

  it('hücre: kırılım satırı yalnız Peşin payı varken; tamamı Konsinye ise söz ipucunda', () => {
    expect(IKI_TARAF.map((x) => firmaGecikmeHucresi(x, para))).toEqual([
      { tutar: 50000, alt: 'Konsinye 30000 kr · Peşin 20000 kr', ipucu: undefined },
      { tutar: 7000, alt: 'tamamı Peşin', ipucu: undefined },
      { tutar: 40000, alt: null, ipucu: 'tamamı Konsinye' },
      { tutar: 0, alt: null, ipucu: undefined },
      { tutar: 0, alt: null, ipucu: undefined },
    ])
  })

  it('alt toplamın kırılımı: süzülmüş satırların toplamından; boş değilse her zaman yazılır', () => {
    expect(firmaToplamKirilimi(IKI_TARAF, para)).toBe('Konsinye 70000 kr · Peşin 27000 kr')
    // iki parça alt toplamı verir
    expect(70000 + 27000).toBe(firmaToplami(IKI_TARAF).gecikmis)
    const sec = (...kodlari: string[]) => IKI_TARAF.filter((x) => kodlari.includes(x.kod))
    expect(firmaToplamKirilimi(sec('03 C01', '04 D01'), para)).toBe('tamamı Konsinye')
    expect(firmaToplamKirilimi(sec('02 B01'), para)).toBe('tamamı Peşin')
    // gecikmiş yoksa yazılacak kırılım da yoktur
    expect(firmaToplamKirilimi(sec('04 D01', '05 E01'), para)).toBe('')
    expect(firmaToplamKirilimi([], para)).toBe('')
  })

  it('yazılar: rakamlar iki tarafı sayıyorsa adlar olduğu gibi kalır', () => {
    expect(firmaListesiIkiTarafli(IKI_TARAF)).toBe(true)
    for (const ad of ['Vadesi geçmiş', 'vadesi geçmiş', 'İlk vade', FIRMA_DURUM_ETIKETLERI.gecikmis]) expect(kapsamliAd(ad, true)).toBe(ad)
  })
})

describe('eski veritabanı (göç 0012 uygulanmamış): yeni anahtarlar satırda yok', () => {
  it('ekran bugünkü gibi: yalnız Konsinye rakamı, kırılım yok; rakamı anan her yazı "(Konsinye)" der', () => {
    expect(firmaListesiIkiTarafli(LISTE)).toBe(false)
    // iki sütun başlığı, özet düğmesi ve durum süzgecinin seçeneği (FirmaTablosu)
    expect(kapsamliAd('Vadesi geçmiş', firmaListesiIkiTarafli(LISTE))).toBe('Vadesi geçmiş (Konsinye)')
    expect(kapsamliAd('İlk vade', false)).toBe('İlk vade (Konsinye)')
    expect(kapsamliAd('vadesi geçmiş', false)).toBe('vadesi geçmiş (Konsinye)')
    expect(kapsamliAd(FIRMA_DURUM_ETIKETLERI.gecikmis, false)).toBe('Vadesi geçmiş borcu olanlar (Konsinye)')
    expect(firmaGecikmeHucresi(LISTE[0], para)).toEqual({ tutar: 20000, alt: null, ipucu: undefined })
    expect(firmaGecikmeHucresi(LISTE[1], para)).toEqual({ tutar: 0, alt: null, ipucu: undefined })
    expect(firmaToplamKirilimi(LISTE, para)).toBe('')
    // süzgeç, sayım, toplam ve sıralama eski rakamla (yukarıdaki sınamalar da bunu sabitler)
    expect(kodlar(firmalariSuz(LISTE, { ...BOS_FIRMA_SUZGECI, durum: 'gecikmis' }))).toEqual(['34 K02'])
    expect(firmaToplami(LISTE)).toMatchObject({ gecikmis: 20000, geciken: 1 })
    expect(kodlar(firmalariSirala(LISTE, { alan: 'gecikmis', yon: 'azalan' }))[0]).toBe('34 K02')
  })

  it('tek satırı bile eski olan liste iki taraflı sayılmaz; kırılım yazılmaz (yarım bilgi gösterilmez)', () => {
    const karisik = [...IKI_TARAF, LISTE[0]]
    expect(firmaListesiIkiTarafli(karisik)).toBe(false)
    expect(firmaToplamKirilimi(karisik, para)).toBe('')
    expect(firmaListesiIkiTarafli([])).toBe(false)
  })
})

describe('ilk vade: iki taraf birlikte (ilk_vade_tum)', () => {
  it('firmaIlkVadesi: anahtar tanımlıysa o (null dahil), yoksa eski (yalnız Konsinye) tarih', () => {
    // tanımlı: iki tarafın en erken açık vadesi
    expect(IKI_TARAF.map(firmaIlkVadesi)).toEqual(['2026-02-01', '2026-01-15', '2026-04-01', '2026-09-05', null])
    // tanımsız (eski veritabanı): eski tarih
    expect(LISTE.map(firmaIlkVadesi)).toEqual(['2026-08-05', '2026-12-05', null, null, null])
    // null "açık taksit yok" demektir, "anahtar yok" değil: eski tarihe dönülmez (yapay satır)
    expect(firmaIlkVadesi({ ilk_vade: '2026-03-10', ilk_vade_tum: null })).toBeNull()
    expect(firmaIlkVadesi({ ilk_vade: null, ilk_vade_tum: undefined })).toBeNull()
  })

  it('sıralama gösterilen tarihe göre; boş olan iki yönde de sonda; eşitlikte kod sırası', () => {
    // eski anahtarla sıra A · C · D olur, B (ilk_vade null) sona düşerdi
    expect(kodlar(firmalariSirala(IKI_TARAF, { alan: 'ilk_vade', yon: 'artan' }))).toEqual(['02 B01', '01 A01', '03 C01', '04 D01', '05 E01'])
    expect(kodlar(firmalariSirala(IKI_TARAF, { alan: 'ilk_vade', yon: 'azalan' }))).toEqual(['04 D01', '03 C01', '01 A01', '02 B01', '05 E01'])
    const ayniGun = [f('09 Z01', 'FİRMA Z', { ilk_vade: null, ilk_vade_tum: '2026-05-01' }), f('08 Y01', 'FİRMA Y', { ilk_vade: null, ilk_vade_tum: '2026-05-01' })]
    expect(kodlar(firmalariSirala(ayniGun, { alan: 'ilk_vade', yon: 'artan' }))).toEqual(['08 Y01', '09 Z01'])
    expect(kodlar(firmalariSirala(ayniGun, { alan: 'ilk_vade', yon: 'azalan' }))).toEqual(['08 Y01', '09 Z01'])
  })
})
