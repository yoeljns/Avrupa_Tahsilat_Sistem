/**
 * gocEksik.ts — "veritabanı göçü eksik" teşhisi (isMissingRelationError).
 *
 * Göç eksik sayılan: "nesne yok" hataları — PostgREST PGRST202 (fonksiyon) / PGRST205 (tablo):
 * koduyla ya da ileti biçimiyle; PostgreSQL 42883 (fonksiyon) / 42P01 (tablo, görünüm) / 42703
 * (kolon): "… does not exist" ileti biçimiyle. Sayılmayan: başka her sunucu hatası; özellikle
 * PostgREST'in GEÇİCİ PGRST002 hatası (şema önbelleği yüklenemedi). Yanlış teşhis, göçleri tam
 * bir veritabanında "Veritabanı güncellemesi gerekli" kartını gösterir (uçlarda 503 goc_gerekli).
 *
 * Her örnek uygulamanın gerçekten gördüğü dört biçimde denenir: supabase-js'in `error`
 * nesnesi, src/lib/queries.ts'in fırlattığı Error ("<fonksiyon>: <ileti> (<kod>)"),
 * src/lib/db.ts → fetchAll'ın fırlattığı Error (yalnız ileti) ve düz metin. Ortadaki ikisi
 * gerçek modüllerden geçirilerek üretilir: biçim değişirse bu test düşer. İleti metinleri
 * PostgREST ve PostgreSQL'in söyleyişleridir (canlı sunucudan alınmadı); nesne adları uydurmadır.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { fetchAll } from '@/lib/db'
import { ekVeri, eskiTakvimFonksiyonuMu, gocEksikMi, isMissingRelationError } from '@/lib/gocEksik'
import { incelemeVerisi } from '@/lib/queries'

/** supabase-js'in döndürdüğü hata nesnesi */
interface SunucuHatasi {
  code: string
  details: string | null
  hint: string | null
  message: string
}
interface Ornek {
  ad: string
  hata: SunucuHatasi
}

const sunucuHatasi = (code: string, message: string, ek: Partial<SunucuHatasi> = {}): SunucuHatasi => ({ code, details: null, hint: null, message, ...ek })
const ornek = (ad: string, code: string, message: string, ek: Partial<SunucuHatasi> = {}): Ornek => ({ ad, hata: sunucuHatasi(code, message, ek) })

/** Hatayı gerçek queries.ts'ten geçirir: sayfaların ve uçların yakaladığı değer budur. */
async function sorgudanGecir(h: SunucuHatasi): Promise<Error> {
  const istemci = { rpc: async () => ({ data: null, error: h }) } as unknown as SupabaseClient
  try {
    await incelemeVerisi(istemci)
  } catch (e) {
    return e as Error
  }
  throw new Error('queries.ts hata fırlatmadı')
}

/** Hatayı gerçek fetchAll'dan geçirir: yalnız ileti kalır, kod taşınmaz. */
async function sayfalamadanGecir(h: SunucuHatasi): Promise<Error> {
  try {
    await fetchAll<unknown>(async () => ({ data: null, error: h }))
  } catch (e) {
    return e as Error
  }
  throw new Error('fetchAll hata fırlatmadı')
}

/** Aynı hatanın dört biçimi (ad → değer). */
async function bicimler(h: SunucuHatasi): Promise<Array<[string, unknown]>> {
  return [
    ['supabase-js hata nesnesi', h],
    ['queries.ts', await sorgudanGecir(h)],
    ['fetchAll', await sayfalamadanGecir(h)],
    ['düz metin', h.message],
  ]
}

const EKSIK: Ornek[] = [
  ornek(
    'PGRST202: fonksiyon şema önbelleğinde yok (göç uygulanmamış ya da çağrı yeni bir parametre gönderiyor)',
    'PGRST202',
    'Could not find the function public.rpc_gecikme_dokumu(p_bugun, p_firm_id, p_kategoriler, p_side, p_vade_bas, p_vade_son) in the schema cache',
    { hint: 'Perhaps you meant to call the function public.rpc_takvim' },
  ),
  ornek('PGRST202: parametresiz fonksiyon', 'PGRST202', 'Could not find the function public.veri_tazeligi without parameters in the schema cache'),
  ornek('PGRST205: tablo / görünüm şema önbelleğinde yok', 'PGRST205', "Could not find the table 'public.sale_categories' in the schema cache"),
  ornek('42883: fonksiyon veritabanında yok', '42883', 'function public.rpc_taksit_kalemleri(p_bugun => date, p_firm_id => uuid) does not exist', {
    hint: 'No function matches the given name and argument types. You might need to add explicit type casts.',
  }),
  ornek('42P01: tablo / görünüm veritabanında yok', '42P01', 'relation "public.v_installments_scope" does not exist'),
  ornek('42703: kolon yok (seçilen kolon)', '42703', 'column v_installments_scope.kategori does not exist'),
  ornek('42703: kolon yok (fonksiyon gövdesinde)', '42703', 'column "kategori" of relation "installments" does not exist'),
  // Kodu listede olmayan ama aynı türden hata: ileti biçimiyle tanınır
  ornek('PGRST204: kolon şema önbelleğinde yok', 'PGRST204', "Could not find the 'kategori' column of 'v_installments_scope' in the schema cache"),
]

const BASKA: Ornek[] = [
  // PostgREST şema önbelleğini yükleyemediğinde (veritabanı yeniden başlarken, bağlantılar
  // dolduğunda) 503 ile bunu döner ve kendisi yeniden dener; göçle ilgisi yoktur.
  ornek('PGRST002: şema önbelleği yüklenemedi (geçici)', 'PGRST002', 'Could not query the database for the schema cache. Retrying.'),
  ornek('PGRST003: bağlantı havuzu zaman aşımı', 'PGRST003', 'Timed out acquiring connection from connection pool.'),
  ornek('57014: sorgu zaman aşımı', '57014', 'canceling statement due to statement timeout'),
  ornek('42501: fonksiyona yetki yok (hibe verilmemiş)', '42501', 'permission denied for function rpc_gecikme_dokumu'),
  ornek('42501: tabloya yetki yok', '42501', 'permission denied for table firms'),
  // PostgreSQL'in "tanımsız" kodları sorgu hatalarını da taşır: kod tek başına göç eksik demek değildir
  ornek('42883: işleç yok (sorgu hatası; eksik fonksiyon değil)', '42883', 'operator does not exist: uuid = text', {
    hint: 'No operator matches the given name and argument types. You might need to add explicit type casts.',
  }),
  ornek('42P01: FROM eksik (sorgu hatası; eksik tablo değil)', '42P01', 'missing FROM-clause entry for table "i"'),
  ornek('22023: fonksiyonun kendi girdi denetimi', '22023', 'rpc_gecikme_dokumu: geçersiz taraf HEPSI'),
  ornek('PGRST301: oturum jetonunun süresi dolmuş', 'PGRST301', 'JWT expired'),
  ornek('ağ hatası (supabase-js: kod boş, ayrıntı `details` içinde)', '', 'TypeError: fetch failed', {
    details: 'TypeError: fetch failed\n\nCaused by: Error: connect ECONNREFUSED 127.0.0.1:54321 (ECONNREFUSED)',
    hint: '',
  }),
  ornek('"schema cache" sözü geçen ilgisiz ileti (uydurma)', 'P0001', 'The schema cache is being reloaded; try again in a moment'),
]

describe('isMissingRelationError: göç eksik sayılan hatalar', () => {
  it.each(EKSIK)('$ad', async ({ hata }) => {
    for (const [bicim, deger] of await bicimler(hata)) expect(isMissingRelationError(deger), bicim).toBe(true)
  })

  it('PostgREST kodu tek başına yeter: ileti tanınan biçimde olmasa da', async () => {
    for (const kod of ['PGRST202', 'PGRST205']) {
      const h = sunucuHatasi(kod, 'beklenmeyen bir ileti')
      expect(isMissingRelationError(h), kod).toBe(true)
      expect(isMissingRelationError(await sorgudanGecir(h)), kod).toBe(true)
      // kodu taşımayan yolda geriye yalnız ileti kalır
      expect(isMissingRelationError(await sayfalamadanGecir(h)), kod).toBe(false)
    }
  })

  it('kodsuz ileti: başka bir iletinin içinde ya da farklı harf büyüklüğünde de tanınır', () => {
    expect(isMissingRelationError(new Error('Kategoriler okunamadı: relation "public.sale_categories" does not exist'))).toBe(true)
    expect(isMissingRelationError('Error: COULD NOT FIND THE FUNCTION public.rpc_takvim(p_side) IN THE SCHEMA CACHE')).toBe(true)
  })
})

describe('isMissingRelationError: göç eksik SAYILMAYAN hatalar', () => {
  it.each(BASKA)('$ad', async ({ hata }) => {
    for (const [bicim, deger] of await bicimler(hata)) expect(isMissingRelationError(deger), bicim).toBe(false)
  })

  it('"schema cache" sözü tek başına yetmez; "could not find … in the schema cache" gerekir', () => {
    for (const metin of [
      'Could not query the database for the schema cache. Retrying.',
      'Could not load the schema cache',
      'schema cache',
      'Schema cache load failed, retrying in 2 seconds',
      'rpc_takvim: Could not query the database for the schema cache. Retrying. (PGRST002)',
    ]) {
      expect(isMissingRelationError(metin), metin).toBe(false)
      expect(isMissingRelationError(new Error(metin)), metin).toBe(false)
    }
  })

  it('kod tam eşleşmeyle aranır: iletinin içinde rastgele geçen kod sayılmaz', () => {
    for (const metin of [
      'PGRST202',
      'rpc_takvim: ayrıntı için PGRST202 ve PGRST205 belgelerine bakın',
      'rpc_takvim: (PGRST205) uyarısından sonra zaman aşımı (57014)',
      'rpc_takvim: beklenmeyen yanıt (PGRST2021)',
      'rpc_takvim: beklenmeyen yanıt (XPGRST202)',
    ]) {
      expect(isMissingRelationError(metin), metin).toBe(false)
      expect(isMissingRelationError(new Error(metin)), metin).toBe(false)
    }
    expect(isMissingRelationError(sunucuHatasi('PGRST2021', 'beklenmeyen bir ileti'))).toBe(false)
  })

  it('hata olmayan girdiler: yanlış, istisna yok', () => {
    for (const deger of [null, undefined, '', 0, false, {}, [], new Error(''), { message: null, code: null }]) {
      expect(isMissingRelationError(deger), JSON.stringify(deger)).toBe(false)
    }
  })
})

describe('isMissingRelationError: dayandığı ileti biçimleri', () => {
  it('queries.ts hata kodunu iletinin sonuna parantez içinde ekler; kodsuz hatada ek yoktur', async () => {
    const kodlu = await sorgudanGecir(sunucuHatasi('PGRST202', 'Could not find the function public.rpc_inceleme without parameters in the schema cache'))
    expect(kodlu).toBeInstanceOf(Error)
    expect(kodlu.message).toBe('rpc_inceleme: Could not find the function public.rpc_inceleme without parameters in the schema cache (PGRST202)')
    expect((await sorgudanGecir(sunucuHatasi('', 'TypeError: fetch failed'))).message).toBe('rpc_inceleme: TypeError: fetch failed')
  })

  it('fetchAll yalnız iletiyi taşır', async () => {
    const e = await sayfalamadanGecir(sunucuHatasi('42P01', 'relation "public.v_installments_scope" does not exist'))
    expect(e).toBeInstanceOf(Error)
    expect(e.message).toBe('relation "public.v_installments_scope" does not exist')
  })
})

// Fonksiyon VAR ama göçü eksik: 0012 öncesi rpc_takvim taraf verilmeyince (iki taraf birlikte)
// kendi girdi denetimiyle reddeder. Fonksiyonun gerçek iletisi: takvim.int.test.ts.
const ESKI_TAKVIM = sunucuHatasi('22023', 'rpc_takvim: geçersiz taraf NULL')

describe('eskiTakvimFonksiyonuMu: 0012 öncesi rpc_takvim', () => {
  it('eski fonksiyonun reddi: hatanın dört biçiminde de tanınır', async () => {
    for (const [bicim, deger] of await bicimler(ESKI_TAKVIM)) {
      expect(eskiTakvimFonksiyonuMu(deger), bicim).toBe(true)
      // "nesne yok" hatası değildir: tanıyı yalnız bu yardımcı koyar
      expect(isMissingRelationError(deger), bicim).toBe(false)
    }
  })

  it('geçersiz bir taraf değeri, başka fonksiyonun reddi ve başka hatalar eski fonksiyon demek değildir', async () => {
    const digerleri = [
      sunucuHatasi('22023', 'rpc_takvim: geçersiz taraf HEPSI'),
      sunucuHatasi('22023', 'rpc_gecikme_dokumu: geçersiz taraf NULL'),
      sunucuHatasi('22023', 'rpc_takvim: geçersiz tarih aralığı'),
      sunucuHatasi('57014', 'canceling statement due to statement timeout'),
    ]
    for (const h of digerleri) for (const [bicim, deger] of await bicimler(h)) expect(eskiTakvimFonksiyonuMu(deger), `${h.message} · ${bicim}`).toBe(false)
    for (const deger of [null, undefined, '', 0, {}, [], new Error(''), { message: null }]) expect(eskiTakvimFonksiyonuMu(deger)).toBe(false)
  })
})

describe('gocEksikMi: tanı + sunucu günlüğü', () => {
  it('göç eksikse true döner ve ASIL hatayı günlüğe yazar (kart kullanıcıya nedenini söylemez)', async () => {
    const gunluk = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const hata = await sorgudanGecir(sunucuHatasi('PGRST202', 'Could not find the function public.rpc_ornek(p_x) in the schema cache'))
      expect(gocEksikMi('Örnek sayfa', hata)).toBe(true)
      expect(gunluk).toHaveBeenCalledTimes(1)
      expect(gunluk).toHaveBeenCalledWith('Örnek sayfa (göç eksik):', hata)
    } finally {
      gunluk.mockRestore()
    }
  })

  it('eski rpc_takvim de göç eksik sayılır ve günlüğe yazılır; geçersiz taraf hatası sayılmaz', async () => {
    const gunluk = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const eski = await sorgudanGecir(ESKI_TAKVIM)
      expect(gocEksikMi('Borçlar', eski)).toBe(true)
      expect(gunluk).toHaveBeenCalledTimes(1)
      expect(gunluk).toHaveBeenCalledWith('Borçlar (göç eksik):', eski)
      expect(gocEksikMi('Borçlar', await sorgudanGecir(sunucuHatasi('22023', 'rpc_takvim: geçersiz taraf HEPSI')))).toBe(false)
      expect(gunluk).toHaveBeenCalledTimes(1)
    } finally {
      gunluk.mockRestore()
    }
  })

  it('göç eksik değilse false döner ve hiçbir şey yazmaz (hata olağan yolundan gider)', async () => {
    const gunluk = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const gecici = await sorgudanGecir(sunucuHatasi('PGRST002', 'Could not query the database for the schema cache. Retrying.'))
      expect(gocEksikMi('Örnek sayfa', gecici)).toBe(false)
      expect(gocEksikMi('Örnek sayfa', new Error('TypeError: fetch failed'))).toBe(false)
      expect(gocEksikMi('Örnek sayfa', null)).toBe(false)
      expect(gunluk).not.toHaveBeenCalled()
    } finally {
      gunluk.mockRestore()
    }
  })
})

describe('ekVeri: sayfanın ek verisi alınamazsa sayfa bozulmaz', () => {
  it('veri gelirse olduğu gibi verir (null veri de geçerli yanıttır)', async () => {
    expect(await ekVeri('Örnek', Promise.resolve([1, 2]))).toEqual({ veri: [1, 2], hata: false })
    expect(await ekVeri('Örnek', Promise.resolve(null))).toEqual({ veri: null, hata: false })
  })

  it('göç yoksa bölüm gizlenir, başka her hatada "alınamadı" denir; ikisi de günlüğe düşer', async () => {
    const gunluk = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const yok = await sorgudanGecir(sunucuHatasi('PGRST202', 'Could not find the function public.rpc_ornek in the schema cache'))
      expect(await ekVeri('Örnek bölüm', Promise.reject(yok))).toEqual({ veri: null, hata: false })
      expect(gunluk).toHaveBeenLastCalledWith('Örnek bölüm (göç eksik):', yok)
      const zaman = await sorgudanGecir(sunucuHatasi('57014', 'canceling statement due to statement timeout'))
      expect(await ekVeri('Örnek bölüm', Promise.reject(zaman))).toEqual({ veri: null, hata: true })
      expect(gunluk).toHaveBeenLastCalledWith('Örnek bölüm (ek veri alınamadı):', zaman)
      expect(gunluk).toHaveBeenCalledTimes(2)
    } finally {
      gunluk.mockRestore()
    }
  })
})
