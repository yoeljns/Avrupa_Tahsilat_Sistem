import type { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { GecikmeVerisi } from '@/lib/borclar/gecikmeDokumu'
import { createPgShim } from '@/lib/import/__tests__/pgShim'
import type { FirmaListeSatiri, PanoOzeti, PanoVadePenceresi, PanoVadeTum } from '@/lib/queries'
import { runRecompute } from '@/lib/recompute'
import { gunEkle } from '@/lib/takvim'
import { IKI_TARAFLI_VERI, KULLANICI, SENTETIK_VERI, SOCKET, firmUuid, geciciVeriyle, gocSql, gocler, kullaniciOlarak, testVeritabaniKur } from './testVeritabani'

// 0012_borclar.sql — "vadesi geçmiş" rakamlarında iki taraf birlikte: Pano (vade_tum) ve Firmalar
// listesi (gecikmis_tum, gecikmis_pesin, ilk_vade_tum). Yerel Postgres:
//   PG_TEST_SOCKET=/tmp/pgs npx vitest run src/lib/__tests__/vadeTum.int.test.ts
//
//  1) Pano gecikmişi (iki taraf) = Borçlar özeti (taraf verilmeden) = gecikme dökümünün toplamı:
//     kuruşu kuruşuna, birkaç "bugün" için; taraf taraf da.
//  2) vade_tum.taraflar.VADELI = eski "vade"; her rakam = VADELI + PESIN; kaynak taksitlerle tutar.
//  3) 7 / 30 gün pencereleri eski "vade" ile aynı sınırlardadır: bugün, T+6 ve T+29 girer; T+7 ve T+30
//     girmez; vadesi dün olan gecikmiştir, bugün olan değildir.
//  4) Firma listesi: gecikmis_tum = firmanın gecikme dökümü; gecikmis_tum − gecikmis_pesin = gecikmis;
//     ilk_vade_tum taraf ayırmaz (yalnız Peşin borcu olan firmada ilk_vade boş, ilk_vade_tum dolu).
//  5) RLS: pazarlamacı her yeni anahtarda yalnız kendi firmalarını görür; pasif hesap hiçbir şey görmez;
//     anonim çağıramaz.
//  6) Geri uyum: 0011 durumundaki yanıt metni = 0012'den sonra YALNIZ yeni anahtarlar çıkarılmış yanıt
//     metni (rpc_pano_ozeti, rpc_firma_listesi, rpc_rapor_verisi); fonksiyon nitelikleri ve hibeler aynı;
//     dosya başındaki GERİ ALMA adımları veritabanını 0012 öncesine döndürür.
//  7) Elle bozulmuş veri (eksi kalanlı gecikmiş taksit): Pano, Borçlar özeti, döküm ve Firmalar listesi
//     yine aynı gecikmiş rakamını verir.
//
// Borçlar sayfasının kendi rakamları (rpc_takvim, döküm, kalemler): takvim.int.test.ts

const DB = 'tahsilat_vadetum'
const DB_GERI = 'tahsilat_vadetum_geri'
const { YONETICI, TAHSILAT, PAZ, PASIF } = KULLANICI

type Taraf = 'VADELI' | 'PESIN'
const TARAFLAR: Taraf[] = ['VADELI', 'PESIN']
const PENCERELER = ['gecikmis', 'gun7', 'gun30'] as const
/** vadelerin başında, ortasında, sonlarında ve (elle yazılanlar dışında) hepsinden sonra */
const BUGUNLER = ['2026-03-01', '2026-06-15', '2026-11-11', '2027-06-01']
const BUGUN = BUGUNLER[1]

/** 0012 sonrası yanıtlar: yeni anahtarlar da dolu */
type Pano = PanoOzeti & { vade: PanoVadePenceresi; vade_tum: PanoVadeTum }
type FirmaSatiri = Required<FirmaListeSatiri>
interface BorclarOzeti {
  gecikmis: number
  yakin_7: number
  taraflar: Partial<Record<Taraf, { gecikmis: number; yakin_7: number }>>
}

/**
 * Elle yazılmış, uydurma veri — ödemeleri yoktur (kalan = tutar); öteki bütün vadelerden yıllar sonradır.
 * Sınır günleri için, başka hiçbir vadenin olmadığı bir günde (10.03.2031) üç taksit:
 *   61 — '34 T61', başkasının firması   : Konsinye 678,90 € + Peşin 123,45 €
 *   62 — '34 T62', pazarlamacının firması: yalnız Peşin 43,21 €
 * İlk vadesi Peşin tarafından gelen iki taraflı firma (motor önce peşinleri kapattığı için sentetik veride yoktur):
 *   63 — '34 T63', başkasının firması   : Peşin 25,00 € (vade 02.05.2029) + Konsinye 75,00 € (vade 10.06.2029)
 * SENTETIK_VERI'den SONRA, hesaptan (runRecompute) ÖNCE yüklenir.
 */
const SINIR_GUNU = '2031-03-10'
const SINIR = { F61_VADELI: 67_890, F61_PESIN: 12_345, F62_PESIN: 4_321 }
const F61 = firmUuid(61)
const F62 = firmUuid(62)
const F63 = firmUuid(63)
const F63_PESIN = { vade: '2029-05-02', tutar: 2_500 }
const F63_VADELI = { vade: '2029-06-10', tutar: 7_500 }
const ELLE_VERI = `
insert into public.firms (id, code_norm, code_raw, name, pazarlamaci_email) values
  ('${F61}', '34 T61', '34 T61', 'FİRMA 61', 'diger@t.local'),
  ('${F62}', '34 T62', '34 T62', 'FİRMA 62', 'paz@t.local'),
  ('${F63}', '34 T63', '34 T63', 'FİRMA 63', 'diger@t.local');

insert into public.invoices (fis_no, firm_id, invoice_date, turu_raw, belge_no_raw, odeme_plani_raw,
                             amount_eur_cents, sale_type_auto, plan_parse_status, is_31_12, cancelled_at) values
  ('AVI2031000000001', '${F61}', date '2031-01-15', '(08) Toptan Satış İrsaliyesi', '', '', ${SINIR.F61_VADELI}, 'KONSINYE', 'ok', false, null),
  ('AVI2031000000002', '${F61}', date '${SINIR_GUNU}', '(08) Toptan Satış İrsaliyesi', '', '', ${SINIR.F61_PESIN}, 'PESIN', 'ok', false, null),
  ('AVI2031000000003', '${F62}', date '${SINIR_GUNU}', '(08) Toptan Satış İrsaliyesi', '', '', ${SINIR.F62_PESIN}, 'PESIN', 'ok', false, null),
  ('AVI2029000000001', '${F63}', date '${F63_PESIN.vade}', '(08) Toptan Satış İrsaliyesi', '', '', ${F63_PESIN.tutar}, 'PESIN', 'ok', false, null),
  ('AVI2029000000002', '${F63}', date '2029-04-20', '(08) Toptan Satış İrsaliyesi', '', '', ${F63_VADELI.tutar}, 'KONSINYE', 'ok', false, null);

insert into public.installments (invoice_id, firm_id, side, seq, due_date, amount_eur_cents, source, no_date_flag)
select i.id, i.firm_id, case when i.sale_type_auto = 'PESIN' then 'PESIN' else 'VADELI' end, 1,
       v.vade, i.amount_eur_cents, 'auto_plan', false
from (values ('AVI2031000000001', date '${SINIR_GUNU}'),
             ('AVI2031000000002', date '${SINIR_GUNU}'),
             ('AVI2031000000003', date '${SINIR_GUNU}'),
             ('AVI2029000000001', date '${F63_PESIN.vade}'),
             ('AVI2029000000002', date '${F63_VADELI.vade}')) as v(fis_no, vade)
join public.invoices i on i.fis_no = v.fis_no;
`

/** SENTETIK_VERI: 1-10 numaralı firmalar pazarlamacınındır (paz@t.local); ELLE_VERI 62'yi de ekler */
const PAZ_FIRMALARI = new Set([...Array.from({ length: 10 }, (_, i) => firmUuid(i + 1)), F62])

const topla = (liste: number[]) => liste.reduce((s, x) => s + x, 0)
const SIFIR: PanoVadePenceresi = { gecikmis: 0, gun7: 0, gun30: 0 }

async function veriYukle(pool: Pool): Promise<void> {
  await pool.query(SENTETIK_VERI)
  await pool.query(IKI_TARAFLI_VERI)
  await pool.query(ELLE_VERI)
  await runRecompute(createPgShim(pool), 'setup', 'test@t.local')
}

describe.skipIf(!SOCKET)('0012: vadesi geçmiş rakamlarında iki taraf birlikte (Pano ve Firmalar listesi)', () => {
  let pool: Pool

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB)
    await veriYukle(pool)
  }, 120_000)

  afterAll(async () => {
    await pool?.end()
  })

  const pano = async (uid: string, bugun: string) => (await kullaniciOlarak<{ r: Pano }>(pool, uid, `select public.rpc_pano_ozeti($1) as r`, [bugun]))[0].r
  const liste = async (uid: string, bugun: string) => (await kullaniciOlarak<{ r: FirmaSatiri[] }>(pool, uid, `select public.rpc_firma_listesi($1) as r`, [bugun]))[0].r
  /** Borçlar sayfasının özet şeridi (seçili ay özeti etkilemez) */
  const borclarOzeti = async (uid: string, taraf: Taraf | null, bugun: string) =>
    (await kullaniciOlarak<{ r: BorclarOzeti }>(pool, uid, `select public.rpc_takvim($1, '2026-06-01', '2026-06-30', $2) -> 'ozet' as r`, [taraf, bugun]))[0].r
  /** Gecikmiş rakamına tıklanınca açılan döküm */
  const dokum = async (uid: string, bugun: string, k: { taraf?: Taraf; firma?: string } = {}) =>
    (await kullaniciOlarak<{ r: GecikmeVerisi }>(pool, uid, `select public.rpc_gecikme_dokumu($1, $2, null, $3) as r`, [bugun, k.taraf ?? null, k.firma ?? null]))[0].r

  interface Kaynak {
    firm_id: string
    side: Taraf
    due_date: string
    kalan: number
  }
  let onbellek: Kaynak[] | null = null
  /** Kalanı olan bütün taksitler: yeni anahtarların okuduğu taban (veritabanı sahibi olarak, RLS'siz) */
  async function kaynak(): Promise<Kaynak[]> {
    if (!onbellek) {
      const r = await pool.query<Kaynak>(
        `select firm_id, side, due_date, remaining_eur_cents as kalan from public.installments where remaining_eur_cents > 0`,
      )
      onbellek = r.rows
    }
    return onbellek
  }
  /** Bir taksit kümesinin vade pencereleri: gecikmiş = vade < bugün; 7 / 30 gün bugün dahil */
  const pencere = (s: Kaynak[], bugun: string): PanoVadePenceresi => ({
    gecikmis: topla(s.filter((r) => r.due_date < bugun).map((r) => r.kalan)),
    gun7: topla(s.filter((r) => r.due_date >= bugun && r.due_date <= gunEkle(bugun, 6)).map((r) => r.kalan)),
    gun30: topla(s.filter((r) => r.due_date >= bugun && r.due_date <= gunEkle(bugun, 29)).map((r) => r.kalan)),
  })
  const ilkVade = (s: Kaynak[]) => (s.length ? s.map((r) => r.due_date).sort()[0] : null)

  it('göç ikinci kez uygulanabilir; eski bir göçü tek başına yeniden çalıştırmak yeni anahtarları siler, sıradaki göçler geri getirir', async () => {
    await pool.query(gocSql('0012_borclar.sql'))
    const say = await pool.query<{ ad: string; n: number }>(
      `select p.proname as ad, count(*)::int as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
       where s.nspname = 'public' and p.proname in ('rpc_pano_ozeti', 'rpc_firma_listesi') group by 1 order by 1`,
    )
    expect(say.rows).toEqual([
      { ad: 'rpc_firma_listesi', n: 1 },
      { ad: 'rpc_pano_ozeti', n: 1 },
    ])
    expect((await pano(TAHSILAT, BUGUN)).vade_tum).toBeDefined()

    // Dosya başındaki UYARI: "create or replace" gövdeyi o dosyadaki haliyle yeniden yazar. 0008 tek başına
    // çalışırsa Pano özeti eski gövdesine döner (vade_tum yok); göçler SON dosyaya kadar çalışınca geri gelir.
    try {
      await pool.query(gocSql('0008_duzeltmeler.sql'))
      const eski = await pano(TAHSILAT, BUGUN)
      expect(eski.vade_tum).toBeUndefined()
      expect(eski.vade.gecikmis).toBeGreaterThan(0)
    } finally {
      for (const f of gocler().filter((g) => g > '0008_duzeltmeler.sql')) await pool.query(gocSql(f))
    }
    const yeni = await pano(TAHSILAT, BUGUN)
    expect(yeni.vade_tum.taraflar.VADELI).toEqual(yeni.vade)
    expect(Object.keys((await liste(TAHSILAT, BUGUN))[0]).sort()).toEqual(
      ['ad', 'alacak', 'gecikmis', 'gecikmis_pesin', 'gecikmis_tum', 'id', 'ilk_vade', 'ilk_vade_tum', 'kod', 'oto', 'pesin', 'sehir', 'sorumlu', 'vadeli'],
    )
  }, 60_000)

  it('test verisi senaryoları taşır: iki tarafta da gecikmiş ve 30 gün içinde vadeli borç, elle yazılmış sınır taksitleri (testler boşa dönmesin)', async () => {
    const k = await kaynak()
    for (const taraf of TARAFLAR) {
      const s = k.filter((r) => r.side === taraf)
      expect(pencere(s, BUGUN).gecikmis, taraf).toBeGreaterThan(0)
      expect(pencere(s, BUGUN).gun30, taraf).toBeGreaterThan(0)
    }
    // sınır günündeki üç taksit: kalan = tutar; öteki bütün vadeler sınır gününden en az 60 gün öncedir
    const elle = k.filter((r) => r.due_date === SINIR_GUNU).map((r) => [r.firm_id, r.side, r.kalan])
    expect(elle.sort()).toEqual(
      [
        [F61, 'PESIN', SINIR.F61_PESIN],
        [F61, 'VADELI', SINIR.F61_VADELI],
        [F62, 'PESIN', SINIR.F62_PESIN],
      ].sort(),
    )
    expect(k.filter((r) => r.due_date !== SINIR_GUNU).every((r) => r.due_date < gunEkle(SINIR_GUNU, -60))).toBe(true)
    // her açık taksitin firması Firmalar listesindedir (liste toplamı = Pano karşılaştırması boşa dönmesin)
    const listede = new Set((await liste(TAHSILAT, BUGUN)).map((f) => f.id))
    expect(k.every((r) => listede.has(r.firm_id))).toBe(true)
    expect(listede.has(firmUuid(60))).toBe(false) // takip dışı firma listede yoktur
  })

  it('Pano gecikmişi (iki taraf) = Borçlar özeti (taraf verilmeden) = gecikme dökümünün toplamı; taraf taraf da — her "bugün" için', async () => {
    const gecikmisler: number[] = []
    for (const bugun of [...BUGUNLER, gunEkle(SINIR_GUNU, 1)]) {
      const p = await pano(TAHSILAT, bugun)
      const ozet = await borclarOzeti(TAHSILAT, null, bugun)
      const d = await dokum(TAHSILAT, bugun)
      expect(p.vade_tum.gecikmis, bugun).toBe(ozet.gecikmis)
      expect(p.vade_tum.gecikmis, bugun).toBe(d.toplam)
      // "7 gün içinde" de Borçlar özetiyle aynı penceredir (bugün dahil 7 gün)
      expect(p.vade_tum.gun7, bugun).toBe(ozet.yakin_7)
      for (const taraf of TARAFLAR) {
        const g = p.vade_tum.taraflar[taraf].gecikmis
        expect(g, `${bugun} ${taraf}`).toBe(ozet.taraflar[taraf]?.gecikmis ?? 0)
        expect(g, `${bugun} ${taraf}`).toBe((await borclarOzeti(TAHSILAT, taraf, bugun)).gecikmis)
        expect(g, `${bugun} ${taraf}`).toBe((await dokum(TAHSILAT, bugun, { taraf })).toplam)
        expect(g, `${bugun} ${taraf}`).toBe(topla(d.satirlar.filter((s) => s[2] === taraf).map((s) => s[3])))
        expect(p.vade_tum.taraflar[taraf].gun7, `${bugun} ${taraf}`).toBe(ozet.taraflar[taraf]?.yakin_7 ?? 0)
      }
      gecikmisler.push(p.vade_tum.gecikmis)
    }
    // günler gerçekten farklı durumları sınıyor: gecikmiş, bugün ilerledikçe büyür
    expect(gecikmisler[0]).toBeGreaterThan(0)
    expect(gecikmisler).toEqual([...gecikmisler].sort((a, b) => a - b))
    expect(new Set(gecikmisler).size).toBe(gecikmisler.length)
  })

  it('vade_tum.taraflar.VADELI = eski "vade"; her rakam = VADELI + PESIN; kaynak taksitlerle ve rapordaki Pano ile tutar', async () => {
    const k = await kaynak()
    for (const bugun of [...BUGUNLER, gunEkle(SINIR_GUNU, -3)]) {
      const p = await pano(TAHSILAT, bugun)
      expect(Object.keys(p.vade_tum).sort(), bugun).toEqual(['gecikmis', 'gun30', 'gun7', 'taraflar'])
      expect(Object.keys(p.vade_tum.taraflar).sort(), bugun).toEqual(['PESIN', 'VADELI'])
      // eski anahtar yerinde ve yeni anahtarın Konsinye tarafıyla aynı
      expect(p.vade_tum.taraflar.VADELI, bugun).toEqual(p.vade)
      for (const x of PENCERELER) expect(p.vade_tum[x], `${bugun} ${x}`).toBe(p.vade_tum.taraflar.VADELI[x] + p.vade_tum.taraflar.PESIN[x])
      // kaynak: aynı pencereler, taraf taraf ve birlikte
      for (const taraf of TARAFLAR) {
        const tarafin = k.filter((r) => r.side === taraf)
        expect(p.vade_tum.taraflar[taraf], `${bugun} ${taraf}`).toEqual(pencere(tarafin, bugun))
      }
      expect({ gecikmis: p.vade_tum.gecikmis, gun7: p.vade_tum.gun7, gun30: p.vade_tum.gun30 }, bugun).toEqual(pencere(k, bugun))
      // öteki anahtarlar yerinde (acil ve sorumlusuz: 0013, bkz. panoAcil.int.test.ts)
      expect(Object.keys(p).sort()).toEqual(['acil', 'bakiye', 'inceleme', 'kategoriler', 'kosu', 'run_id', 'sorumlusuz', 'vade', 'vade_tum'])
      // Tahsilat Durum Raporu Pano özetini içine alır: yeni anahtar orada da aynıdır
      const [rapor] = await kullaniciOlarak<{ r: Pano }>(pool, TAHSILAT, `select public.rpc_rapor_verisi($1::date) -> 'pano' as r`, [bugun])
      expect(rapor.r, bugun).toEqual(p)
    }
    // iki taraf da HER ZAMAN yer alır: hiçbir vadenin pencerelere girmediği günde de (sıfırlarla)
    const erken = await pano(TAHSILAT, '2025-01-01')
    expect(erken.vade_tum).toEqual({ ...SIFIR, taraflar: { VADELI: SIFIR, PESIN: SIFIR } })
    expect(erken.vade).toEqual(SIFIR)
  }, 30_000)

  it('7 / 30 gün pencereleri eski "vade" ile aynı sınırlarda: bugün, T+6 ve T+29 girer; T+7 ve T+30 girmez; dünkü vade gecikmiştir', async () => {
    const tutar: Record<Taraf, number> = { VADELI: SINIR.F61_VADELI, PESIN: SINIR.F61_PESIN + SINIR.F62_PESIN }
    const durumlar: Array<{ ad: string; bugun: string; gun7: boolean; gun30: boolean; gecikmis: boolean }> = [
      { ad: 'vade bugün', bugun: SINIR_GUNU, gun7: true, gun30: true, gecikmis: false },
      { ad: 'vade T+6', bugun: gunEkle(SINIR_GUNU, -6), gun7: true, gun30: true, gecikmis: false },
      { ad: 'vade T+7', bugun: gunEkle(SINIR_GUNU, -7), gun7: false, gun30: true, gecikmis: false },
      { ad: 'vade T+29', bugun: gunEkle(SINIR_GUNU, -29), gun7: false, gun30: true, gecikmis: false },
      { ad: 'vade T+30', bugun: gunEkle(SINIR_GUNU, -30), gun7: false, gun30: false, gecikmis: false },
      { ad: 'vade dün', bugun: gunEkle(SINIR_GUNU, 1), gun7: false, gun30: false, gecikmis: true },
    ]
    // öteki bütün vadeler yıllar öncedir: bu günlerin hepsinde gecikmiştir (taban); pencerelere yalnız elle
    // yazılmış üç taksit girer
    const taban = (await pano(TAHSILAT, SINIR_GUNU)).vade_tum.taraflar
    for (const taraf of TARAFLAR) expect(taban[taraf].gecikmis, taraf).toBeGreaterThan(0)
    for (const d of durumlar) {
      const p = await pano(TAHSILAT, d.bugun)
      for (const taraf of TARAFLAR) {
        expect(p.vade_tum.taraflar[taraf], `${d.ad} ${taraf}`).toEqual({
          gecikmis: taban[taraf].gecikmis + (d.gecikmis ? tutar[taraf] : 0),
          gun7: d.gun7 ? tutar[taraf] : 0,
          gun30: d.gun30 ? tutar[taraf] : 0,
        })
      }
      // eski anahtar aynı sınırlarda aynı rakamı verir; toplam iki tarafın toplamıdır
      expect(p.vade, d.ad).toEqual(p.vade_tum.taraflar.VADELI)
      for (const x of PENCERELER) expect(p.vade_tum[x], `${d.ad} ${x}`).toBe(p.vade_tum.taraflar.VADELI[x] + p.vade_tum.taraflar.PESIN[x])
    }
  })

  it('firma listesi: gecikmis_tum = firmanın gecikme dökümü; gecikmis_tum − gecikmis_pesin = gecikmis; ilk_vade_tum taraf ayırmaz', async () => {
    const k = await kaynak()
    for (const bugun of [...BUGUNLER, gunEkle(SINIR_GUNU, 1)]) {
      const l = await liste(TAHSILAT, bugun)
      const d = await dokum(TAHSILAT, bugun)
      /** dökümün firma başına toplamı (satırlar: [firma sırası, ay, taraf, tutar, adet, en eski]) */
      const dokumde = new Map<string, Record<Taraf, number>>()
      for (const [sira, , taraf, tutar] of d.satirlar) {
        const x = dokumde.get(d.firmalar[sira].id) ?? { VADELI: 0, PESIN: 0 }
        x[taraf] += tutar
        dokumde.set(d.firmalar[sira].id, x)
      }
      for (const f of l) {
        const ad = `${bugun} ${f.kod}`
        const s = k.filter((r) => r.firm_id === f.id)
        const dk = dokumde.get(f.id) ?? { VADELI: 0, PESIN: 0 }
        // tıklanınca açılacak dökümle kuruşu kuruşuna aynı: iki taraf, Peşin kısmı ve (eski anahtar) Konsinye kısmı
        expect(f.gecikmis_tum, ad).toBe(dk.VADELI + dk.PESIN)
        expect(f.gecikmis_pesin, ad).toBe(dk.PESIN)
        expect(f.gecikmis, ad).toBe(dk.VADELI)
        expect(f.gecikmis_tum - f.gecikmis_pesin, ad).toBe(f.gecikmis)
        // kaynak
        expect(f.gecikmis_tum, ad).toBe(pencere(s, bugun).gecikmis)
        expect(f.ilk_vade_tum, ad).toBe(ilkVade(s))
        expect(f.ilk_vade, ad).toBe(ilkVade(s.filter((r) => r.side === 'VADELI')))
        if (f.ilk_vade !== null) expect(f.ilk_vade_tum! <= f.ilk_vade, ad).toBe(true)
      }
      // dökümdeki her firma listededir; liste toplamları Pano'nun rakamlarıdır
      expect(new Set(dokumde.keys()), bugun).toEqual(new Set(l.filter((f) => f.gecikmis_tum > 0).map((f) => f.id)))
      const p = await pano(TAHSILAT, bugun)
      expect(topla(l.map((f) => f.gecikmis_tum)), bugun).toBe(p.vade_tum.gecikmis)
      expect(topla(l.map((f) => f.gecikmis_pesin)), bugun).toBe(p.vade_tum.taraflar.PESIN.gecikmis)
      expect(topla(l.map((f) => f.gecikmis)), bugun).toBe(p.vade.gecikmis)
    }

    // tek firma dökümü (sunucu süzgeci): listedeki HER firma için
    const l = await liste(TAHSILAT, BUGUN)
    expect(l.length).toBeGreaterThan(50)
    for (const f of l) {
      expect((await dokum(TAHSILAT, BUGUN, { firma: f.id })).toplam, f.kod).toBe(f.gecikmis_tum)
      expect((await dokum(TAHSILAT, BUGUN, { firma: f.id, taraf: 'PESIN' })).toplam, f.kod).toBe(f.gecikmis_pesin)
    }
    // senaryolar: yalnız Peşin borcu olan firmada eski anahtarlar boş, yenileri dolu
    const yalnizPesin = l.filter((f) => f.ilk_vade === null && f.ilk_vade_tum !== null)
    expect(yalnizPesin.length).toBeGreaterThanOrEqual(3)
    expect(yalnizPesin.every((f) => f.gecikmis === 0 && f.vadeli === 0 && f.pesin > 0)).toBe(true)
    expect(yalnizPesin.some((f) => f.gecikmis_tum > 0 && f.gecikmis_tum === f.gecikmis_pesin)).toBe(true)
    // iki tarafta da gecikmişi olan firma
    expect(l.filter((f) => f.gecikmis > 0 && f.gecikmis_pesin > 0).length).toBeGreaterThanOrEqual(5)
    // açık taksiti olmayan firma: sıfır ve boş
    const borcsuz = l.filter((f) => f.ilk_vade_tum === null)
    expect(borcsuz.length).toBeGreaterThan(0)
    expect(borcsuz.every((f) => f.gecikmis_tum === 0 && f.gecikmis_pesin === 0 && f.ilk_vade === null)).toBe(true)

    // elle yazılmış firmalar, sınır gününde ve ertesi gün
    const bul = (satirlar: FirmaSatiri[], id: string) => {
      const f = satirlar.find((x) => x.id === id)!
      return [f.gecikmis, f.gecikmis_pesin, f.gecikmis_tum, f.ilk_vade, f.ilk_vade_tum]
    }
    const gununde = await liste(TAHSILAT, SINIR_GUNU)
    expect(bul(gununde, F61)).toEqual([0, 0, 0, SINIR_GUNU, SINIR_GUNU]) // bugün vadeli olan gecikmiş değildir
    expect(bul(gununde, F62)).toEqual([0, 0, 0, null, SINIR_GUNU])
    const ertesi = await liste(TAHSILAT, gunEkle(SINIR_GUNU, 1))
    expect(bul(ertesi, F61)).toEqual([SINIR.F61_VADELI, SINIR.F61_PESIN, SINIR.F61_VADELI + SINIR.F61_PESIN, SINIR_GUNU, SINIR_GUNU])
    expect(bul(ertesi, F62)).toEqual([0, SINIR.F62_PESIN, SINIR.F62_PESIN, null, SINIR_GUNU])
    // iki tarafı da açık firmada ilk vade Peşin tarafından gelebilir: eski anahtar Konsinye vadesini, yenisi
    // Peşin vadesini verir; iki vadenin arasındaki günde yalnız Peşin kısmı gecikmiştir
    expect(bul(l, F63)).toEqual([0, 0, 0, F63_VADELI.vade, F63_PESIN.vade])
    const arada = await liste(TAHSILAT, gunEkle(F63_VADELI.vade, -1))
    expect(bul(arada, F63)).toEqual([0, F63_PESIN.tutar, F63_PESIN.tutar, F63_VADELI.vade, F63_PESIN.vade])
    expect(bul(ertesi, F63)).toEqual([F63_VADELI.tutar, F63_PESIN.tutar, F63_VADELI.tutar + F63_PESIN.tutar, F63_VADELI.vade, F63_PESIN.vade])
  }, 60_000)

  it('EKSİ kalanlı gecikmiş taksit (elle bozulmuş veri): Pano = Borçlar özeti = döküm = Firmalar listesi eşitliği bozulmaz', async () => {
    // Motor eksi kalan üretmez; veritabanında bunu zorlayan kısıt yoktur. Gecikmiş koşulu (vade < bugün VE kalan > 0)
    // her fonksiyonda aynı olduğu için böyle bir satır dört ekranın rakamını birbirinden ayırmaz (bkz. takvim.int.test.ts).
    const temiz = await pano(TAHSILAT, BUGUN)
    const bozulan: Array<{ firm_id: string; taraf: Taraf; kalan: number; eksi: number }> = []
    let net = 0

    await geciciVeriyle(
      pool,
      TAHSILAT,
      async (yaz) => {
        for (const [taraf, eksi] of [
          ['VADELI', -1_234],
          ['PESIN', -4_321],
        ] as const) {
          const [satir] = await yaz<{ id: string; firm_id: string; kalan: number }>(
            `select t.id, t.firm_id, t.remaining_eur_cents as kalan
             from public.installments t
             join public.firms f on f.id = t.firm_id
             join public.invoices i on i.id = t.invoice_id
             where t.remaining_eur_cents > 0 and t.side = $1 and t.due_date < $2
             order by f.code_norm, i.fis_no, t.seq
             limit 1`,
            [taraf, BUGUN],
          )
          expect(satir, taraf).toBeDefined()
          await yaz(`update public.installments set remaining_eur_cents = $2 where id = $1`, [satir.id, eksi])
          bozulan.push({ firm_id: satir.firm_id, taraf, kalan: satir.kalan, eksi })
        }
        const toplamlar = await yaz<{ net: number }>(
          `select coalesce(sum(remaining_eur_cents), 0)::bigint as net from public.installments where due_date < $1 and remaining_eur_cents is not null`,
          [BUGUN],
        )
        net = toplamlar[0].net
      },
      async (sor) => {
        const [y] = await sor<{ p: Pano; o: BorclarOzeti; d: GecikmeVerisi; l: FirmaSatiri[] }>(
          `select public.rpc_pano_ozeti($1) as p,
                  public.rpc_takvim(null, '2026-06-01', '2026-06-30', $1) -> 'ozet' as o,
                  public.rpc_gecikme_dokumu($1) as d,
                  public.rpc_firma_listesi($1) as l`,
          [BUGUN],
        )
        // denetim: bozulma gerçekleşti — "kalan > 0" koşulu olmayan toplam gecikmişten ayrışıyor
        const beklenen = temiz.vade_tum.gecikmis - topla(bozulan.map((x) => x.kalan))
        expect(net).toBe(beklenen + topla(bozulan.map((x) => x.eksi)))
        expect(net).toBeLessThan(beklenen)

        // dört ekran aynı rakamı verir: Pano, Borçlar özeti, gecikme dökümü, Firmalar listesi
        expect(y.p.vade_tum.gecikmis).toBe(beklenen)
        expect(y.o.gecikmis).toBe(beklenen)
        expect(y.d.toplam).toBe(beklenen)
        expect(topla(y.l.map((f) => f.gecikmis_tum))).toBe(beklenen)
        // taraf taraf da
        for (const taraf of TARAFLAR) {
          const g = temiz.vade_tum.taraflar[taraf].gecikmis - topla(bozulan.filter((x) => x.taraf === taraf).map((x) => x.kalan))
          expect(y.p.vade_tum.taraflar[taraf].gecikmis, taraf).toBe(g)
          expect(y.o.taraflar[taraf]?.gecikmis, taraf).toBe(g)
          expect(topla(y.d.satirlar.filter((s) => s[2] === taraf).map((s) => s[3])), taraf).toBe(g)
        }
        expect(y.p.vade_tum.taraflar.VADELI).toEqual(y.p.vade)
        expect(topla(y.l.map((f) => f.gecikmis_pesin))).toBe(y.p.vade_tum.taraflar.PESIN.gecikmis)
        // bozulan taksitlerin firmaları: liste satırı = o firmanın dökümü
        for (const firma of new Set(bozulan.map((x) => x.firm_id))) {
          const f = y.l.find((x) => x.id === firma)!
          const [tek] = await sor<{ d: GecikmeVerisi }>(`select public.rpc_gecikme_dokumu($1, null, null, $2) as d`, [BUGUN, firma])
          expect(f.gecikmis_tum, f.kod).toBe(tek.d.toplam)
          expect(f.gecikmis_tum - f.gecikmis_pesin, f.kod).toBe(f.gecikmis)
        }
      },
    )
    expect(bozulan).toHaveLength(2)

    // işlem geri alındı: veri öteki testler için değişmedi
    expect(await pano(TAHSILAT, BUGUN)).toEqual(temiz)
  })

  it('RLS: pazarlamacı her yeni anahtarda yalnız kendi firmalarını görür; pasif hesap hiçbir şey görmez; anonim çağıramaz', async () => {
    const kendi = (await kaynak()).filter((r) => PAZ_FIRMALARI.has(r.firm_id))
    for (const bugun of [BUGUN, '2026-11-11', gunEkle(SINIR_GUNU, 1)]) {
      const p = await pano(PAZ, bugun)
      const tum = await pano(TAHSILAT, bugun)
      // Pano: yalnız kendi firmalarının taksitleri, taraf taraf
      for (const taraf of TARAFLAR) {
        const tarafin = kendi.filter((r) => r.side === taraf)
        expect(p.vade_tum.taraflar[taraf], `${bugun} ${taraf}`).toEqual(pencere(tarafin, bugun))
        expect(p.vade_tum.taraflar[taraf].gecikmis, `${bugun} ${taraf}`).toBeGreaterThan(0)
        expect(p.vade_tum.taraflar[taraf].gecikmis, `${bugun} ${taraf}`).toBeLessThan(tum.vade_tum.taraflar[taraf].gecikmis)
      }
      expect(p.vade_tum.taraflar.VADELI, bugun).toEqual(p.vade)
      for (const x of PENCERELER) expect(p.vade_tum[x], `${bugun} ${x}`).toBe(p.vade_tum.taraflar.VADELI[x] + p.vade_tum.taraflar.PESIN[x])
      // aynı zincir pazarlamacı için de geçerli: Pano = Borçlar özeti = döküm
      expect(p.vade_tum.gecikmis, bugun).toBe((await borclarOzeti(PAZ, null, bugun)).gecikmis)
      const d = await dokum(PAZ, bugun)
      expect(p.vade_tum.gecikmis, bugun).toBe(d.toplam)
      expect(d.firmalar.every((f) => PAZ_FIRMALARI.has(f.id))).toBe(true)

      // Firmalar listesi: yalnız kendi firmaları; satırlar yönetimin gördüğüyle aynı
      const l = await liste(PAZ, bugun)
      expect(new Set(l.map((f) => f.id)), bugun).toEqual(PAZ_FIRMALARI)
      expect(l, bugun).toEqual((await liste(TAHSILAT, bugun)).filter((f) => PAZ_FIRMALARI.has(f.id)))
      expect(topla(l.map((f) => f.gecikmis_tum)), bugun).toBe(p.vade_tum.gecikmis)
      expect(topla(l.map((f) => f.gecikmis_pesin)), bugun).toBe(p.vade_tum.taraflar.PESIN.gecikmis)

      // rapordaki Pano da aynı kısıtla gelir
      const [rapor] = await kullaniciOlarak<{ r: Pano }>(pool, PAZ, `select public.rpc_rapor_verisi($1::date) -> 'pano' as r`, [bugun])
      expect(rapor.r.vade_tum, bugun).toEqual(p.vade_tum)
    }

    // sınır gününde: başkasının firmasının (61) Konsinye ve Peşin taksitleri pazarlamacının pencerelerine girmez
    const gununde = await pano(PAZ, SINIR_GUNU)
    expect([gununde.vade_tum.taraflar.VADELI.gun7, gununde.vade_tum.taraflar.PESIN.gun7, gununde.vade_tum.gun7]).toEqual([0, SINIR.F62_PESIN, SINIR.F62_PESIN])
    expect([gununde.vade_tum.taraflar.VADELI.gun30, gununde.vade_tum.taraflar.PESIN.gun30, gununde.vade_tum.gun30]).toEqual([0, SINIR.F62_PESIN, SINIR.F62_PESIN])
    const yonetim = await pano(YONETICI, SINIR_GUNU)
    expect([yonetim.vade_tum.taraflar.VADELI.gun7, yonetim.vade_tum.taraflar.PESIN.gun7]).toEqual([SINIR.F61_VADELI, SINIR.F61_PESIN + SINIR.F62_PESIN])
    // yönetici ile tahsilat yöneticisi aynı rakamları görür
    expect(yonetim).toEqual(await pano(TAHSILAT, SINIR_GUNU))

    // pasif hesap: sıfırlar ve boş liste (hata değil)
    const pasif = await pano(PASIF, BUGUN)
    expect(pasif.vade_tum).toEqual({ ...SIFIR, taraflar: { VADELI: SIFIR, PESIN: SIFIR } })
    expect(pasif.vade).toEqual(SIFIR)
    expect(await liste(PASIF, BUGUN)).toEqual([])

    // anonim çağıramaz
    await expect(kullaniciOlarak(pool, null, `select public.rpc_pano_ozeti('2026-06-15')`)).rejects.toThrow(/permission denied/)
    await expect(kullaniciOlarak(pool, null, `select public.rpc_firma_listesi('2026-06-15')`)).rejects.toThrow(/permission denied/)
  }, 30_000)
})

// ---------------------------------------------------------------------------
// GERİ UYUM — önce göç, sonra uygulama sürümü: canlıdaki önceki sürüm 0012'den sonra da Pano özetini,
// Firmalar listesini ve rapor verisini okur ve AYNI yanıtı almalıdır.
// ---------------------------------------------------------------------------
interface Cagri {
  ad: string
  /** çağrı ifadesi; $1 = bugün */
  sql: string
  /** yanıttan (r) YALNIZ 0012'nin eklediği anahtarları çıkaran ifade */
  eskiSql: string
}
const CAGRILAR: Cagri[] = [
  { ad: 'rpc_pano_ozeti', sql: `public.rpc_pano_ozeti($1::date)`, eskiSql: `r - 'vade_tum'::text` },
  {
    ad: 'rpc_firma_listesi',
    sql: `public.rpc_firma_listesi($1::date)`,
    eskiSql: `coalesce((select jsonb_agg(f.v - array['gecikmis_tum', 'gecikmis_pesin', 'ilk_vade_tum'] order by f.n)
                        from jsonb_array_elements(r) with ordinality as f(v, n)), '[]'::jsonb)`,
  },
  { ad: 'rpc_rapor_verisi.pano', sql: `public.rpc_rapor_verisi($1::date) -> 'pano'`, eskiSql: `r - 'vade_tum'::text` },
  { ad: 'rpc_rapor_verisi', sql: `public.rpc_rapor_verisi($1::date)`, eskiSql: `r #- '{pano,vade_tum}'` },
]
const ROLLER: Array<[string, string]> = [
  ['yönetici', YONETICI],
  ['tahsilat yöneticisi', TAHSILAT],
  ['pazarlamacı', PAZ],
  ['pasif', PASIF],
]
/** vadelerin başı, ortası, sonu ve elle yazılmış taksitlerin 7 günlük pencereye girdiği gün */
const GUNLER = ['2026-03-01', '2026-06-15', '2026-11-11', gunEkle(SINIR_GUNU, -5)]

interface Yanit {
  r: unknown
  metin: string
}

/** public şemasındaki bir fonksiyonun imzası, nitelikleri, hibeleri, açıklaması ve gövdesi */
interface Katalog {
  imza: string
  dil: string
  definer: boolean
  oynaklik: string
  paralel: string
  ayar: string[] | null
  sizdirmaz: boolean
  kati: boolean
  kume: boolean
  donus: string | null
  argumanlar: string
  sahip: string
  hibeler: string | null
  anon: boolean
  authenticated: boolean
  service_role: boolean
  aciklama: string | null
  govde: string
}
const KATALOG_SQL = `
  select p.oid::regprocedure::text as imza, l.lanname as dil, p.prosecdef as definer, p.provolatile as oynaklik,
         p.proparallel as paralel, p.proconfig as ayar, p.proleakproof as sizdirmaz, p.proisstrict as kati,
         p.proretset as kume, pg_get_function_result(p.oid) as donus, pg_get_function_arguments(p.oid) as argumanlar,
         pg_get_userbyid(p.proowner) as sahip, p.proacl::text as hibeler,
         has_function_privilege('anon', p.oid, 'execute') as anon,
         has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
         has_function_privilege('service_role', p.oid, 'execute') as service_role,
         obj_description(p.oid, 'pg_proc') as aciklama, p.prosrc as govde
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join pg_language l on l.oid = p.prolang
  where n.nspname = 'public'
  order by 1`
/** gövde ve açıklama dışındaki her şey: "create or replace" ile yeniden kurulan fonksiyonda aynı kalmalıdır */
const NITELIKLER = ['dil', 'definer', 'oynaklik', 'paralel', 'ayar', 'sizdirmaz', 'kati', 'kume', 'donus', 'argumanlar', 'sahip', 'hibeler', 'anon', 'authenticated', 'service_role'] as const
const nitelikleri = (x: Katalog) => NITELIKLER.map((n) => [n, x[n]])

const PANO = 'rpc_pano_ozeti(date)'
const FIRMA_LISTESI = 'rpc_firma_listesi(date)'
const TAKVIM = 'rpc_takvim(text,date,date,date,text[])'
const YENI_FONKSIYONLAR = ['rpc_gecikme_dokumu(date,text,text[],uuid,date,date)', 'rpc_taksit_kalemleri(date,uuid,date,date,text,text[],boolean,integer)']

/** İki metin aynı değilse ilk ayrıştıkları yeri gösterir (yanıtlar yüzlerce KB olabilir) */
function metinAyni(yeni: string, eski: string, ad: string): void {
  if (yeni === eski) return
  let i = 0
  while (i < yeni.length && i < eski.length && yeni[i] === eski[i]) i++
  expect.fail(`${ad}: yanıt metni ${i}. karakterde ayrışıyor\n  önce : …${eski.slice(Math.max(0, i - 80), i + 80)}…\n  sonra: …${yeni.slice(Math.max(0, i - 80), i + 80)}…`)
}

describe.skipIf(!SOCKET)('0012 geri uyum: Pano özeti, Firmalar listesi ve rapor verisi', () => {
  let pool: Pool
  /** 0011 durumunda: yanıtlar (nesne + metin), çıkarma ifadesinden geçmiş metinler ve fonksiyon kataloğu */
  let once: Map<string, Yanit>
  let onceSoyulmus: Map<string, Yanit>
  let katalogOnce: Katalog[]

  async function yanitlar(metinSql: (c: Cagri) => string): Promise<Map<string, Yanit>> {
    const m = new Map<string, Yanit>()
    for (const c of CAGRILAR) {
      for (const [rol, uid] of ROLLER) {
        for (const bugun of GUNLER) {
          const [y] = await kullaniciOlarak<Yanit>(pool, uid, `select x.r, (${metinSql(c)})::text as metin from (select ${c.sql} as r) x`, [bugun])
          m.set(`${c.ad} | ${rol} | ${bugun}`, y)
        }
      }
    }
    return m
  }
  const katalog = async () => (await pool.query<Katalog>(KATALOG_SQL)).rows

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB_GERI, { gocler: gocler('0011_guvenlik.sql') })
    await veriYukle(pool)
    once = await yanitlar(() => 'r')
    onceSoyulmus = await yanitlar((c) => c.eskiSql)
    katalogOnce = await katalog()

    await pool.query(gocSql('0012_borclar.sql'))
    await pool.query(gocSql('0012_borclar.sql')) // idempotent
  }, 240_000)

  afterAll(async () => {
    await pool?.end()
  })

  it('YALNIZ yeni anahtarlar çıkarılınca her yanıtın metni 0012 öncesiyle harfi harfine aynıdır (dört rol, dört gün)', async () => {
    expect(once.size).toBe(CAGRILAR.length * ROLLER.length * GUNLER.length)
    // çıkarma ifadesi 0011 yanıtını olduğu gibi bırakır (ifadenin kendisi bir şey değiştirmiyor)
    for (const [ad, y] of onceSoyulmus) metinAyni(y.metin, once.get(ad)!.metin, `0011 ${ad}`)

    const sonra = await yanitlar((c) => c.eskiSql)
    expect(Array.from(sonra.keys())).toEqual(Array.from(once.keys()))
    for (const [ad, y] of sonra) metinAyni(y.metin, once.get(ad)!.metin, ad)

    // yeni anahtarlar 0011'de yoktu, şimdi var; değerleri 0011'in ESKİ anahtarlarıyla tutarlı
    let firmaSatiri = 0
    for (const [rol] of ROLLER) {
      for (const bugun of GUNLER) {
        const ad = `${rol} | ${bugun}`
        const eskiPano = once.get(`rpc_pano_ozeti | ${ad}`)!.r as PanoOzeti
        const yeniPano = sonra.get(`rpc_pano_ozeti | ${ad}`)!.r as Pano
        expect(Object.keys(eskiPano).sort(), ad).toEqual(['bakiye', 'inceleme', 'kategoriler', 'kosu', 'run_id', 'vade'])
        expect(Object.keys(yeniPano).sort(), ad).toEqual(['bakiye', 'inceleme', 'kategoriler', 'kosu', 'run_id', 'vade', 'vade_tum'])
        expect(yeniPano.vade_tum.taraflar.VADELI, ad).toEqual(eskiPano.vade)
        for (const x of PENCERELER) expect(yeniPano.vade_tum[x], `${ad} ${x}`).toBe(eskiPano.vade![x] + yeniPano.vade_tum.taraflar.PESIN[x])
        // rapordaki Pano: aynı nesne
        expect((once.get(`rpc_rapor_verisi | ${ad}`)!.r as { pano: PanoOzeti }).pano, ad).toEqual(eskiPano)
        expect((sonra.get(`rpc_rapor_verisi | ${ad}`)!.r as { pano: Pano }).pano, ad).toEqual(yeniPano)
        expect(sonra.get(`rpc_rapor_verisi.pano | ${ad}`)!.r, ad).toEqual(yeniPano)

        const eskiListe = once.get(`rpc_firma_listesi | ${ad}`)!.r as FirmaListeSatiri[]
        const yeniListe = sonra.get(`rpc_firma_listesi | ${ad}`)!.r as FirmaSatiri[]
        expect(yeniListe.length, ad).toBe(eskiListe.length)
        for (const [i, f] of yeniListe.entries()) {
          firmaSatiri++
          expect(Object.keys(eskiListe[i]).sort(), ad).toEqual(['ad', 'alacak', 'gecikmis', 'id', 'ilk_vade', 'kod', 'oto', 'pesin', 'sehir', 'sorumlu', 'vadeli'])
          expect(Object.keys(f).sort(), ad).toEqual([...Object.keys(eskiListe[i]), 'gecikmis_pesin', 'gecikmis_tum', 'ilk_vade_tum'].sort())
          expect(f.gecikmis_tum - f.gecikmis_pesin, `${ad} ${f.kod}`).toBe(eskiListe[i].gecikmis)
          if (eskiListe[i].ilk_vade !== null) expect(f.ilk_vade_tum! <= eskiListe[i].ilk_vade!, `${ad} ${f.kod}`).toBe(true)
        }
      }
    }
    // karşılaştırma boş kümeler üzerinde dönmedi: 63 firmanın ikisi takip dışıdır → yönetici ve tahsilat
    // yöneticisi 61'er, pazarlamacı 11 (1–10 ve 62), pasif hesap 0 satır görür (her gün için)
    expect(firmaSatiri).toBe((61 + 61 + 11 + 0) * GUNLER.length)
    // rakamlar da gerçekten doluydu
    const ornek = once.get(`rpc_pano_ozeti | pazarlamacı | ${GUNLER[1]}`)!.r as PanoOzeti
    expect(ornek.vade!.gecikmis).toBeGreaterThan(0)
    // anonim önce de sonra da çağıramaz
    for (const c of CAGRILAR) await expect(kullaniciOlarak(pool, null, `select ${c.sql}`, [GUNLER[1]])).rejects.toThrow(/permission denied/)
  }, 120_000)

  it('rpc_pano_ozeti ve rpc_firma_listesi: nitelikler ve hibeler 0012 öncesiyle aynı; başka hiçbir fonksiyon değişmedi', async () => {
    const sonra = await katalog()
    const onceOf = new Map(katalogOnce.map((x) => [x.imza, x]))
    const sonraOf = new Map(sonra.map((x) => [x.imza, x]))
    // imzalar: hiçbiri silinmedi ya da değişmedi; yalnız iki YENİ fonksiyon eklendi (aşırı yükleme yok)
    expect(sonra.map((x) => x.imza).filter((i) => !onceOf.has(i)).sort()).toEqual(YENI_FONKSIYONLAR)
    expect(katalogOnce.map((x) => x.imza).filter((i) => !sonraOf.has(i))).toEqual([])
    expect(katalogOnce.length).toBeGreaterThan(40)

    const yenidenKurulan = new Set([PANO, FIRMA_LISTESI, TAKVIM])
    for (const e of katalogOnce) {
      const y = sonraOf.get(e.imza)!
      if (!yenidenKurulan.has(e.imza)) {
        // dokunulmayan fonksiyon: gövdesi dahil her şeyi aynı
        expect(y, e.imza).toEqual(e)
        continue
      }
      // yeniden kurulan fonksiyon: gövde değişti; dil, güvenlik, oynaklık, paralellik, ayarlar, imza, sahip ve hibeler aynı
      expect(y.govde, e.imza).not.toBe(e.govde)
      expect(nitelikleri(y), e.imza).toEqual(nitelikleri(e))
    }
    // görevde istenen dört nitelik ve üç rolün hibesi, açık değerleriyle
    for (const imza of [PANO, FIRMA_LISTESI]) {
      const y = sonraOf.get(imza)!
      expect([y.ayar, y.definer, y.oynaklik, y.paralel], imza).toEqual([['search_path=public, pg_temp'], false, 's', 'u'])
      expect([y.anon, y.authenticated, y.service_role], imza).toEqual([false, true, true])
      expect([y.dil, y.donus, y.argumanlar, y.aciklama], imza).toEqual(['sql', 'jsonb', 'p_bugun date', null])
      expect(y.aciklama, imza).toBe(onceOf.get(imza)!.aciklama)
    }
    // rapor fonksiyonu yeniden kurulmadı: Pano özetini çağırdığı için yeni anahtarı kendiliğinden taşır
    expect(sonraOf.get('rpc_rapor_verisi(date)')).toEqual(onceOf.get('rpc_rapor_verisi(date)'))
  })

  // SON test: veritabanını 0012 öncesine döndürür
  it('dosya başındaki GERİ ALMA adımları veritabanını 0012 öncesine döndürür (gövdeler, nitelikler, hibeler, açıklamalar)', async () => {
    const dosya = gocSql('0012_borclar.sql')
    const baslik = dosya.slice(0, dosya.indexOf('\ncreate or replace function'))
    /** bir göç dosyasındaki "create or replace function public.<ad>( ... $$;" deyimi */
    const tanim = (goc: string, ad: string): string => {
      const m = gocSql(goc).match(new RegExp(`^create or replace function public\\.${ad}\\([\\s\\S]*?\\$\\$;`, 'm'))
      expect(m, `${goc} ${ad}`).not.toBeNull()
      return m![0]
    }
    // 1) ve 2): not hangi dosyadaki hangi tanımların yeniden çalıştırılacağını söyler
    expect(baslik).toMatch(/1\) 0008_duzeltmeler\.sql[^\n]*rpc_takvim[^\n]*rpc_pano_ozeti/)
    expect(baslik).toMatch(/2\) 0005_hiz_rls\.sql[^\n]*rpc_firma_listesi/)
    // 3): deyimler notta harfiyen yazılıdır
    const adimlar = [
      `comment on function public.rpc_takvim(text, date, date, date, text[]) is null;`,
      `drop function if exists public.rpc_gecikme_dokumu(date, text, text[], uuid, date, date);`,
      `drop function if exists public.rpc_taksit_kalemleri(date, uuid, date, date, text, text[], boolean, integer);`,
      `notify pgrst, 'reload schema';`,
    ]
    for (const adim of adimlar) expect(baslik, adim).toContain(adim)

    await pool.query(tanim('0008_duzeltmeler.sql', 'rpc_takvim'))
    await pool.query(tanim('0008_duzeltmeler.sql', 'rpc_pano_ozeti'))
    await pool.query(tanim('0005_hiz_rls.sql', 'rpc_firma_listesi'))
    for (const adim of adimlar) await pool.query(adim)

    // fonksiyon kataloğu 0012 öncesiyle birebir aynı: iki yeni fonksiyon yok; gövdeler, nitelikler, hibeler ve
    // açıklamalar eski halinde
    const geri = await katalog()
    expect(geri.map((x) => x.imza)).toEqual(katalogOnce.map((x) => x.imza))
    for (const [i, e] of katalogOnce.entries()) expect(geri[i], e.imza).toEqual(e)
    // yanıtlar da 0012 öncesinin metniyle aynı
    const yanit = await yanitlar(() => 'r')
    for (const [ad, y] of yanit) metinAyni(y.metin, once.get(ad)!.metin, `geri alma ${ad}`)
  }, 120_000)
})
