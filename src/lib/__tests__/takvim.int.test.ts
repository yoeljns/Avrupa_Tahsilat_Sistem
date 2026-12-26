import type { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  gecikmeDokumuKur,
  kalemToplami,
  yasAraligi,
  type GecikmeVerisi,
  type KalemVerisi,
  type YasDilimi,
} from '@/lib/borclar/gecikmeDokumu'
import { eskiTakvimFonksiyonuMu } from '@/lib/gocEksik'
import { createPgShim } from '@/lib/import/__tests__/pgShim'
import { runRecompute } from '@/lib/recompute'
import { gecikmeDagilimi, gunEkle, haftaSutunlari, sutunHucresi, type TakvimFirmaSatiri } from '@/lib/takvim'
import {
  IKI_TARAFLI_VERI,
  KULLANICI,
  SENTETIK_VERI,
  SOCKET,
  firmUuid,
  geciciVeriyle,
  gocSql,
  gocler,
  kullaniciOlarak,
  testVeritabaniKur,
  type Sorgu,
} from './testVeritabani'

// 0006_takvim.sql ve 0012_borclar.sql doğrulaması (yerel Postgres):
//   PG_TEST_SOCKET=/tmp/pgs npx vitest run src/lib/__tests__/takvim.int.test.ts
//
//  1) Süzgeçsiz rpc_takvim, eski rpc_matris_ay ile BİREBİR aynı firma/gün/toplam verir.
//  2) Kategori süzgeci yalnız o tipi getirir; tip toplamları genel toplamla tutar.
//  3) Firma "gecikmis" ve ay özeti kaynak taksitlerle tutar.
//  4) RLS korunur: pazarlamacı yalnız kendi firmalarını görür; anonim çağıramaz.
//  0012:
//  5) Taraf NULL = iki taraf birlikte: her rakam Konsinye + Peşin toplamıdır.
//  6) Yeni anahtarlar (taraf kırılımı, kategori × taraf, firma başına gecikmiş uçları) kaynakla tutar.
//  7) Ekrandaki HER "gecikmiş" rakamı rpc_gecikme_dokumu'nun bir süzgeciyle kuruşu kuruşuna aynıdır.
//  8) rpc_taksit_kalemleri hücre ve ay satırı toplamlarıyla tutar; satır sınırı toplamı bozmaz.
//  9) Yeni fonksiyonlarda da RLS: pazarlamacı yalnız kendi firmaları; anonim çağıramaz.
// 10) Geri uyum: taraf gönderen önceki uygulama sürümü 0012'den sonra AYNI anahtarları AYNI değerlerle alır
//     (yeni anahtarlar çıkarılınca yanıt METNİ aynıdır).
// 11) ay_taraflar (seçili ayın taraf kırılımı): toplamı ay_ozet'tir; kaynakla ve tek taraflı çağrıyla tutar.
// 12) Gecikmiş koşulu üç fonksiyonda aynıdır (vade < bugün VE kalan > 0): elle yazılmış EKSİ kalanlı
//     gecikmiş taksit varken de tıklanan her rakam dökümün ve kalem listesinin toplamıdır.
// 13) Sınır günleri (dün / bugün / bugün + 6 / + 7, 30 / 31 … 90 / 91 gün önce, ayın ilk ve son günü):
//     üretilen veri bu günlere denk gelmediği için taksitler elle yazılır.
//
// Pano ve Firmalar listesindeki iki taraflı gecikmiş anahtarları: vadeTum.int.test.ts

const DB = 'tahsilat_takvim'
const DB_GERI = 'tahsilat_takvim_geri'
const BUGUN = '2026-06-15'

type Taraf = 'VADELI' | 'PESIN'
const TARAFLAR: Taraf[] = ['VADELI', 'PESIN']
const AY_ALANLARI = ['borc', 'odeme', 'kalan', 'gecikmis'] as const
const DILIMLER: YasDilimi[] = ['yas_1_30', 'yas_31_60', 'yas_61_90', 'yas_90p']
/** geçmiş, içinde bulunulan ve ileri bir ay (bugün 15.06.2026) */
const AYLAR: Array<[string, string]> = [
  ['2026-03-01', '2026-03-31'],
  ['2026-06-01', '2026-06-30'],
  ['2026-11-01', '2026-11-30'],
]

/** 0012 sonrası firma satırı: yeni anahtarlar da dolu */
type Firma = Required<TakvimFirmaSatiri>
interface TarafOzeti {
  borc: number
  odenen: number
  kalan: number
  gecikmis: number
  yakin_7: number
  yas_gelmemis: number
  yas_1_30: number
  yas_31_60: number
  yas_61_90: number
  yas_90p: number
  firma: number
}
type AyOzeti = Record<(typeof AY_ALANLARI)[number], number>
interface Takvim {
  ozet: {
    toplam_borc: number
    toplam_odenen: number
    toplam_kalan: number
    gecikmis: number
    yakin_7: number
    tarihsiz_adet: number
    yas_0_30: number
    yas_31_60: number
    yas_61_90: number
    yas_90p: number
    yas_gelmemis: number
    yas_1_30: number
    taraflar: Partial<Record<Taraf, TarafOzeti>>
  }
  ay_ozet: AyOzeti
  ay_taraflar: Partial<Record<Taraf, AyOzeti>>
  aylar: Array<{ ay: string; borc: number; kalan: number }>
  kategoriler: Array<{ kod: string; borc: number; kalan: number; gecikmis: number; firma: number }>
  kategoriler_tum: Array<{ kod: string; taraf: Taraf; borc: number; kalan: number; gecikmis: number; firma: number }>
  firmalar: Firma[]
}

interface Kapsam {
  taraf?: Taraf | null
  kategoriler?: string[] | null
  firma?: string | null
  bas?: string | null
  son?: string | null
}

const topla = (liste: number[]) => liste.reduce((s, x) => s + x, 0)

/** SENTETIK_VERI: 1-10 numaralı firmalar pazarlamacının (paz@t.local) */
const PAZ_FIRMALARI = new Set(Array.from({ length: 10 }, (_, i) => firmUuid(i + 1)))

/**
 * rpc_takvim yanıtından (r) YALNIZ 0012'nin eklediği anahtarları çıkaran SQL ifadesi: üst düzeyde
 * kategoriler_tum ve ay_taraflar, özette taraflar, firma satırlarında altı anahtar. Kalan, önceki
 * uygulama sürümünün okuduğu yanıttır; metni 0012 öncesiyle harfi harfine aynı olmalıdır.
 */
const ESKI_YANIT_SQL = `jsonb_set(
  (r - 'kategoriler_tum'::text - 'ay_taraflar'::text) #- '{ozet,taraflar}',
  '{firmalar}',
  coalesce((select jsonb_agg(f.v - array['once_gecikmis', 'sonra_gecikmis', 'kalan_vadeli', 'kalan_pesin', 'gecikmis_vadeli', 'gecikmis_pesin'] order by f.n)
            from jsonb_array_elements(r -> 'firmalar') with ordinality as f(v, n)), '[]'::jsonb))`

describe.skipIf(!SOCKET)('0006: rpc_takvim', () => {
  let pool: Pool

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB)
    await pool.query(SENTETIK_VERI)
    await pool.query(IKI_TARAFLI_VERI)
    await runRecompute(createPgShim(pool), 'setup', 'test@t.local')
  }, 120_000)

  afterAll(async () => {
    await pool?.end()
  })

  /** `kim`: kullanıcı kimliği (her çağrı kendi işleminde) ya da açık bir işlemin sorgu işlevi (geciciVeriyle) */
  const calistir = <T>(kim: string | Sorgu, sql: string, params: unknown[]): Promise<T[]> =>
    typeof kim === 'string' ? kullaniciOlarak<T>(pool, kim, sql, params) : kim<T>(sql, params)

  async function takvim(kim: string | Sorgu, side: string | null, bas: string, son: string, kategoriler: string[] | null = null): Promise<Takvim> {
    const [r] = await calistir<{ r: Takvim }>(kim, `select public.rpc_takvim($1, $2, $3, $4, $5) as r`, [side, bas, son, BUGUN, kategoriler])
    return r.r
  }

  async function dokum(kim: string | Sorgu, k: Kapsam = {}): Promise<GecikmeVerisi> {
    const [r] = await calistir<{ r: GecikmeVerisi }>(kim, `select public.rpc_gecikme_dokumu($1, $2, $3, $4, $5, $6) as r`, [
      BUGUN,
      k.taraf ?? null,
      k.kategoriler ?? null,
      k.firma ?? null,
      k.bas ?? null,
      k.son ?? null,
    ])
    return r.r
  }

  async function kalemler(kim: string | Sorgu, firma: string, k: Kapsam & { yalnizGecikmis?: boolean; sinir?: number | null } = {}): Promise<KalemVerisi> {
    const [r] = await calistir<{ r: KalemVerisi }>(kim, `select public.rpc_taksit_kalemleri($1, $2, $3, $4, $5, $6, $7, $8) as r`, [
      BUGUN,
      firma,
      k.bas ?? null,
      k.son ?? null,
      k.taraf ?? null,
      k.kategoriler ?? null,
      k.yalnizGecikmis ?? false,
      k.sinir === undefined ? 500 : k.sinir,
    ])
    return r.r
  }

  /** Dökümün firma başına toplamı (satırlar: [firma sırası, ay, taraf, tutar, adet, en eski]) */
  function firmaToplamlari(d: GecikmeVerisi): Map<string, number> {
    const m = new Map<string, number>()
    for (const [sira, , , tutar] of d.satirlar) m.set(d.firmalar[sira].id, (m.get(d.firmalar[sira].id) ?? 0) + tutar)
    return m
  }

  it('göç ikinci kez uygulanabilir (idempotent)', async () => {
    await pool.query(gocSql('0006_takvim.sql'))
    // 0006 fonksiyonları eski gövdeyle yeniden kurdu → sonraki göçler de yeniden uygulanır ki
    // bu dosyadaki diğer testler güncel tanımlarla koşsun
    for (const f of gocler().filter((g) => g > '0006_takvim.sql')) await pool.query(gocSql(f))
    const r = await pool.query(`select count(*)::int as n from pg_proc where proname = 'rpc_takvim'`)
    expect(r.rows[0].n).toBe(1) // aşırı yükleme yok
  })

  it('süzgeçsiz: eski rpc_matris_ay ile birebir aynı (iki taraf, üç ay)', async () => {
    for (const side of ['VADELI', 'PESIN']) {
      for (const [bas, son] of [
        ['2026-03-01', '2026-03-31'],
        ['2026-06-01', '2026-06-30'],
        ['2026-11-01', '2026-11-30'],
      ]) {
        const yeni = await takvim(KULLANICI.TAHSILAT, side, bas, son)
        const [eski] = await kullaniciOlarak<{ r: { ozet: Takvim['ozet']; firmalar: Firma[] } }>(
          pool,
          KULLANICI.TAHSILAT,
          `select public.rpc_matris_ay($1, $2, $3, $4) as r`,
          [side, bas, son, BUGUN],
        )
        const ozle = (f: Firma) => [f.firm_id, f.toplam_borc, f.toplam_odeme, f.toplam_kalan, f.once_kalan, f.sonra_kalan, f.tarihsiz, JSON.stringify(f.gunler)]
        expect(yeni.firmalar.map(ozle)).toEqual(eski.r.firmalar.map(ozle))
        expect(yeni.ozet.toplam_kalan).toBe(eski.r.ozet.toplam_kalan)
        expect(yeni.ozet.toplam_odenen).toBe(eski.r.ozet.toplam_odenen)
        expect(yeni.ozet.gecikmis).toBe(eski.r.ozet.gecikmis)
        expect(yeni.ozet.tarihsiz_adet).toBe(eski.r.ozet.tarihsiz_adet)
      }
    }
  })

  it('kategori süzgeci: yalnız o tip; tip toplamları genel toplamı verir', async () => {
    const hepsi = await takvim(KULLANICI.TAHSILAT, 'VADELI', '2026-06-01', '2026-06-30')
    expect(hepsi.kategoriler.map((k) => k.kod).sort()).toEqual(['KONSINYE', 'KONSINYE_PESIN'])
    expect(hepsi.kategoriler.reduce((s, k) => s + k.kalan, 0)).toBe(hepsi.ozet.toplam_kalan)
    expect(hepsi.kategoriler.reduce((s, k) => s + k.gecikmis, 0)).toBe(hepsi.ozet.gecikmis)

    const kp = await takvim(KULLANICI.TAHSILAT, 'VADELI', '2026-06-01', '2026-06-30', ['KONSINYE_PESIN'])
    const kpTip = hepsi.kategoriler.find((k) => k.kod === 'KONSINYE_PESIN')!
    expect(kp.ozet.toplam_kalan).toBe(kpTip.kalan)
    expect(kp.ozet.gecikmis).toBe(kpTip.gecikmis)
    // tip listesi süzgeçten bağımsızdır (süzgeç düğmeleri hep görünür)
    expect(kp.kategoriler).toEqual(hepsi.kategoriler)
    // süzülmüş firmalar gerçekten o tipte taksiti olanlar
    const kpFirmalar = await pool.query(
      `select distinct t.firm_id from public.installments t join public.invoices i on i.id = t.invoice_id
       where t.side = 'VADELI' and t.remaining_eur_cents is not null
         and coalesce(i.sale_type_override, i.sale_type_auto) = 'KONSINYE_PESIN'
         and (t.remaining_eur_cents > 0 or t.due_date between '2026-06-01' and '2026-06-30')`,
    )
    expect(new Set(kp.firmalar.map((f) => f.firm_id))).toEqual(new Set(kpFirmalar.rows.map((r) => r.firm_id)))
    // boş dizi = süzgeç yok
    const bos = await takvim(KULLANICI.TAHSILAT, 'VADELI', '2026-06-01', '2026-06-30', [])
    expect(bos.ozet.toplam_kalan).toBe(hepsi.ozet.toplam_kalan)
  })

  it('firma gecikmişi, ay özeti, 7 gün ve ay listesi kaynak taksitlerle tutar', async () => {
    const t = await takvim(KULLANICI.TAHSILAT, 'VADELI', '2026-06-01', '2026-06-30')
    const kaynak = await pool.query<{ firm_id: string; due_date: string; kalan: number; borc: number }>(
      `select firm_id, due_date, remaining_eur_cents as kalan, amount_eur_cents as borc
       from public.installments where side = 'VADELI' and remaining_eur_cents is not null`,
    )
    const gecikmisOf = new Map<string, number>()
    for (const r of kaynak.rows) if (r.due_date < BUGUN) gecikmisOf.set(r.firm_id, (gecikmisOf.get(r.firm_id) ?? 0) + r.kalan)
    for (const f of t.firmalar) expect(f.gecikmis).toBe(gecikmisOf.get(f.firm_id) ?? 0)

    const ay = kaynak.rows.filter((r) => r.due_date >= '2026-06-01' && r.due_date <= '2026-06-30')
    expect(t.ay_ozet.borc).toBe(ay.reduce((s, r) => s + r.borc, 0))
    expect(t.ay_ozet.kalan).toBe(ay.reduce((s, r) => s + r.kalan, 0))
    expect(t.ay_ozet.gecikmis).toBe(ay.filter((r) => r.due_date < BUGUN).reduce((s, r) => s + r.kalan, 0))
    expect(t.ozet.yakin_7).toBe(
      kaynak.rows.filter((r) => r.due_date >= BUGUN && r.due_date <= '2026-06-21').reduce((s, r) => s + r.kalan, 0),
    )
    expect(t.aylar.reduce((s, a) => s + a.kalan, 0)).toBe(t.ozet.toplam_kalan)
    expect(t.aylar.map((a) => a.ay)).toEqual([...t.aylar.map((a) => a.ay)].sort())
  })

  it('RLS: pazarlamacı yalnız kendi firmaları; anonim çağıramaz; geçersiz taraf reddedilir', async () => {
    const kendi = new Set(Array.from({ length: 10 }, (_, i) => firmUuid(i + 1)))
    const p = await takvim(KULLANICI.PAZ, 'VADELI', '2026-06-01', '2026-06-30')
    expect(p.firmalar.length).toBeGreaterThan(0)
    expect(p.firmalar.every((f) => kendi.has(f.firm_id))).toBe(true)
    const pasif = await takvim(KULLANICI.PASIF, 'VADELI', '2026-06-01', '2026-06-30')
    expect(pasif.firmalar).toHaveLength(0)
    await expect(
      kullaniciOlarak(pool, null, `select public.rpc_takvim('VADELI', '2026-06-01', '2026-06-30', '2026-06-15')`),
    ).rejects.toThrow(/permission denied/)
    await expect(takvim(KULLANICI.TAHSILAT, 'SACMA', '2026-06-01', '2026-06-30')).rejects.toThrow(/geçersiz taraf/)
  })

  // -------------------------------------------------------------------------
  // 0012_borclar.sql
  // -------------------------------------------------------------------------
  describe('0012: iki taraf birlikte, gecikme dökümü ve kalemler', () => {
    interface Kaynak {
      firm_id: string
      side: Taraf
      due_date: string
      borc: number
      kalan: number
      kategori: string
    }
    let onbellek: Kaynak[] | null = null
    /** Hesaplanmış bütün taksitler (fonksiyonların okuduğu taban) */
    async function kaynak(): Promise<Kaynak[]> {
      if (!onbellek) {
        const r = await pool.query<Kaynak>(
          `select t.firm_id, t.side, t.due_date, t.amount_eur_cents as borc, t.remaining_eur_cents as kalan,
                  coalesce(i.sale_type_override, i.sale_type_auto) as kategori
           from public.installments t join public.invoices i on i.id = t.invoice_id
           where t.remaining_eur_cents is not null`,
        )
        onbellek = r.rows
      }
      return onbellek
    }
    /** gecikmiş tanımı: vade < bugün ve kalan > 0 */
    const gecikmisi = (r: Kaynak) => (r.due_date < BUGUN && r.kalan > 0 ? r.kalan : 0)
    const aralikta = (r: Kaynak, bas: string | null, son: string | null) => (bas === null || r.due_date >= bas) && (son === null || r.due_date <= son)

    it('test verisi senaryoları taşır: iki tarafı da açık / gecikmiş firmalar, tek tarafı kapanmış firmalar (testler boşa dönmesin)', async () => {
      const k = await kaynak()
      for (const taraf of TARAFLAR) {
        const s = k.filter((r) => r.side === taraf)
        expect(topla(s.map(gecikmisi)), taraf).toBeGreaterThan(0)
        expect(s.some((r) => r.kalan === 0), taraf).toBe(true)
      }
      expect(k.some((r) => r.due_date >= BUGUN && r.kalan > 0)).toBe(true)
      // kalan hiçbir zaman eksi değildir: "kalan > 0" süzgeci toplamı değiştirmez
      expect(k.every((r) => r.kalan >= 0)).toBe(true)

      const firmaBasina = new Map<string, Record<Taraf, { satir: number; kalan: number; gecikmis: number }>>()
      for (const r of k) {
        const f = firmaBasina.get(r.firm_id) ?? { VADELI: { satir: 0, kalan: 0, gecikmis: 0 }, PESIN: { satir: 0, kalan: 0, gecikmis: 0 } }
        f[r.side].satir++
        f[r.side].kalan += r.kalan
        f[r.side].gecikmis += gecikmisi(r)
        firmaBasina.set(r.firm_id, f)
      }
      const firmalar = Array.from(firmaBasina.entries())
      const say = (kosul: (f: Record<Taraf, { satir: number; kalan: number; gecikmis: number }>) => boolean, yalnizPaz = false) =>
        firmalar.filter(([id, f]) => kosul(f) && (!yalnizPaz || PAZ_FIRMALARI.has(id))).length
      // iki tarafta da kalan / gecikmiş (pazarlamacının firmaları arasında da)
      expect(say((f) => f.VADELI.kalan > 0 && f.PESIN.kalan > 0)).toBeGreaterThanOrEqual(5)
      expect(say((f) => f.VADELI.gecikmis > 0 && f.PESIN.gecikmis > 0)).toBeGreaterThanOrEqual(5)
      expect(say((f) => f.VADELI.gecikmis > 0 && f.PESIN.gecikmis > 0, true)).toBeGreaterThanOrEqual(2)
      // bir tarafı tamamen kapanmış, öbür tarafı açık
      expect(say((f) => f.PESIN.satir > 0 && f.PESIN.kalan === 0 && f.VADELI.kalan > 0)).toBeGreaterThanOrEqual(3)
      // tek taraflı firma da var
      expect(say((f) => f.PESIN.satir === 0 || f.VADELI.satir === 0)).toBeGreaterThanOrEqual(5)
      // gecikmişi olmayan ama borcu olan firma da var
      expect(say((f) => f.VADELI.kalan + f.PESIN.kalan > 0 && f.VADELI.gecikmis + f.PESIN.gecikmis === 0)).toBeGreaterThanOrEqual(3)
    })

    it('taraf verilmezse iki taraf birlikte gelir: her rakam Konsinye + Peşin toplamıdır', async () => {
      const k = await kaynak()
      for (const [bas, son] of AYLAR) {
        const tum = await takvim(KULLANICI.TAHSILAT, null, bas, son)
        const v = await takvim(KULLANICI.TAHSILAT, 'VADELI', bas, son)
        const p = await takvim(KULLANICI.TAHSILAT, 'PESIN', bas, son)

        // "Tümü" toplamı = eski Konsinye sayfası + eski Peşin sayfası
        for (const alan of [
          'toplam_borc',
          'toplam_odenen',
          'toplam_kalan',
          'gecikmis',
          'yakin_7',
          'tarihsiz_adet',
          'yas_0_30',
          'yas_31_60',
          'yas_61_90',
          'yas_90p',
          'yas_gelmemis',
          'yas_1_30',
        ] as const) {
          expect(tum.ozet[alan], `${bas} ${alan}`).toBe(v.ozet[alan] + p.ozet[alan])
        }
        for (const alan of AY_ALANLARI) expect(tum.ay_ozet[alan], alan).toBe(v.ay_ozet[alan] + p.ay_ozet[alan])
        // seçili ayın taraf kırılımı: iki tarafın toplamı ay özetidir; her taraf kendi sayfasındaki ay özetidir
        // (o ayda satırı olmayan taraf yer almaz; kendi sayfasındaki ay özeti sıfırdır)
        const sifir: AyOzeti = { borc: 0, odeme: 0, kalan: 0, gecikmis: 0 }
        for (const alan of AY_ALANLARI) expect(topla(TARAFLAR.map((x) => tum.ay_taraflar[x]?.[alan] ?? 0)), `${bas} ay_taraflar ${alan}`).toBe(tum.ay_ozet[alan])
        expect(tum.ay_taraflar.VADELI ?? sifir, `${bas} VADELI`).toEqual(v.ay_ozet)
        expect(tum.ay_taraflar.PESIN ?? sifir, `${bas} PESIN`).toEqual(p.ay_ozet)
        // tek taraflı çağrıda kırılım yalnız o taraftır ve ay özetinin kendisidir
        expect(v.ay_taraflar).toEqual(tum.ay_taraflar.VADELI ? { VADELI: v.ay_ozet } : {})
        expect(p.ay_taraflar).toEqual(tum.ay_taraflar.PESIN ? { PESIN: p.ay_ozet } : {})

        const va = new Map(v.aylar.map((a) => [a.ay, a]))
        const pa = new Map(p.aylar.map((a) => [a.ay, a]))
        expect(tum.aylar.map((a) => a.ay)).toEqual(Array.from(new Set([...va.keys(), ...pa.keys()])).sort())
        for (const a of tum.aylar) {
          expect(a.borc, a.ay).toBe((va.get(a.ay)?.borc ?? 0) + (pa.get(a.ay)?.borc ?? 0))
          expect(a.kalan, a.ay).toBe((va.get(a.ay)?.kalan ?? 0) + (pa.get(a.ay)?.kalan ?? 0))
        }

        // satırlar: iki listenin birleşimi; hücre = o firmanın o gündeki bütün borçları
        const vf = new Map(v.firmalar.map((f) => [f.firm_id, f]))
        const pf = new Map(p.firmalar.map((f) => [f.firm_id, f]))
        expect(new Set(tum.firmalar.map((f) => f.firm_id))).toEqual(new Set([...vf.keys(), ...pf.keys()]))
        expect(tum.firmalar.length).toBeGreaterThan(0)
        for (const f of tum.firmalar) {
          const a = vf.get(f.firm_id)
          const b = pf.get(f.firm_id)
          // listede olmayan tarafta kalan yoktur; kalana bağlı her rakam toplanır
          for (const alan of ['toplam_kalan', 'once_kalan', 'sonra_kalan', 'gecikmis', 'once_gecikmis', 'sonra_gecikmis'] as const) {
            expect(f[alan], `${f.kod} ${alan}`).toBe((a?.[alan] ?? 0) + (b?.[alan] ?? 0))
          }
          expect(f.tarihsiz).toBe((a?.tarihsiz ?? false) || (b?.tarihsiz ?? false))
          const gunler = Array.from(new Set([...Object.keys(a?.gunler ?? {}), ...Object.keys(b?.gunler ?? {})])).sort()
          expect(Object.keys(f.gunler).sort()).toEqual(gunler)
          for (const g of gunler) expect(f.gunler[g], `${f.kod} ${g}`).toEqual([0, 1, 2].map((i) => (a?.gunler[g]?.[i] ?? 0) + (b?.gunler[g]?.[i] ?? 0)))
          // taraf kırılımı o tarafın kendi sayfasındaki rakamdır
          expect(f.kalan_vadeli).toBe(a?.toplam_kalan ?? 0)
          expect(f.kalan_pesin).toBe(b?.toplam_kalan ?? 0)
          expect(f.gecikmis_vadeli).toBe(a?.gecikmis ?? 0)
          expect(f.gecikmis_pesin).toBe(b?.gecikmis ?? 0)
          // borç ve ödeme (kapanmış taraf listede olmayabilir): kaynaktan
          const s = k.filter((r) => r.firm_id === f.firm_id)
          expect(f.toplam_borc).toBe(topla(s.map((r) => r.borc)))
          expect(f.toplam_odeme).toBe(topla(s.map((r) => r.borc - r.kalan)))
        }
        // satırların toplamı özetle tutar (ekrandaki alt toplam satırı)
        expect(topla(tum.firmalar.map((f) => f.toplam_kalan))).toBe(tum.ozet.toplam_kalan)
        expect(topla(tum.firmalar.map((f) => f.gecikmis))).toBe(tum.ozet.gecikmis)
      }
    })

    it('yeni anahtarlar kaynak taksitlerle tutar: taraf kırılımı, yaşlandırma, firma başına gecikmiş uçları', async () => {
      const k = await kaynak()
      /** her ayda ay_taraflar'da yer alan taraf sayısı (iki taraflı ay gerçekten sınanmış olsun) */
      const aydakiTarafSayilari: number[] = []
      for (const [bas, son] of AYLAR) {
        const t = await takvim(KULLANICI.TAHSILAT, null, bas, son)
        expect(Object.keys(t.ozet.taraflar).sort()).toEqual(['PESIN', 'VADELI'])
        for (const taraf of TARAFLAR) {
          const s = k.filter((r) => r.side === taraf)
          const o = t.ozet.taraflar[taraf]!
          expect(o.borc).toBe(topla(s.map((r) => r.borc)))
          expect(o.odenen).toBe(topla(s.map((r) => r.borc - r.kalan)))
          expect(o.kalan).toBe(topla(s.map((r) => r.kalan)))
          expect(o.gecikmis).toBe(topla(s.map(gecikmisi)))
          expect(o.yakin_7).toBe(topla(s.filter((r) => aralikta(r, BUGUN, gunEkle(BUGUN, 6))).map((r) => r.kalan)))
          expect(o.yas_gelmemis).toBe(topla(s.filter((r) => r.due_date >= BUGUN).map((r) => r.kalan)))
          for (const d of DILIMLER) {
            const a = yasAraligi(d, BUGUN)
            expect(o[d], `${taraf} ${d}`).toBe(topla(s.filter((r) => aralikta(r, a.bas, a.son)).map((r) => r.kalan)))
          }
          expect(o.firma).toBe(new Set(s.filter((r) => r.kalan > 0).map((r) => r.firm_id)).size)
          // beş dilim kalanı tam böler; gecikmiş dört dilim = gecikmiş
          expect(o.yas_gelmemis + o.yas_1_30 + o.yas_31_60 + o.yas_61_90 + o.yas_90p).toBe(o.kalan)
          expect(o.yas_1_30 + o.yas_31_60 + o.yas_61_90 + o.yas_90p).toBe(o.gecikmis)
        }
        for (const alan of ['kalan', 'gecikmis', 'yakin_7', 'yas_gelmemis', 'yas_1_30', 'yas_31_60', 'yas_61_90', 'yas_90p'] as const) {
          const ozet = alan === 'kalan' ? t.ozet.toplam_kalan : t.ozet[alan]
          expect(topla(TARAFLAR.map((x) => t.ozet.taraflar[x]![alan])), alan).toBe(ozet)
        }

        // seçili ayın taraf kırılımı: ay_ozet ile aynı satırlar (ay penceresi); o ayda satırı olmayan taraf yer almaz
        const ayda = k.filter((r) => aralikta(r, bas, son))
        const aydakiTaraflar = TARAFLAR.filter((x) => ayda.some((r) => r.side === x))
        aydakiTarafSayilari.push(aydakiTaraflar.length)
        expect(Object.keys(t.ay_taraflar).sort(), bas).toEqual([...aydakiTaraflar].sort())
        for (const taraf of aydakiTaraflar) {
          const s = ayda.filter((r) => r.side === taraf)
          expect(t.ay_taraflar[taraf], `${bas} ${taraf}`).toEqual({
            borc: topla(s.map((r) => r.borc)),
            odeme: topla(s.map((r) => r.borc - r.kalan)),
            kalan: topla(s.map((r) => r.kalan)),
            gecikmis: topla(s.map(gecikmisi)),
          })
        }
        for (const alan of AY_ALANLARI) expect(topla(TARAFLAR.map((x) => t.ay_taraflar[x]?.[alan] ?? 0)), `${bas} ${alan}`).toBe(t.ay_ozet[alan])

        for (const f of t.firmalar) {
          const s = k.filter((r) => r.firm_id === f.firm_id)
          expect(f.once_gecikmis, f.kod).toBe(topla(s.filter((r) => r.due_date < bas).map(gecikmisi)))
          expect(f.sonra_gecikmis, f.kod).toBe(topla(s.filter((r) => r.due_date > son).map(gecikmisi)))
          expect(f.kalan_vadeli + f.kalan_pesin).toBe(f.toplam_kalan)
          expect(f.gecikmis_vadeli + f.gecikmis_pesin).toBe(f.gecikmis)
          // ekrandaki üç parça (önceki aylar / ay içi / sonraki aylar) firmanın gecikmişini tam böler
          const d = gecikmeDagilimi(f, bas, BUGUN)
          expect(d).toEqual({
            once: f.once_gecikmis,
            ayIci: topla(s.filter((r) => aralikta(r, bas, son)).map(gecikmisi)),
            sonra: f.sonra_gecikmis,
          })
          expect(d.once + d.ayIci + d.sonra).toBe(f.gecikmis)
        }
      }
      // üç ayın içinde hem iki tarafın da vadesi olan hem yalnız bir tarafın vadesi olan ay vardır
      expect(Math.max(...aydakiTarafSayilari)).toBe(2)
      expect(Math.min(...aydakiTarafSayilari)).toBe(1)

      // hiç vadesi olmayan ay: ay özeti sıfır, taraf kırılımı boş nesne (hata değil)
      const bos = await takvim(KULLANICI.TAHSILAT, null, '2031-06-01', '2031-06-30')
      expect(bos.ay_ozet).toEqual({ borc: 0, odeme: 0, kalan: 0, gecikmis: 0 })
      expect(bos.ay_taraflar).toEqual({})
    })

    it('süzgeç düğmeleri (kategori × taraf) taraftan ve süzgeçten bağımsızdır; tek tarafta kırılım yalnız o taraftır', async () => {
      const k = await kaynak()
      const [bas, son] = AYLAR[1]
      const tum = await takvim(KULLANICI.TAHSILAT, null, bas, son)
      const beklenen = new Map<string, { borc: number; kalan: number; gecikmis: number; firma: Set<string> }>()
      for (const r of k) {
        const a = `${r.kategori}|${r.side}`
        const x = beklenen.get(a) ?? { borc: 0, kalan: 0, gecikmis: 0, firma: new Set<string>() }
        x.borc += r.borc
        x.kalan += r.kalan
        x.gecikmis += gecikmisi(r)
        x.firma.add(r.firm_id)
        beklenen.set(a, x)
      }
      expect(tum.kategoriler_tum.map((x) => `${x.kod}|${x.taraf}`).sort()).toEqual(Array.from(beklenen.keys()).sort())
      for (const x of tum.kategoriler_tum) {
        const b = beklenen.get(`${x.kod}|${x.taraf}`)!
        expect([x.borc, x.kalan, x.gecikmis, x.firma], x.kod).toEqual([b.borc, b.kalan, b.gecikmis, b.firma.size])
      }
      expect(topla(tum.kategoriler_tum.map((x) => x.kalan))).toBe(tum.ozet.toplam_kalan)
      expect(topla(tum.kategoriler_tum.map((x) => x.gecikmis))).toBe(tum.ozet.gecikmis)

      const v = await takvim(KULLANICI.TAHSILAT, 'VADELI', bas, son)
      const kp = await takvim(KULLANICI.TAHSILAT, null, bas, son, ['KONSINYE_PESIN'])
      const pesinKat = await takvim(KULLANICI.TAHSILAT, 'VADELI', bas, son, ['PESIN']) // taraf ∩ kategori boş
      for (const t of [v, kp, pesinKat]) expect(t.kategoriler_tum).toEqual(tum.kategoriler_tum)
      expect(Object.keys(v.ozet.taraflar)).toEqual(['VADELI'])
      expect(v.ozet.taraflar.VADELI).toEqual(tum.ozet.taraflar.VADELI)
      expect(Object.keys(kp.ozet.taraflar)).toEqual(['VADELI'])
      expect(kp.ozet.taraflar.VADELI!.kalan).toBe(kp.ozet.toplam_kalan)
      expect(kp.ozet.toplam_kalan).toBe(tum.kategoriler_tum.find((x) => x.kod === 'KONSINYE_PESIN')!.kalan)
      // seçili ayın taraf kırılımı da aynı kurala uyar: tek tarafta yalnız o taraf, süzgeçle birlikte daralır
      expect(Object.keys(tum.ay_taraflar).sort()).toEqual(['PESIN', 'VADELI'])
      expect(v.ay_taraflar).toEqual({ VADELI: tum.ay_taraflar.VADELI })
      expect(kp.ay_taraflar).toEqual({ VADELI: kp.ay_ozet })
      expect(kp.ay_ozet.borc).toBeGreaterThan(0)
      expect(kp.ay_ozet.borc).toBeLessThan(v.ay_ozet.borc)
      // eski "kategoriler" anahtarı seçili tarafın tipleridir; taraf yokken bütün tipler
      expect(tum.kategoriler.map((x) => x.kod).sort()).toEqual(['KONSINYE', 'KONSINYE_PESIN', 'PESIN'])
      expect(v.kategoriler.map((x) => x.kod).sort()).toEqual(['KONSINYE', 'KONSINYE_PESIN'])
      // boş kesişim: sıfırlar ve boş liste (hata değil)
      expect(pesinKat.ozet.toplam_kalan).toBe(0)
      expect(pesinKat.ozet.taraflar).toEqual({})
      expect(pesinKat.ay_taraflar).toEqual({})
      expect(pesinKat.firmalar).toEqual([])
    })

    type DokumKapsami = { taraf: Taraf | null; kategoriler: string[] | null }

    /**
     * Bir kapsam ve ay için ekrandaki HER "gecikmiş" rakamı = dökümün bir süzgeci. `kim` açık bir işlemin
     * sorgu işlevi de olabilir: aynı eşitlikler elle bozulmuş veride de (eksi kalan) sınanır.
     * Ekrana yeni bir "gecikmiş" rakamı eklenirse BURAYA eklenir.
     */
    async function gecikmisEsitlikleri(kim: string | Sorgu, kapsam: DokumKapsami, bas: string, son: string): Promise<Takvim> {
      const ad = `${kapsam.taraf ?? 'tümü'} ${kapsam.kategoriler?.join('+') ?? ''} ${bas}`
      const t = await takvim(kim, kapsam.taraf, bas, son, kapsam.kategoriler)
      const firmaOf = new Map(t.firmalar.map((f) => [f.firm_id, f]))
      expect(t.ozet.gecikmis, ad).toBeGreaterThan(0)

      // 1) Özet şeridi "Gecikmiş" ve satırlardaki "… gecikmiş" (tüm vadeler)
      const hepsi = await dokum(kim, kapsam)
      expect(hepsi.toplam, ad).toBe(t.ozet.gecikmis)
      expect(topla(hepsi.satirlar.map((s) => s[3])), ad).toBe(hepsi.toplam)
      expect(topla(hepsi.satirlar.map((s) => s[4])), ad).toBe(hepsi.adet)
      const firmaBasina = firmaToplamlari(hepsi)
      expect(new Set(firmaBasina.keys())).toEqual(new Set(t.firmalar.filter((f) => f.gecikmis > 0).map((f) => f.firm_id)))
      for (const [id, tutar] of firmaBasina) expect(tutar, `${ad} ${id}`).toBe(firmaOf.get(id)!.gecikmis)
      // taraf ayrımı her satırda: toplamı firmanın taraf kırılımıdır
      for (const taraf of TARAFLAR) {
        expect(topla(hepsi.satirlar.filter((s) => s[2] === taraf).map((s) => s[3])), `${ad} ${taraf}`).toBe(
          topla(t.firmalar.map((f) => (taraf === 'VADELI' ? f.gecikmis_vadeli : f.gecikmis_pesin))),
        )
        expect(topla(hepsi.satirlar.filter((s) => s[2] === taraf).map((s) => s[3])), `${ad} özet ${taraf}`).toBe(t.ozet.taraflar[taraf]?.gecikmis ?? 0)
      }
      // saf model: alt toplam satırı (tablodaki süzgeçle) ve tek firma
      const model = gecikmeDokumuKur(hepsi)
      expect(model.tutar).toBe(t.ozet.gecikmis)
      const gorunen = t.firmalar.filter((_, i) => i % 3 === 0)
      expect(gecikmeDokumuKur(hepsi, new Set(gorunen.map((f) => f.firm_id))).tutar, ad).toBe(topla(gorunen.map((f) => f.gecikmis)))

      // 2) "Önceki aylar" hücreleri ve alt toplamı
      const once = await dokum(kim, { ...kapsam, son: gunEkle(bas, -1) })
      expect(once.toplam, ad).toBe(topla(t.firmalar.map((f) => f.once_gecikmis)))
      const onceOf = firmaToplamlari(once)
      for (const f of t.firmalar) expect(onceOf.get(f.firm_id) ?? 0, `${ad} önce ${f.kod}`).toBe(f.once_gecikmis)

      // 3) "Sonraki aylar" hücreleri ve alt toplamı
      const sonra = await dokum(kim, { ...kapsam, bas: gunEkle(son, 1) })
      expect(sonra.toplam, ad).toBe(topla(t.firmalar.map((f) => f.sonra_gecikmis)))
      const sonraOf = firmaToplamlari(sonra)
      for (const f of t.firmalar) expect(sonraOf.get(f.firm_id) ?? 0, `${ad} sonra ${f.kod}`).toBe(f.sonra_gecikmis)

      // 4) Özet şeridi "… kalan → vadesi geçti" (seçili ayın içi) ve taraf kırılımı (ay_taraflar)
      const ayIci = await dokum(kim, { ...kapsam, bas, son })
      expect(ayIci.toplam, ad).toBe(t.ay_ozet.gecikmis)
      for (const taraf of TARAFLAR) {
        expect(topla(ayIci.satirlar.filter((s) => s[2] === taraf).map((s) => s[3])), `${ad} ay içi ${taraf}`).toBe(t.ay_taraflar[taraf]?.gecikmis ?? 0)
      }
      // üç parça = tamamı
      expect(once.toplam + ayIci.toplam + sonra.toplam, ad).toBe(hepsi.toplam)

      // 5) Yaşlandırma kutuları ve taraf kırılımları
      for (const d of DILIMLER) {
        const a = yasAraligi(d, BUGUN)
        const dilim = await dokum(kim, { ...kapsam, bas: a.bas, son: a.son })
        expect(dilim.toplam, `${ad} ${d}`).toBe(t.ozet[d])
        for (const taraf of TARAFLAR) {
          expect(topla(dilim.satirlar.filter((s) => s[2] === taraf).map((s) => s[3])), `${ad} ${d} ${taraf}`).toBe(t.ozet.taraflar[taraf]?.[d] ?? 0)
        }
      }
      return t
    }

    /** Süzgeç düğmelerindeki gecikmiş rakamları (kategori × taraf) = dökümün taraf / kategori süzgeci */
    async function dugmeEsitlikleri(kim: string | Sorgu, t: Takvim): Promise<void> {
      // Tümü · Konsinye tarafı · Peşin tarafı
      for (const taraf of TARAFLAR) {
        expect((await dokum(kim, { taraf })).toplam, taraf).toBe(topla(t.kategoriler_tum.filter((x) => x.taraf === taraf).map((x) => x.gecikmis)))
      }
      // tek tek kategoriler
      for (const kod of new Set(t.kategoriler_tum.map((x) => x.kod))) {
        expect((await dokum(kim, { kategoriler: [kod] })).toplam, kod).toBe(topla(t.kategoriler_tum.filter((x) => x.kod === kod).map((x) => x.gecikmis)))
      }
    }

    it('her "gecikmiş" rakamı dökümün bir süzgeciyle kuruşu kuruşuna aynıdır', async () => {
      const kapsamlar: DokumKapsami[] = [
        { taraf: null, kategoriler: null },
        { taraf: 'VADELI', kategoriler: null },
        { taraf: 'PESIN', kategoriler: null },
        { taraf: null, kategoriler: ['KONSINYE_PESIN'] },
        { taraf: 'VADELI', kategoriler: ['KONSINYE', 'KONSINYE_PESIN'] },
        { taraf: null, kategoriler: ['PESIN', 'KONSINYE'] },
      ]
      for (const kapsam of kapsamlar) {
        for (const [bas, son] of AYLAR) await gecikmisEsitlikleri(KULLANICI.TAHSILAT, kapsam, bas, son)
      }
    })

    it('süzgeç düğmelerindeki gecikmiş rakamları ve tek firma dökümü de aynıdır', async () => {
      const [bas, son] = AYLAR[1]
      const t = await takvim(KULLANICI.TAHSILAT, null, bas, son)
      await dugmeEsitlikleri(KULLANICI.TAHSILAT, t)
      // tek firma: sunucu süzgeci = tablodaki satır; ay satırları toplamı verir
      const gecikenler = t.firmalar.filter((f) => f.gecikmis > 0)
      expect(gecikenler.length).toBeGreaterThan(5)
      for (const f of gecikenler.slice(0, 6)) {
        const d = await dokum(KULLANICI.TAHSILAT, { firma: f.firm_id })
        expect(d.toplam, f.kod).toBe(f.gecikmis)
        expect(d.firmalar.map((x) => [x.id, x.kod, x.ad])).toEqual([[f.firm_id, f.kod, f.ad]])
        const model = gecikmeDokumuKur(d)
        expect(model.firmaSayisi).toBe(1)
        expect(topla(model.aylar.map((a) => a.tutar))).toBe(f.gecikmis)
        expect(model.aylar.map((a) => a.ay)).toEqual([...model.aylar.map((a) => a.ay)].sort())
        expect(model.aylar.every((a) => a.enEski < BUGUN && a.enEski.startsWith(a.ay))).toBe(true)
      }
      // sorumlu bilgisi firmayla birlikte gelir (e-postanın @ öncesi, büyük harf)
      const d = await dokum(KULLANICI.TAHSILAT)
      expect(new Set(d.firmalar.map((x) => x.sorumlu))).toEqual(new Set(['PAZ', 'DIGER']))
      // firmalar koda göre sıralı; satırlar ay, firma sırası, taraf sırasında
      expect(d.firmalar.map((x) => x.kod)).toEqual([...d.firmalar.map((x) => x.kod)].sort())
      const anahtar = d.satirlar.map((s) => `${s[1]}|${String(s[0]).padStart(4, '0')}|${s[2]}`)
      expect(anahtar).toEqual([...anahtar].sort())
      expect(new Set(anahtar).size).toBe(anahtar.length)
    })

    it('kalemler: hücre ve döküm satırı toplamlarıyla tutar; sıralı; satır sınırı toplamı bozmaz', async () => {
      const [bas, son] = AYLAR[1]
      const t = await takvim(KULLANICI.TAHSILAT, null, bas, son)
      const sutunlar = haftaSutunlari(bas, son, BUGUN)
      let hucreSayisi = 0
      // ayda vadesi olan firmalar; iki tarafı da açık olanlar öne (hücrede iki tarafın kalemleri birlikte)
      const ayda = t.firmalar.filter((f) => Object.keys(f.gunler).length > 0)
      const secilen = [...ayda.filter((f) => f.kalan_vadeli > 0 && f.kalan_pesin > 0).slice(0, 5), ...ayda.filter((f) => !(f.kalan_vadeli > 0 && f.kalan_pesin > 0)).slice(0, 5)]
      expect(secilen.length).toBe(10)
      let ikiTarafliHucre = 0
      for (const f of secilen) {
        // bir haftaya tıklama: o aralıktaki BÜTÜN kalemler (ödenmişler dahil)
        for (const s of sutunlar) {
          const h = sutunHucresi(f.gunler, s, BUGUN)
          if (!h) continue
          hucreSayisi++
          const k = await kalemler(KULLANICI.TAHSILAT, f.firm_id, { bas: s.bas, son: s.son })
          expect([k.toplam.borc, k.toplam.odeme, k.toplam.kalan], `${f.kod} ${s.baslik}`).toEqual([h.borc, h.odeme, h.kalan])
          expect(k.toplam.gecikmis).toBe(h.gecikmis)
          expect(k.kesildi).toBe(false)
          expect(k.firma).toEqual({ id: f.firm_id, kod: f.kod, ad: f.ad })
          expect(kalemToplami(k.kalemler, BUGUN)).toEqual(k.toplam)
          expect(k.kalemler.every((x) => x.vade >= s.bas && x.vade <= s.son)).toBe(true)
          expect(k.kalemler.every((x) => x.borc - x.odeme === x.kalan && x.kalan >= 0)).toBe(true)
          const sira = k.kalemler.map((x) => `${x.vade}|${x.fis_no}|${String(x.seq).padStart(4, '0')}`)
          expect(sira).toEqual([...sira].sort())
          if (new Set(k.kalemler.map((x) => x.taraf)).size === 2) ikiTarafliHucre++
        }
        // gecikme dökümünde ay satırı → o ayın gecikmiş kalemleri
        const d = gecikmeDokumuKur(await dokum(KULLANICI.TAHSILAT, { firma: f.firm_id }))
        for (const ay of d.aylar) {
          const [y, a] = ay.ay.split('-').map(Number)
          const aySon = new Date(Date.UTC(y, a, 0)).toISOString().slice(0, 10)
          const k = await kalemler(KULLANICI.TAHSILAT, f.firm_id, { bas: `${ay.ay}-01`, son: aySon, yalnizGecikmis: true })
          expect(k.toplam.kalan, `${f.kod} ${ay.ay}`).toBe(ay.tutar)
          expect(k.toplam.gecikmis).toBe(ay.tutar)
          expect(k.toplam.adet).toBe(ay.adet)
          expect(k.kalemler.every((x) => x.kalan > 0 && x.vade < BUGUN)).toBe(true)
          expect(k.kalemler[0].vade).toBe(ay.enEski)
        }
      }
      expect(hucreSayisi).toBeGreaterThanOrEqual(10)
      expect(ikiTarafliHucre).toBeGreaterThan(0)

      // taraf ve kategori süzgeci kalemlerde de geçerli
      const f = t.firmalar.find((x) => x.kalan_vadeli > 0 && x.kalan_pesin > 0 && x.gecikmis_vadeli > 0)!
      expect(f).toBeDefined()
      const hepsi = await kalemler(KULLANICI.TAHSILAT, f.firm_id)
      const v = await kalemler(KULLANICI.TAHSILAT, f.firm_id, { taraf: 'VADELI' })
      const p = await kalemler(KULLANICI.TAHSILAT, f.firm_id, { taraf: 'PESIN' })
      expect(hepsi.toplam.kalan).toBe(f.toplam_kalan)
      expect([v.toplam.kalan, p.toplam.kalan]).toEqual([f.kalan_vadeli, f.kalan_pesin])
      expect(v.kalemler.every((x) => x.taraf === 'VADELI')).toBe(true)
      expect(v.toplam.adet + p.toplam.adet).toBe(hepsi.toplam.adet)
      const kp = await kalemler(KULLANICI.TAHSILAT, f.firm_id, { kategoriler: ['KONSINYE_PESIN'] })
      expect(kp.kalemler.every((x) => x.kategori === 'KONSINYE_PESIN')).toBe(true)
      expect(kp.toplam.adet).toBeLessThan(hepsi.toplam.adet)

      // satır sınırı: liste kesilir, toplam TÜM kalemleri kapsar
      expect(hepsi.toplam.adet).toBeGreaterThan(3)
      expect(hepsi.sinir).toBe(500)
      const kisa = await kalemler(KULLANICI.TAHSILAT, f.firm_id, { sinir: 3 })
      expect(kisa.kalemler).toEqual(hepsi.kalemler.slice(0, 3))
      expect([kisa.sinir, kisa.kesildi]).toEqual([3, true])
      expect(kisa.toplam).toEqual(hepsi.toplam)
      // sınır 1–2000 arasına çekilir; boş değer varsayılandır
      expect((await kalemler(KULLANICI.TAHSILAT, f.firm_id, { sinir: 0 })).kalemler).toHaveLength(1)
      expect((await kalemler(KULLANICI.TAHSILAT, f.firm_id, { sinir: -5 })).sinir).toBe(1)
      expect((await kalemler(KULLANICI.TAHSILAT, f.firm_id, { sinir: 999_999 })).sinir).toBe(2000)
      expect((await kalemler(KULLANICI.TAHSILAT, f.firm_id, { sinir: null })).sinir).toBe(500)
    })

    it('EKSİ kalanlı gecikmiş taksit (elle bozulmuş veri): tıklanan her gecikmiş rakamı yine dökümün ve kalem listesinin toplamıdır', async () => {
      // Motor eksi kalan üretmez (yukarıda sınanır) ama veritabanında bunu zorlayan bir kısıt yoktur. "Gecikmiş"
      // koşulu (vade < bugün VE kalan > 0) üç fonksiyonda harfiyen aynı olmasaydı böyle bir satır, tıklanan rakam ile
      // açılan dökümün toplamını birbirinden ayırırdı. Dört taksit işlemin içinde eksiye çevrilir; sonunda geri alınır.
      const [bas, son] = AYLAR[0] // Mart: "önceki aylar" = Ocak–Şubat, "sonraki aylar" = Nisan → dün
      const temiz = await takvim(KULLANICI.TAHSILAT, null, bas, son)
      const bozulacak: Array<{ ad: string; bas: string; son: string; taraf: Taraf; eksi: number }> = [
        { ad: 'önceki aylar, Konsinye', bas: '2026-01-01', son: gunEkle(bas, -1), taraf: 'VADELI', eksi: -1_111 },
        { ad: 'ay içi, Peşin', bas, son, taraf: 'PESIN', eksi: -2_222 },
        { ad: 'ay içi, Konsinye', bas, son, taraf: 'VADELI', eksi: -3_333 },
        { ad: 'sonraki aylar, Peşin', bas: gunEkle(son, 1), son: gunEkle(BUGUN, -1), taraf: 'PESIN', eksi: -4_444 },
      ]
      const bozulan: Array<{ id: string; firm_id: string; kalan: number; eksi: number }> = []
      let kaynakta = { net: 0, gecikmis: 0 }

      await geciciVeriyle(
        pool,
        KULLANICI.TAHSILAT,
        async (yaz) => {
          for (const b of bozulacak) {
            const [satir] = await yaz<{ id: string; firm_id: string; kalan: number }>(
              `select t.id, t.firm_id, t.remaining_eur_cents as kalan
               from public.installments t
               join public.firms f on f.id = t.firm_id
               join public.invoices i on i.id = t.invoice_id
               where t.remaining_eur_cents > 0 and t.side = $1 and t.due_date between $2 and $3
               order by f.code_norm, i.fis_no, t.seq
               limit 1`,
              [b.taraf, b.bas, b.son],
            )
            expect(satir, b.ad).toBeDefined()
            await yaz(`update public.installments set remaining_eur_cents = $2 where id = $1`, [satir.id, b.eksi])
            bozulan.push({ ...satir, eksi: b.eksi })
          }
          const toplamlar = await yaz<{ net: number; gecikmis: number }>(
            `select coalesce(sum(remaining_eur_cents) filter (where due_date < $1), 0)::bigint as net,
                    coalesce(sum(remaining_eur_cents) filter (where due_date < $1 and remaining_eur_cents > 0), 0)::bigint as gecikmis
             from public.v_installments_scope`,
            [BUGUN],
          )
          kaynakta = toplamlar[0]
        },
        async (sor) => {
          // denetim: bozulma gerçekleşti — "kalan > 0" koşulu olmayan toplam gecikmişten ayrışıyor
          const beklenen = temiz.ozet.gecikmis - topla(bozulan.map((x) => x.kalan))
          expect(kaynakta.gecikmis).toBe(beklenen)
          expect(kaynakta.net).toBe(beklenen + topla(bozulan.map((x) => x.eksi)))
          expect(kaynakta.net).toBeLessThan(kaynakta.gecikmis)

          // döküm eksi satırları saymaz; takvimin özeti de aynı rakamı verir
          expect((await dokum(sor)).toplam).toBe(beklenen)
          // takvimdeki her gecikmiş rakamı (özet, firma satırı, önceki / sonraki aylar, ay içi, taraf kırılımları,
          // yaşlandırma) = döküm: iki taraf birlikte, taraflar tek tek ve her kategori süzgeciyle
          const t = await gecikmisEsitlikleri(sor, { taraf: null, kategoriler: null }, bas, son)
          expect(t.ozet.gecikmis).toBe(beklenen)
          for (const taraf of TARAFLAR) await gecikmisEsitlikleri(sor, { taraf, kategoriler: null }, bas, son)
          for (const k of t.kategoriler) {
            const s = await gecikmisEsitlikleri(sor, { taraf: null, kategoriler: [k.kod] }, bas, son)
            // eski "kategoriler" anahtarındaki gecikmiş de o kategorinin dökümüdür
            expect(k.gecikmis, k.kod).toBe(s.ozet.gecikmis)
          }
          // süzgeç düğmeleri (kategori × taraf)
          await dugmeEsitlikleri(sor, t)

          // kalem listesi: bozuk satır listede görünür (gizlenmez) ama gecikmiş toplamına girmez
          const firmalar = new Set(bozulan.map((x) => x.firm_id))
          for (const firma of firmalar) {
            const f = t.firmalar.find((x) => x.firm_id === firma)!
            expect(f, firma).toBeDefined()
            const hepsi = await kalemler(sor, firma, { sinir: 2000 })
            expect(hepsi.kesildi).toBe(false)
            const sayisal = (a: number, b: number) => a - b
            expect(hepsi.kalemler.filter((x) => x.kalan < 0).map((x) => x.kalan).sort(sayisal), f.kod).toEqual(
              bozulan.filter((x) => x.firm_id === firma).map((x) => x.eksi).sort(sayisal),
            )
            expect(kalemToplami(hepsi.kalemler, BUGUN), f.kod).toEqual(hepsi.toplam)
            expect(hepsi.toplam.gecikmis, f.kod).toBe(f.gecikmis)
            const gecikenler = await kalemler(sor, firma, { yalnizGecikmis: true, sinir: 2000 })
            expect(gecikenler.kalemler.every((x) => x.kalan > 0 && x.vade < BUGUN)).toBe(true)
            expect(topla(gecikenler.kalemler.map((x) => x.kalan)), f.kod).toBe(f.gecikmis)
            expect([gecikenler.toplam.kalan, gecikenler.toplam.gecikmis], f.kod).toEqual([f.gecikmis, f.gecikmis])
            expect((await dokum(sor, { firma })).toplam, f.kod).toBe(f.gecikmis)
          }
        },
      )
      expect(bozulan).toHaveLength(bozulacak.length)

      // işlem geri alındı: veri öteki testler için değişmedi
      expect(await takvim(KULLANICI.TAHSILAT, null, bas, son)).toEqual(temiz)
    })

    it('SINIR GÜNLERİ (elle yazılmış vadeler): bugün vadeli olan gecikmiş değildir; 7 gün = bugün … bugün + 6; dilimler ve ay uçları ne çakışır ne boşluk bırakır', async () => {
      // Üretilen veride sınır günlerine düşen taksit yoktur: "<" yerine "<=" yazılsa ya da bir pencere bir gün
      // kaysa rakamlar değişmez, öteki testler bunu görmezdi. Burada bütün kalanlar işlemin içinde sıfırlanır,
      // her tarafa sınır günlerinin her birinde birer taksit konur (bugüne uzaklık, gün). Kalanlar ikinin
      // kuvvetleridir: toplam, hangi günlerin sayıldığını tek başına söyler. Sonunda hepsi geri alınır.
      const UZAKLIK = [-91, -90, -61, -60, -31, -30, -15, -14, -1, 0, 6, 7, 15, 16] // −15 = 31 Mayıs, −14 = 1 Haziran, 15 = 30 Haziran
      const tutar = (taraf: Taraf, u: number) => 2 ** (UZAKLIK.indexOf(u) + (taraf === 'PESIN' ? UZAKLIK.length : 0))
      const say = (taraf: Taraf, uzakliklar: number[]) => topla(uzakliklar.map((u) => tutar(taraf, u)))
      const ikisi = (uzakliklar: number[]) => topla(TARAFLAR.map((t) => say(t, uzakliklar)))
      const GECIKMIS = [-91, -90, -61, -60, -31, -30, -15, -14, -1]
      const OZET = {
        gecikmis: GECIKMIS,
        yakin_7: [0, 6],
        yas_gelmemis: [0, 6, 7, 15, 16],
        yas_1_30: [-30, -15, -14, -1],
        yas_31_60: [-60, -31],
        yas_61_90: [-90, -61],
        yas_90p: [-91],
      }
      const AY_SINIRLARI = [
        { bas: '2026-06-01', son: '2026-06-30', kalan: [-14, -1, 0, 6, 7, 15], gecikmis: [-14, -1], once: [-91, -90, -61, -60, -31, -30, -15], sonra: [] },
        { bas: '2026-05-01', son: '2026-05-31', kalan: [-31, -30, -15], gecikmis: [-31, -30, -15], once: [-91, -90, -61, -60], sonra: [-14, -1] },
      ]
      const satirlar: Array<{ firm_id: string; taraf: Taraf; uzaklik: number }> = []

      await geciciVeriyle(
        pool,
        KULLANICI.TAHSILAT,
        async (yaz) => {
          await yaz(`update public.installments set remaining_eur_cents = 0 where remaining_eur_cents is not null`)
          for (const taraf of TARAFLAR) {
            const secilen = await yaz<{ id: string; firm_id: string }>(
              // firma başına en çok üç taksit: günler birkaç firmaya dağılsın
              `select x.id, x.firm_id
               from (select t.id, t.firm_id, f.code_norm, row_number() over (partition by t.firm_id order by i.fis_no, t.seq) as sira
                     from public.installments t
                     join public.firms f on f.id = t.firm_id
                     join public.invoices i on i.id = t.invoice_id
                     where t.remaining_eur_cents is not null and t.side = $1) x
               where x.sira <= 3
               order by x.code_norm, x.sira
               limit $2`,
              [taraf, UZAKLIK.length],
            )
            expect(secilen, taraf).toHaveLength(UZAKLIK.length)
            for (const [i, x] of secilen.entries()) {
              await yaz(`update public.installments set due_date = $2, amount_eur_cents = $3, remaining_eur_cents = $3 where id = $1`, [
                x.id,
                gunEkle(BUGUN, UZAKLIK[i]),
                tutar(taraf, UZAKLIK[i]),
              ])
              satirlar.push({ firm_id: x.firm_id, taraf, uzaklik: UZAKLIK[i] })
            }
          }
        },
        async (sor) => {
          const firmalar = Array.from(new Set(satirlar.map((x) => x.firm_id)))
          expect(firmalar.length).toBeGreaterThanOrEqual(5)
          /** firmanın o günlerdeki kalanı */
          const firmada = (firma: string, uzakliklar: number[], taraflar: Taraf[] = TARAFLAR) =>
            topla(satirlar.filter((x) => x.firm_id === firma && taraflar.includes(x.taraf) && uzakliklar.includes(x.uzaklik)).map((x) => tutar(x.taraf, x.uzaklik)))

          for (const ay of AY_SINIRLARI) {
            const t = await takvim(sor, null, ay.bas, ay.son)
            for (const [alan, gunler] of Object.entries(OZET) as Array<[keyof typeof OZET, number[]]>) {
              expect(t.ozet[alan], alan).toBe(ikisi(gunler))
              for (const taraf of TARAFLAR) expect(t.ozet.taraflar[taraf]![alan], `${taraf} ${alan}`).toBe(say(taraf, gunler))
            }
            expect(t.ozet.toplam_kalan).toBe(ikisi(UZAKLIK))
            // eski anahtar: vadesi gelmemiş + ilk 30 gün
            expect(t.ozet.yas_0_30).toBe(ikisi([...OZET.yas_gelmemis, ...OZET.yas_1_30]))
            // seçili ay ve taraf kırılımı: ayın ilk ve son günü içeridedir
            expect([t.ay_ozet.kalan, t.ay_ozet.gecikmis], ay.bas).toEqual([ikisi(ay.kalan), ikisi(ay.gecikmis)])
            for (const taraf of TARAFLAR) {
              const a = t.ay_taraflar[taraf]!
              expect([a.kalan, a.gecikmis], `${ay.bas} ${taraf}`).toEqual([say(taraf, ay.kalan), say(taraf, ay.gecikmis)])
              // tek taraflı çağrı aynı sınırlarla
              const tek = await takvim(sor, taraf, ay.bas, ay.son)
              expect([tek.ozet.gecikmis, tek.ozet.yakin_7, tek.ay_ozet.kalan, tek.ay_ozet.gecikmis], `${ay.bas} ${taraf}`).toEqual([
                say(taraf, GECIKMIS),
                say(taraf, OZET.yakin_7),
                say(taraf, ay.kalan),
                say(taraf, ay.gecikmis),
              ])
            }
            // süzgeç düğmeleri
            expect(topla(t.kategoriler.map((k) => k.gecikmis))).toBe(ikisi(GECIKMIS))
            for (const taraf of TARAFLAR) expect(topla(t.kategoriler_tum.filter((k) => k.taraf === taraf).map((k) => k.gecikmis)), taraf).toBe(say(taraf, GECIKMIS))
            // firma satırları: seçili aydan önceki ve sonraki gecikmiş uçları
            for (const id of firmalar) {
              const f = t.firmalar.find((x) => x.firm_id === id)!
              expect(
                [f.toplam_kalan, f.gecikmis, f.gecikmis_vadeli, f.gecikmis_pesin, f.once_gecikmis, f.sonra_gecikmis],
                `${ay.bas} ${f.kod}`,
              ).toEqual([
                firmada(id, UZAKLIK),
                firmada(id, GECIKMIS),
                firmada(id, GECIKMIS, ['VADELI']),
                firmada(id, GECIKMIS, ['PESIN']),
                firmada(id, ay.once),
                firmada(id, ay.sonra),
              ])
            }
          }

          // döküm: aynı günler; vade aralığının iki ucu da içeridedir
          const d = await dokum(sor)
          expect([d.toplam, d.adet]).toEqual([ikisi(GECIKMIS), 2 * GECIKMIS.length])
          expect((await dokum(sor, { bas: gunEkle(BUGUN, -30), son: gunEkle(BUGUN, -14) })).toplam).toBe(ikisi([-30, -15, -14]))
          expect((await dokum(sor, { bas: gunEkle(BUGUN, -1), son: gunEkle(BUGUN, 7) })).toplam).toBe(ikisi([-1]))
          for (const dilim of DILIMLER) {
            const a = yasAraligi(dilim, BUGUN)
            expect((await dokum(sor, { bas: a.bas, son: a.son })).toplam, dilim).toBe(ikisi(OZET[dilim]))
          }
          // kalemler: aynı günler; aralığın iki ucu içeride
          for (const firma of firmalar) {
            const hepsi = await kalemler(sor, firma)
            expect([hepsi.toplam.kalan, hepsi.toplam.gecikmis], firma).toEqual([firmada(firma, UZAKLIK), firmada(firma, GECIKMIS)])
            expect((await kalemler(sor, firma, { yalnizGecikmis: true })).toplam.kalan, firma).toBe(firmada(firma, GECIKMIS))
            const aralik = await kalemler(sor, firma, { bas: gunEkle(BUGUN, -1), son: gunEkle(BUGUN, 6) })
            expect(aralik.toplam.kalan, firma).toBe(firmada(firma, [-1, 0, 6]))
          }
        },
      )
      expect(satirlar).toHaveLength(2 * UZAKLIK.length)
    }, 60_000)

    it('fonksiyonlar v_installments_scope ile aynı satır kümesini okur', async () => {
      const r = await pool.query<{ adet: number; kalan: number; gecikmis: number; gecikmis_adet: number }>(
        `select count(*)::int as adet, sum(remaining_eur_cents)::bigint as kalan,
                coalesce(sum(remaining_eur_cents) filter (where due_date < $1 and remaining_eur_cents > 0), 0)::bigint as gecikmis,
                (count(*) filter (where due_date < $1 and remaining_eur_cents > 0))::int as gecikmis_adet
         from public.v_installments_scope`,
        [BUGUN],
      )
      const k = await kaynak()
      expect(k.length).toBe(r.rows[0].adet)
      const t = await takvim(KULLANICI.TAHSILAT, null, AYLAR[1][0], AYLAR[1][1])
      const d = await dokum(KULLANICI.TAHSILAT)
      expect(t.ozet.toplam_kalan).toBe(r.rows[0].kalan)
      expect(d.toplam).toBe(r.rows[0].gecikmis)
      expect(d.adet).toBe(r.rows[0].gecikmis_adet)
      // tek firma: görünümdeki satırlar = kalemler
      const f = t.firmalar[0]
      const g = await pool.query<{ invoice_id: string; seq: number; fis_no: string; due_date: string; kalan: number; kategori: string }>(
        `select invoice_id, seq, fis_no, due_date, remaining_eur_cents as kalan, kategori
         from public.v_installments_scope where firm_id = $1 order by due_date, fis_no, seq, invoice_id`,
        [f.firm_id],
      )
      const kal = await kalemler(KULLANICI.TAHSILAT, f.firm_id, { sinir: 2000 })
      expect(kal.kalemler.map((x) => [x.invoice_id, x.seq, x.fis_no, x.vade, x.kalan, x.kategori])).toEqual(
        g.rows.map((x) => [x.invoice_id, x.seq, x.fis_no, x.due_date, x.kalan, x.kategori]),
      )
    })

    it('RLS: pazarlamacı yeni okuma yollarında da yalnız kendi firmalarını görür', async () => {
      const kendi = PAZ_FIRMALARI
      const [bas, son] = AYLAR[1]

      // iki taraf birlikte takvim
      const p = await takvim(KULLANICI.PAZ, null, bas, son)
      const tum = await takvim(KULLANICI.TAHSILAT, null, bas, son)
      expect(p.firmalar.length).toBeGreaterThan(0)
      expect(p.firmalar.every((f) => kendi.has(f.firm_id))).toBe(true)
      expect(p.firmalar).toEqual(tum.firmalar.filter((f) => kendi.has(f.firm_id)))
      expect(p.ozet.toplam_kalan).toBe(topla(p.firmalar.map((f) => f.toplam_kalan)))
      expect(p.ozet.toplam_kalan).toBeLessThan(tum.ozet.toplam_kalan)
      // süzgeç düğmelerindeki toplamlar da yalnız kendi firmalarıdır
      expect(topla(p.kategoriler_tum.map((x) => x.kalan))).toBe(p.ozet.toplam_kalan)
      expect(Math.max(...p.kategoriler_tum.map((x) => x.firma))).toBeLessThanOrEqual(10)
      // seçili ayın taraf kırılımı (ay_taraflar) da yalnız kendi firmalarının o aydaki taksitleridir
      const ayda = (await kaynak()).filter((r) => kendi.has(r.firm_id) && aralikta(r, bas, son))
      for (const taraf of TARAFLAR) {
        const s = ayda.filter((r) => r.side === taraf)
        expect(s.length, taraf).toBeGreaterThan(0)
        expect(p.ay_taraflar[taraf], taraf).toEqual({
          borc: topla(s.map((r) => r.borc)),
          odeme: topla(s.map((r) => r.borc - r.kalan)),
          kalan: topla(s.map((r) => r.kalan)),
          gecikmis: topla(s.map(gecikmisi)),
        })
        expect(p.ay_taraflar[taraf]!.borc, taraf).toBeLessThan(tum.ay_taraflar[taraf]!.borc)
      }
      for (const alan of AY_ALANLARI) expect(topla(TARAFLAR.map((x) => p.ay_taraflar[x]?.[alan] ?? 0)), alan).toBe(p.ay_ozet[alan])

      // gecikme dökümü
      const d = await dokum(KULLANICI.PAZ)
      expect(d.firmalar.length).toBeGreaterThan(0)
      expect(d.firmalar.every((f) => kendi.has(f.id))).toBe(true)
      expect(d.toplam).toBe(p.ozet.gecikmis)
      expect(d.toplam).toBe(topla(tum.firmalar.filter((f) => kendi.has(f.firm_id)).map((f) => f.gecikmis)))
      // başkasının firmasını adıyla istemek de boş döner (hata değil; varlığı sızmaz)
      const yabanci = tum.firmalar.find((f) => !kendi.has(f.firm_id) && f.gecikmis > 0)!
      expect(yabanci).toBeDefined()
      const baskasi = yabanci.firm_id
      expect(await dokum(KULLANICI.PAZ, { firma: baskasi })).toMatchObject({ toplam: 0, adet: 0, firmalar: [], satirlar: [] })

      // kalemler
      const kendiFirma = p.firmalar[0]
      const k = await kalemler(KULLANICI.PAZ, kendiFirma.firm_id)
      expect(k.toplam.kalan).toBe(kendiFirma.toplam_kalan)
      expect(k.firma?.id).toBe(kendiFirma.firm_id)
      const kapali = await kalemler(KULLANICI.PAZ, baskasi)
      expect(kapali.firma).toBeNull()
      expect(kapali.kalemler).toEqual([])
      expect(kapali.toplam).toEqual({ adet: 0, borc: 0, odeme: 0, kalan: 0, gecikmis: 0 })
      expect(kapali.kesildi).toBe(false)
      // yönetici ve tahsilat yöneticisi aynı firmayı görür
      expect((await kalemler(KULLANICI.YONETICI, baskasi)).toplam.kalan).toBe(yabanci.toplam_kalan)

      // pasif hesap hiçbir şey görmez
      const pasif = await takvim(KULLANICI.PASIF, null, bas, son)
      expect(pasif.firmalar).toEqual([])
      expect(pasif.ay_taraflar).toEqual({})
      expect((await dokum(KULLANICI.PASIF)).toplam).toBe(0)
      expect((await kalemler(KULLANICI.PASIF, kendiFirma.firm_id)).firma).toBeNull()
    })

    it('anonim çağıramaz; geçersiz girdi reddedilir; fonksiyonlar çağıranın yetkisiyle çalışır', async () => {
      await expect(kullaniciOlarak(pool, null, `select public.rpc_takvim(null, '2026-06-01', '2026-06-30', '2026-06-15')`)).rejects.toThrow(/permission denied/)
      await expect(kullaniciOlarak(pool, null, `select public.rpc_gecikme_dokumu('2026-06-15')`)).rejects.toThrow(/permission denied/)
      await expect(kullaniciOlarak(pool, null, `select public.rpc_taksit_kalemleri('2026-06-15', $1)`, [firmUuid(1)])).rejects.toThrow(/permission denied/)

      await expect(dokum(KULLANICI.TAHSILAT, { taraf: 'SACMA' as Taraf })).rejects.toThrow(/geçersiz taraf/)
      await expect(kalemler(KULLANICI.TAHSILAT, firmUuid(1), { taraf: 'SACMA' as Taraf })).rejects.toThrow(/geçersiz taraf/)
      await expect(kullaniciOlarak(pool, KULLANICI.TAHSILAT, `select public.rpc_gecikme_dokumu(null)`)).rejects.toThrow(/bugün verilmedi/)
      await expect(kullaniciOlarak(pool, KULLANICI.TAHSILAT, `select public.rpc_taksit_kalemleri('2026-06-15', null)`)).rejects.toThrow(/zorunludur/)
      await expect(kullaniciOlarak(pool, KULLANICI.TAHSILAT, `select public.rpc_taksit_kalemleri(null, $1)`, [firmUuid(1)])).rejects.toThrow(/zorunludur/)

      // SECURITY INVOKER + sabit search_path; yalnız authenticated ve service_role çağırır
      const r = await pool.query<{ ad: string; definer: boolean; ayar: string[] | null; anon: boolean; oturumlu: boolean; servis: boolean }>(
        `select p.proname as ad, p.prosecdef as definer, p.proconfig as ayar,
                has_function_privilege('anon', p.oid, 'execute') as anon,
                has_function_privilege('authenticated', p.oid, 'execute') as oturumlu,
                has_function_privilege('service_role', p.oid, 'execute') as servis
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' and p.proname in ('rpc_takvim', 'rpc_gecikme_dokumu', 'rpc_taksit_kalemleri')
         order by p.proname`,
      )
      expect(r.rows.map((x) => x.ad)).toEqual(['rpc_gecikme_dokumu', 'rpc_taksit_kalemleri', 'rpc_takvim'])
      for (const x of r.rows) {
        expect([x.definer, x.anon, x.oturumlu, x.servis], x.ad).toEqual([false, false, true, true])
        expect(x.ayar, x.ad).toContain('search_path=public, pg_temp')
      }
    })

    it('boş aralık ve gecikmişi olmayan kapsam: sıfır ve boş liste', async () => {
      const bos = await dokum(KULLANICI.TAHSILAT, { bas: '2031-01-01', son: '2031-12-31' })
      expect(bos).toMatchObject({ toplam: 0, adet: 0, firmalar: [], satirlar: [] })
      // bugünden sonraki vadeler gecikmiş değildir (bugün vadeli olan da)
      expect((await dokum(KULLANICI.TAHSILAT, { bas: BUGUN })).toplam).toBe(0)
      const k = await kalemler(KULLANICI.TAHSILAT, firmUuid(1), { bas: '2031-01-01', son: '2031-12-31' })
      expect(k.kalemler).toEqual([])
      expect(k.firma?.id).toBe(firmUuid(1))
      // boş kategori dizisi = süzgeç yok
      expect((await dokum(KULLANICI.TAHSILAT, { kategoriler: [] })).toplam).toBe((await dokum(KULLANICI.TAHSILAT)).toplam)
    })
  })
})

// ---------------------------------------------------------------------------
// GERİ UYUM — önce göç, sonra uygulama sürümü: canlıdaki önceki sürüm 0012'den
// sonra da rpc_takvim'i taraf vererek çağırır ve AYNI yanıtı almalıdır.
// ---------------------------------------------------------------------------
describe.skipIf(!SOCKET)('0012 geri uyum: önceki uygulama sürümünün çağrıları', () => {
  let pool: Pool

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB_GERI, { gocler: gocler('0011_guvenlik.sql') })
    await pool.query(SENTETIK_VERI)
    await pool.query(IKI_TARAFLI_VERI)
    await runRecompute(createPgShim(pool), 'setup', 'test@t.local')
  }, 120_000)

  afterAll(async () => {
    await pool?.end()
  })

  it('taraf verilen her çağrı 0012 öncesiyle aynı anahtarları aynı değerlerle verir; yalnız yeni anahtarlar eklenir', async () => {
    const cagrilar: Array<[string, Taraf, string, string, string[] | null]> = []
    for (const uid of [KULLANICI.TAHSILAT, KULLANICI.PAZ, KULLANICI.PASIF]) {
      for (const taraf of TARAFLAR) {
        for (const [bas, son] of AYLAR) {
          cagrilar.push([uid, taraf, bas, son, null])
          cagrilar.push([uid, taraf, bas, son, [taraf === 'PESIN' ? 'PESIN' : 'KONSINYE_PESIN']])
        }
      }
    }
    interface Yanit {
      r: Record<string, unknown>
      /** yanıtın metni; göçten sonra: yeni anahtarlar çıkarılmış yanıtın metni */
      metin: string
    }
    const cagir = async ([uid, taraf, bas, son, kat]: (typeof cagrilar)[number], metinSql: string) =>
      (
        await kullaniciOlarak<Yanit>(pool, uid, `select x.r, (${metinSql})::text as metin from (select public.rpc_takvim($1, $2, $3, $4, $5) as r) x`, [
          taraf,
          bas,
          son,
          BUGUN,
          kat,
        ])
      )[0]

    // 0011 durumunda: taraf zorunlu, yeni fonksiyonlar yok. Sayfa bu reddi "göç eksik" diye tanır
    // (gocEksik.ts → eskiTakvimFonksiyonuMu): ileti eski fonksiyonun GERÇEK iletisiyle denenir
    const redIletisi = (taraf: string) =>
      kullaniciOlarak(pool, KULLANICI.TAHSILAT, `select public.rpc_takvim(${taraf}, '2026-06-01', '2026-06-30', '2026-06-15')`).then(
        () => null,
        (e: unknown) => e,
      )
    expect(eskiTakvimFonksiyonuMu(await redIletisi('null'))).toBe(true)
    expect(eskiTakvimFonksiyonuMu(await redIletisi(`'SACMA'`))).toBe(false)
    const once: Yanit[] = []
    for (const c of cagrilar) once.push(await cagir(c, 'r'))
    expect(Object.keys(once[0].r).sort()).toEqual(['ay_ozet', 'aylar', 'firmalar', 'kategori_meta', 'kategoriler', 'ozet', 'run_id'])
    expect((once[0].r.firmalar as unknown[]).length).toBeGreaterThan(0)
    // 0011 yanıtında yeni anahtar yoktur: çıkarma ifadesi onu olduğu gibi bırakır (ifadenin kendisi bir şey bozmuyor)
    expect((await cagir(cagrilar[0], ESKI_YANIT_SQL)).metin).toBe(once[0].metin)

    await pool.query(gocSql('0012_borclar.sql'))
    await pool.query(gocSql('0012_borclar.sql')) // idempotent
    // göçten sonra taraf verilmeyen çağrı yanıt verir; geçersiz tarafın reddi "göç eksik" sanılmaz
    expect(await redIletisi('null')).toBeNull()
    const gecersiz = await redIletisi(`'SACMA'`)
    expect(String(gecersiz)).toMatch(/rpc_takvim: geçersiz taraf SACMA/)
    expect(eskiTakvimFonksiyonuMu(gecersiz)).toBe(false)

    for (const [i, c] of cagrilar.entries()) {
      const yeni = await cagir(c, ESKI_YANIT_SQL)
      const sonra = yeni.r
      const ad = c.slice(0, 4).join(' ')
      // YALNIZ yeni anahtarlar çıkarılınca yanıtın METNİ 0012 öncesiyle harfi harfine aynıdır
      // (anahtarlar, değerler, sayı biçimi, firma sırası)
      expect(yeni.metin, ad).toBe(once[i].metin)
      // üst düzey: eski anahtarların hepsi yerinde; fazladan yalnız kategoriler_tum ve ay_taraflar
      expect(Object.keys(sonra).sort(), ad).toEqual(['ay_ozet', 'ay_taraflar', 'aylar', 'firmalar', 'kategori_meta', 'kategoriler', 'kategoriler_tum', 'ozet', 'run_id'])
      for (const anahtar of ['run_id', 'ay_ozet', 'aylar', 'kategoriler', 'kategori_meta']) expect(sonra[anahtar], `${ad} ${anahtar}`).toEqual(once[i].r[anahtar])
      // seçili ayın taraf kırılımı yalnız istenen taraftır
      expect(Object.keys(sonra.ay_taraflar as object).every((t) => t === c[1])).toBe(true)
      // özet: eski anahtarlar aynı; fazladan yalnız taraflar
      const { taraflar, ...eskiOzet } = sonra.ozet as Record<string, unknown>
      expect(eskiOzet, `${ad} ozet`).toEqual(once[i].r.ozet)
      expect(Object.keys(taraflar as object).every((t) => t === c[1])).toBe(true)
      // firma satırları: eski anahtarlar aynı sırada ve aynı değerlerle; fazladan yalnız altı yeni anahtar
      const eskiFirmalar = once[i].r.firmalar as Array<Record<string, unknown>>
      const yeniFirmalar = sonra.firmalar as Array<Record<string, unknown>>
      expect(yeniFirmalar.length, ad).toBe(eskiFirmalar.length)
      for (const [j, f] of yeniFirmalar.entries()) {
        const { once_gecikmis, sonra_gecikmis, kalan_vadeli, kalan_pesin, gecikmis_vadeli, gecikmis_pesin, ...eski } = f
        expect(eski, `${ad} firma ${j}`).toEqual(eskiFirmalar[j])
        for (const v of [once_gecikmis, sonra_gecikmis, kalan_vadeli, kalan_pesin, gecikmis_vadeli, gecikmis_pesin]) expect(typeof v).toBe('number')
      }
    }

    // göçten sonra taraf verilmeden de çağrılabilir
    const [tum] = await kullaniciOlarak<{ r: Takvim }>(pool, KULLANICI.TAHSILAT, `select public.rpc_takvim(null, '2026-06-01', '2026-06-30', $1) as r`, [BUGUN])
    expect(tum.r.firmalar.length).toBeGreaterThan(0)
  })
})
