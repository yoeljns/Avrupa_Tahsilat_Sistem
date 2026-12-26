import type { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { GecikmeVerisi, KalemVerisi } from '@/lib/borclar/gecikmeDokumu'
import { createPgShim } from '@/lib/import/__tests__/pgShim'
import { acilAyarOku, acilModeli, borclarOdemesizKosulu, olcutUyeleri, VARSAYILAN_ACIL_AYAR } from '@/lib/pano/acilTakip'
import type { PanoAcil, PanoAcilSatiri, PanoOzeti, TakvimVerisi } from '@/lib/queries'
import { runRecompute } from '@/lib/recompute'
import { gunEkle, gunFarki, type TakvimFirmaSatiri } from '@/lib/takvim'
import { IKI_TARAFLI_VERI, KULLANICI, SENTETIK_VERI, SOCKET, firmUuid, geciciVeriyle, gocSql, gocler, kullaniciOlarak, testVeritabaniKur } from './testVeritabani'

// 0013_pano_acil.sql — Pano "Acil takip" verisi (rpc_pano_ozeti → acil, sorumlusuz) ve Borçlar
// satırındaki karşılığı (rpc_takvim → gecikme_yuku, yakin_7, son_odeme, acil_ayar). Yerel Postgres:
//   PG_TEST_SOCKET=/tmp/pgs npx vitest run src/lib/__tests__/panoAcil.int.test.ts
//
//  1) Her Pano satırının gecikmişi, tıklanınca açılan dökümün toplamıdır (kuruşu kuruşuna, taraf taraf).
//  2) Gecikme yükü ve son ödeme, kalemlerden ve ödemelerden testin KENDİ hesabıyla aynıdır.
//  3) Pano satırı = süzgeçsiz Borçlar satırı; son ödeme Borçlar'ın süzgecinden etkilenmez.
//  4) Sınır günleri ve sayılan / sayılmayan ödemeler elle yazılmış firmalarla sınanır.
//  5) RLS: pazarlamacı yalnız kendi firmalarını görür; sorumlusuz sayıları yalnız yönetim rollerine.
//  6) Ayar kaydı olduğu gibi taşınır; bozuk kayıt hiçbir ekranı düşürmez.
//  7) Geri uyum: yeni anahtarlar çıkarılınca 0012 yanıtının metni aynıdır; nitelikler ve hibeler değişmez;
//     dosya başındaki GERİ ALMA adımları veritabanını 0012'ye döndürür.
//
// Ölçütler, eşikler, sıra ve rozetler: acilTakip.test.ts (saf modül).

const DB = 'tahsilat_panoacil'
const DB_GERI = 'tahsilat_panoacil_geri'
const { YONETICI, TAHSILAT, PAZ, PASIF } = KULLANICI

type Taraf = 'VADELI' | 'PESIN'
const BUGUNLER = ['2026-03-01', '2026-06-15', '2026-11-11', '2027-06-01']
const BUGUN = BUGUNLER[1]
const topla = (l: number[]) => l.reduce((s, x) => s + x, 0)

/** Öteki bütün vadelerden yıllar sonra; elle yazılan sınır taksitleri bu günün çevresindedir */
const SINIR_GUNU = '2031-03-10'
const F = (n: number) => firmUuid(n)

/**
 * Elle yazılmış firmalar (uydurma):
 *   61 başkasının : SINIR_GUNU'na göre dün, bugün, +6 ve +7 vadeli dört taksit
 *   62 pazarlamacının: yalnız +3 vadeli (gecikmişi yok)
 *   63 SORUMLUSUZ : yalnız gecikmiş (10 gün önce, Peşin)
 *   64 SORUMLUSUZ : hiç irsaliyesi yok
 *   65 SORUMLUSUZ : takip dışı ('99 X65'); irsaliyesi hesaba girmez
 *   66 başkasının : 3.000 € Peşin; bir geçerli ödeme (saati 21:30: günü kaymaz) ve ondan SONRA tarihli, sayılmayan beş ödeme
 *   67 başkasının : 500 € Peşin; tek ödemesinin EUR'u elle girilmiş
 *   68 başkasının : 100 € Peşin, ilk ödemeyle kapanmış; ikinci ödeme yalnız alacak bırakır
 *   69 başkasının : 2.000 € Peşin, hiç ödemesi yok
 */
interface Taksit {
  firma: number
  taraf: Taraf
  vade: string
  tutar: number
}
const TAKSITLER: Taksit[] = [
  { firma: 61, taraf: 'VADELI', vade: gunEkle(SINIR_GUNU, -1), tutar: 111_111 },
  { firma: 61, taraf: 'PESIN', vade: SINIR_GUNU, tutar: 22_222 },
  { firma: 61, taraf: 'VADELI', vade: gunEkle(SINIR_GUNU, 6), tutar: 33_333 },
  { firma: 61, taraf: 'VADELI', vade: gunEkle(SINIR_GUNU, 7), tutar: 44_444 },
  { firma: 62, taraf: 'VADELI', vade: gunEkle(SINIR_GUNU, 3), tutar: 55_555 },
  { firma: 63, taraf: 'PESIN', vade: gunEkle(SINIR_GUNU, -10), tutar: 66_666 },
  { firma: 65, taraf: 'PESIN', vade: '2026-02-02', tutar: 77_777 },
  { firma: 66, taraf: 'PESIN', vade: '2026-02-03', tutar: 300_000 },
  { firma: 67, taraf: 'PESIN', vade: '2026-02-04', tutar: 50_000 },
  { firma: 68, taraf: 'PESIN', vade: '2026-02-05', tutar: 10_000 },
  { firma: 69, taraf: 'PESIN', vade: '2026-02-06', tutar: 200_000 },
]
interface Odeme {
  firma: number
  /** timestamptz ya da null */
  an: string | null
  eur: number | null
  elleEur?: number
  alc?: boolean
  eksik?: boolean
  kdvRef?: string
}
const ODEMELER: Odeme[] = [
  { firma: 66, an: '2026-05-10 21:30:00+00', eur: 10_000 }, // dosyada 10.05.2026 21:30
  { firma: 66, an: '2026-06-01 09:00:00+00', eur: 5_000, alc: true },
  { firma: 66, an: '2026-06-02 09:00:00+00', eur: 5_000, eksik: true },
  { firma: 66, an: '2026-06-03 09:00:00+00', eur: null },
  { firma: 66, an: '2026-06-04 09:00:00+00', eur: 5_000, kdvRef: '9999' }, // hiçbir irsaliyeyle eşleşmez
  { firma: 66, an: null, eur: 5_000 }, // tarihsiz: borcu azaltır ama günü yoktur
  { firma: 67, an: '2026-04-02 09:00:00+00', eur: null, elleEur: 7_500 },
  { firma: 68, an: '2026-03-03 09:00:00+00', eur: 10_000 },
  { firma: 68, an: '2026-04-04 09:00:00+00', eur: 5_000 },
]
const fis = (i: number) => 'AVI2031' + String(700_000 + i).padStart(9, '0')
const q = (v: string | null) => (v === null ? 'null' : `'${v}'`)
const ELLE_VERI = `
insert into public.excluded_firm_codes (code_norm, note) values ('99 X65', 'uydurma');
insert into public.firms (id, code_norm, code_raw, name, pazarlamaci_email) values
  ('${F(61)}', '34 T61', '34 T61', 'FİRMA 61', 'diger@t.local'),
  ('${F(62)}', '34 T62', '34 T62', 'FİRMA 62', 'paz@t.local'),
  ('${F(63)}', '34 T63', '34 T63', 'FİRMA 63', null),
  ('${F(64)}', '34 T64', '34 T64', 'FİRMA 64', '  '),
  ('${F(65)}', '99 X65', '99 X65', 'FİRMA 65', ''),
  ('${F(66)}', '34 T66', '34 T66', 'FİRMA 66', 'diger@t.local'),
  ('${F(67)}', '34 T67', '34 T67', 'FİRMA 67', 'diger@t.local'),
  ('${F(68)}', '34 T68', '34 T68', 'FİRMA 68', 'diger@t.local'),
  ('${F(69)}', '34 T69', '34 T69', 'FİRMA 69', 'diger@t.local');
insert into public.invoices (fis_no, firm_id, invoice_date, turu_raw, belge_no_raw, odeme_plani_raw,
                             amount_eur_cents, sale_type_auto, plan_parse_status, is_31_12, cancelled_at) values
${TAKSITLER.map((t, i) => `  ('${fis(i)}', '${F(t.firma)}', date '${gunEkle(t.vade, -30)}', '(08) Toptan Satış İrsaliyesi', '', '', ${t.tutar}, '${t.taraf === 'PESIN' ? 'PESIN' : 'KONSINYE'}', 'ok', false, null)`).join(',\n')};
insert into public.installments (invoice_id, firm_id, side, seq, due_date, amount_eur_cents, source, no_date_flag)
select i.id, i.firm_id, v.taraf, 1, v.vade, i.amount_eur_cents, 'auto_plan', false
from (values ${TAKSITLER.map((t, i) => `('${fis(i)}', '${t.taraf}', date '${t.vade}')`).join(', ')}) as v(fis_no, taraf, vade)
join public.invoices i on i.fis_no = v.fis_no;
insert into public.payments (islem_kodu, sheet_side, firm_id, islem_tarihi, doviz_eur_cents, doviz_eur_cents_override,
                             is_alc, is_complete, is_kdv, kdv_fatura_referansi) values
${ODEMELER.map((o, i) => `  ('ELLE-${i}', 'PESIN', '${F(o.firma)}', ${q(o.an)}, ${o.eur ?? 'null'}, ${o.elleEur ?? 'null'}, ${!!o.alc}, ${!o.eksik}, ${!!o.kdvRef}, ${q(o.kdvRef ?? null)})`).join(',\n')};
`
const PAZ_FIRMALARI = new Set([...Array.from({ length: 10 }, (_, i) => F(i + 1)), F(62)])

async function veriYukle(pool: Pool): Promise<void> {
  await pool.query(SENTETIK_VERI)
  await pool.query(IKI_TARAFLI_VERI)
  await pool.query(ELLE_VERI)
  await runRecompute(createPgShim(pool), 'setup', 'test@t.local')
}

type Pano = PanoOzeti & { acil: PanoAcil }
type Satir = Required<TakvimFirmaSatiri>
type Takvim = Omit<TakvimVerisi, 'firmalar'> & { firmalar: Satir[] }

describe.skipIf(!SOCKET)('0013: Pano "Acil takip" verisi', () => {
  let pool: Pool

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB)
    await veriYukle(pool)
  }, 120_000)

  afterAll(async () => {
    await pool?.end()
  })

  const pano = async (uid: string, bugun: string) => (await kullaniciOlarak<{ r: Pano }>(pool, uid, `select public.rpc_pano_ozeti($1) as r`, [bugun]))[0].r
  const takvim = async (uid: string, bugun: string, k: { taraf?: Taraf; kategoriler?: string[]; ay?: [string, string] } = {}) =>
    (await kullaniciOlarak<{ r: Takvim }>(pool, uid, `select public.rpc_takvim($1, $2, $3, $4, $5) as r`, [k.taraf ?? null, k.ay?.[0] ?? '2026-06-01', k.ay?.[1] ?? '2026-06-30', bugun, k.kategoriler ?? null]))[0].r
  const dokum = async (uid: string, bugun: string) => (await kullaniciOlarak<{ r: GecikmeVerisi }>(pool, uid, `select public.rpc_gecikme_dokumu($1) as r`, [bugun]))[0].r

  /** firma → borcuna işlenmiş son ödemenin günü (firma kartındaki gibi: kaydın ilk on hanesi); SQL'in max()'ı kullanılmadan */
  async function sonOdemeler(): Promise<Map<string, string>> {
    const { rows } = await pool.query<{ firm_id: string; an: Date | null }>(
      `select a.firm_id, p.islem_tarihi as an from public.allocations a join public.payments p on p.id = a.payment_id
       where a.run_id = (select (value->>'run_id')::uuid from public.app_settings where key = 'current_recon_run')`,
    )
    const m = new Map<string, string>()
    for (const r of rows) {
      if (!r.an) continue
      const g = r.an.toISOString().slice(0, 10)
      if (g > (m.get(r.firm_id) ?? '')) m.set(r.firm_id, g)
    }
    return m
  }

  it('yanıtın biçimi: acil {ayar, gorunen_firma, firmalar}, satırda on iki alan; Borçlar satırında üç yeni alan ve acil_ayar', async () => {
    const p = await pano(TAHSILAT, BUGUN)
    expect(Object.keys(p.acil).sort()).toEqual(['ayar', 'firmalar', 'gorunen_firma'])
    expect(p.acil.firmalar.length).toBeGreaterThan(30)
    for (const s of p.acil.firmalar)
      expect(Object.keys(s).sort()).toEqual(['ad', 'en_eski', 'firm_id', 'gecikme_yuku', 'gecikmis', 'gecikmis_pesin', 'gecikmis_vadeli', 'gun7', 'kod', 'son_odeme', 'sorumlu', 'toplam_kalan'])
    const t = await takvim(TAHSILAT, BUGUN)
    expect('acil_ayar' in t).toBe(true)
    for (const f of t.firmalar) for (const alan of ['gecikme_yuku', 'yakin_7', 'son_odeme']) expect(alan in f, alan).toBe(true)
    expect(p.sorumlusuz).toEqual({ firma: expect.any(Number), borclu: expect.any(Number) })
  })

  it('her satırın gecikmişi = o firmanın gecikme dökümü (taraf taraf); en eski vade dökümün en eskisi; toplamlar Pano kartları', async () => {
    for (const bugun of [...BUGUNLER, gunEkle(SINIR_GUNU, 1)]) {
      const p = await pano(TAHSILAT, bugun)
      const d = await dokum(TAHSILAT, bugun)
      const dokumde = new Map<string, { VADELI: number; PESIN: number; enEski: string }>()
      for (const [sira, , taraf, tutar, , enEski] of d.satirlar) {
        const id = d.firmalar[sira].id
        const x = dokumde.get(id) ?? { VADELI: 0, PESIN: 0, enEski: enEski }
        x[taraf as Taraf] += tutar
        if (enEski < x.enEski) x.enEski = enEski
        dokumde.set(id, x)
      }
      for (const s of p.acil.firmalar) {
        const x = dokumde.get(s.firm_id)
        const ad = `${bugun} ${s.kod}`
        expect([s.gecikmis, s.gecikmis_vadeli, s.gecikmis_pesin, s.en_eski], ad).toEqual(x ? [x.VADELI + x.PESIN, x.VADELI, x.PESIN, x.enEski] : [0, 0, 0, null])
        // satır koşulu: gecikmişi ya da 7 günde vadesi var
        expect(s.gecikmis > 0 || s.gun7 > 0, ad).toBe(true)
      }
      // dökümdeki her firma satırdır; satır toplamları kartların rakamlarıdır
      const satirdakiler = new Set(p.acil.firmalar.map((s) => s.firm_id))
      for (const id of dokumde.keys()) expect(satirdakiler.has(id), bugun).toBe(true)
      expect(topla(p.acil.firmalar.map((s) => s.gecikmis)), bugun).toBe(p.vade_tum!.gecikmis)
      expect(topla(p.acil.firmalar.map((s) => s.gun7)), bugun).toBe(p.vade_tum!.gun7)
    }
  }, 60_000)

  it('gecikme yükü = kalemlerden hesaplanan Σ kalan × gecikme günü; son ödeme = ödemelerden bulunan en son gün', async () => {
    const son = await sonOdemeler()
    expect(son.size).toBeGreaterThan(30)
    const p = await pano(TAHSILAT, BUGUN)
    let yuklu = 0
    for (const s of p.acil.firmalar) {
      const [k] = await kullaniciOlarak<{ r: KalemVerisi }>(pool, TAHSILAT, `select public.rpc_taksit_kalemleri(p_bugun => $1, p_firm_id => $2, p_sinir => 2000) as r`, [BUGUN, s.firm_id])
      expect(k.r.kesildi, s.kod).toBe(false)
      const gecikmisler = k.r.kalemler.filter((x) => x.vade < BUGUN && x.kalan > 0)
      expect(s.gecikme_yuku, s.kod).toBe(topla(gecikmisler.map((x) => x.kalan * gunFarki(x.vade, BUGUN))))
      expect(s.gun7, s.kod).toBe(topla(k.r.kalemler.filter((x) => x.vade >= BUGUN && x.vade <= gunEkle(BUGUN, 6)).map((x) => x.kalan)))
      expect(s.toplam_kalan, s.kod).toBe(k.r.toplam.kalan)
      expect(s.son_odeme, s.kod).toBe(son.get(s.firm_id) ?? null)
      if (s.gecikme_yuku > 0) yuklu++
    }
    expect(yuklu).toBeGreaterThan(30)
  }, 60_000)

  it('Pano satırı = süzgeçsiz Borçlar satırı; son ödeme taraf, kategori ve aydan bağımsız; yük iki tarafın toplamı', async () => {
    const son = await sonOdemeler()
    for (const bugun of BUGUNLER) {
      const p = await pano(TAHSILAT, bugun)
      const t = await takvim(TAHSILAT, bugun)
      const borclar = new Map(t.firmalar.map((f) => [f.firm_id, f]))
      for (const s of p.acil.firmalar) {
        const b = borclar.get(s.firm_id)!
        expect(b, `${bugun} ${s.kod}`).toBeDefined()
        expect([b.kod, b.ad, b.sorumlu, b.gecikmis, b.gecikmis_vadeli, b.gecikmis_pesin, b.gecikme_yuku, b.yakin_7, b.toplam_kalan, b.son_odeme], `${bugun} ${s.kod}`).toEqual([
          s.kod,
          s.ad,
          s.sorumlu,
          s.gecikmis,
          s.gecikmis_vadeli,
          s.gecikmis_pesin,
          s.gecikme_yuku,
          s.gun7,
          s.toplam_kalan,
          s.son_odeme,
        ])
      }
      // Borçlar'da gecikmişi ya da haftası olan her firma Pano'da da satırdır
      const panoda = new Set(p.acil.firmalar.map((s) => s.firm_id))
      for (const f of t.firmalar) expect(panoda.has(f.firm_id), `${bugun} ${f.kod}`).toBe(f.gecikmis > 0 || f.yakin_7 > 0)

      const v = await takvim(TAHSILAT, bugun, { taraf: 'VADELI' })
      const pe = await takvim(TAHSILAT, bugun, { taraf: 'PESIN' })
      const suzulenler = [v, pe, await takvim(TAHSILAT, bugun, { kategoriler: ['KONSINYE_PESIN'] }), await takvim(TAHSILAT, bugun, { ay: ['2026-01-01', '2026-01-31'] })]
      for (const x of suzulenler) {
        expect(x.firmalar.length).toBeGreaterThan(0)
        for (const f of x.firmalar) expect(f.son_odeme, `${bugun} ${f.kod}`).toBe(son.get(f.firm_id) ?? null)
      }
      const yuk = (x: Takvim, id: string) => x.firmalar.find((f) => f.firm_id === id)?.gecikme_yuku ?? 0
      for (const f of t.firmalar) expect(yuk(v, f.firm_id) + yuk(pe, f.firm_id), `${bugun} ${f.kod}`).toBe(f.gecikme_yuku)
      // özetin 7 günü de satırların toplamıdır (satırı olmayan firmanın 7 günlük borcu olamaz)
      expect(topla(t.firmalar.map((f) => f.yakin_7)), bugun).toBe(t.ozet!.yakin_7)
    }
  }, 60_000)

  it('sınır günleri: dün gecikmiştir, bugün ve +6 haftaya girer, +7 girmez; yalnız haftası olan firma da satırdır', async () => {
    const p = await pano(TAHSILAT, SINIR_GUNU)
    const al = (n: number) => p.acil.firmalar.find((s) => s.firm_id === F(n))
    expect(al(61)).toMatchObject({
      gecikmis: 111_111,
      gecikmis_vadeli: 111_111,
      gecikmis_pesin: 0,
      gecikme_yuku: 111_111, // 1 gün
      en_eski: gunEkle(SINIR_GUNU, -1),
      gun7: 22_222 + 33_333,
      toplam_kalan: 111_111 + 22_222 + 33_333 + 44_444,
      son_odeme: null,
    })
    expect(al(62)).toMatchObject({ gecikmis: 0, gecikme_yuku: 0, en_eski: null, gun7: 55_555, toplam_kalan: 55_555, sorumlu: 'PAZ' })
    expect(al(63)).toMatchObject({ gecikmis: 66_666, gecikmis_vadeli: 0, gecikmis_pesin: 66_666, gecikme_yuku: 666_660, en_eski: gunEkle(SINIR_GUNU, -10), gun7: 0, sorumlu: null })
    expect(al(64)).toBeUndefined() // borcu yok
    expect(al(65)).toBeUndefined() // takip dışı: hesaba girmez
    // Borçlar satırında da aynı sınırlar
    const borclar = (await takvim(TAHSILAT, SINIR_GUNU)).firmalar
    expect(borclar.find((f) => f.firm_id === F(61))).toMatchObject({ gecikmis: 111_111, gecikme_yuku: 111_111, yakin_7: 22_222 + 33_333 })
    expect(borclar.find((f) => f.firm_id === F(62))).toMatchObject({ gecikmis: 0, gecikme_yuku: 0, yakin_7: 55_555 })
    // ertesi gün: bugünün taksiti de gecikmiş olur, +7'nin taksiti haftaya girer
    const e = (await pano(TAHSILAT, gunEkle(SINIR_GUNU, 1))).acil.firmalar.find((s) => s.firm_id === F(61))!
    expect([e.gecikmis, e.gecikmis_pesin, e.gecikme_yuku, e.gun7]).toEqual([133_333, 22_222, 2 * 111_111 + 22_222, 33_333 + 44_444])
  })

  it('son ödeme: yalnız borca işlenen ödeme sayılır; saati 21:30 olan ödeme kendi gününde kalır', async () => {
    const t = await takvim(TAHSILAT, BUGUN, { ay: ['2026-02-01', '2026-02-28'] })
    const son = (n: number) => t.firmalar.find((f) => f.firm_id === F(n))?.son_odeme
    expect(son(66)).toBe('2026-05-10') // sonraki ALC, tamamlanmamış, EUR'suz, eşleşmemiş KDV ve tarihsiz kayıtlar sayılmadı
    expect(son(67)).toBe('2026-04-02') // EUR'u elle girilmiş ödeme sayılır
    expect(son(68)).toBe('2026-03-03') // ikinci ödeme hiçbir borcu azaltmadı (alacak)
    expect(son(69)).toBeNull()
    // tarihsiz ödeme borcu gerçekten azalttı: kural "günü olmayan ödeme" değil, "günü bilinmeyen ödeme"
    expect(t.firmalar.find((f) => f.firm_id === F(66))!.toplam_kalan).toBe(300_000 - 10_000 - 5_000)
    // Pano'da da aynı günler
    const p = await pano(TAHSILAT, BUGUN)
    expect([66, 67, 69].map((n) => p.acil.firmalar.find((s) => s.firm_id === F(n))!.son_odeme)).toEqual(['2026-05-10', '2026-04-02', null])
  })

  it('son ödeme yalnız GEÇERLİ hesaptan okunur: önceki hesap turunun tahsisi sayılmaz', async () => {
    // Önceki turda borca işlenmiş, sonra ALC işaretlenmiş ödeme (01.06.2026): eski tahsis satırı hâlâ duruyor olabilir
    const gunler = await geciciVeriyle(
      pool,
      TAHSILAT,
      async (yaz) => {
        const [tur] = await yaz<{ id: string }>(`insert into public.recon_runs (trigger_kind, started_at) values ('manual', now() - interval '1 day') returning id`)
        const eklenen = await yaz(
          `insert into public.allocations (run_id, payment_id, installment_id, invoice_id, firm_id, side, amount_eur_cents)
           select $1, p.id, t.id, t.invoice_id, t.firm_id, t.side, p.doviz_eur_cents
           from public.payments p join public.installments t on t.firm_id = p.firm_id where p.islem_kodu = 'ELLE-1' returning id`,
          [tur.id],
        )
        expect(eklenen).toHaveLength(1)
      },
      async (sor) => {
        const [p] = await sor<{ r: Pano }>(`select public.rpc_pano_ozeti($1) as r`, [BUGUN])
        const [t] = await sor<{ r: Takvim }>(`select public.rpc_takvim(null, '2026-06-01', '2026-06-30', $1, null) as r`, [BUGUN])
        return [p.r.acil.firmalar, t.r.firmalar].map((l) => l.find((s) => s.firm_id === F(66))!.son_odeme)
      },
    )
    expect(gunler).toEqual(['2026-05-10', '2026-05-10'])
  })

  it('"Ödemesiz" iki ekranda aynı firmalardır; küme de dışındakiler de boş değildir', async () => {
    const kosul = borclarOdemesizKosulu(BUGUN, VARSAYILAN_ACIL_AYAR)
    const p = await pano(TAHSILAT, BUGUN)
    const panodaki = olcutUyeleri<PanoAcilSatiri>(p.acil.firmalar, 'odemesiz', BUGUN, VARSAYILAN_ACIL_AYAR).map((s) => s.kod)
    const borclardaki = (await takvim(TAHSILAT, BUGUN)).firmalar.filter(kosul).map((f) => f.kod)
    expect(new Set(panodaki)).toEqual(new Set(borclardaki))
    expect(panodaki.length).toBe(borclardaki.length)
    expect(panodaki).toContain('34 T66') // son ödemesi 36 gün önce
    expect(panodaki).toContain('34 T69') // hiç ödemesi yok
    // gecikmişi sınırın üstünde olup ödemesiz OLMAYAN firma da var
    expect(p.acil.firmalar.filter((s) => s.gecikmis >= VARSAYILAN_ACIL_AYAR.altSinirKurus && !panodaki.includes(s.kod)).length).toBeGreaterThan(0)
    // düğmedeki sayı = Borçlar'da "Ödemesiz" ile görünen firma sayısı
    expect(acilModeli(p.acil.firmalar, BUGUN, VARSAYILAN_ACIL_AYAR).gorunumler.odemesiz.toplam).toBe(borclardaki.length)
  })

  it('RLS: pazarlamacı yalnız kendi firmalarını görür; firması olmayan pazarlamacı 0 firma; pasif hesap hiçbir şey; anonim çağıramaz', async () => {
    for (const bugun of [BUGUN, SINIR_GUNU]) {
      const p = await pano(PAZ, bugun)
      const tum = await pano(YONETICI, bugun)
      expect(p.acil.gorunen_firma, bugun).toBe(PAZ_FIRMALARI.size)
      expect(p.acil.firmalar, bugun).toEqual(tum.acil.firmalar.filter((s) => PAZ_FIRMALARI.has(s.firm_id)))
      expect(p.acil.firmalar.length, bugun).toBeGreaterThan(0)
      expect(p.acil.firmalar.length, bugun).toBeLessThan(tum.acil.firmalar.length)
      expect(p.sorumlusuz, bugun).toBeNull()
      expect(tum.acil.gorunen_firma).toBe(69)
      // rapordaki kopya da aynı kısıtla gelir
      const [rapor] = await kullaniciOlarak<{ r: Pano }>(pool, PAZ, `select public.rpc_rapor_verisi($1::date) -> 'pano' as r`, [bugun])
      expect(rapor.r.acil, bugun).toEqual(p.acil)
      expect(rapor.r.sorumlusuz, bugun).toBeNull()
    }
    // hiç firması olmayan pazarlamacı
    await geciciVeriyle(
      pool,
      PAZ,
      async (yaz) => {
        await yaz(`update public.firms set pazarlamaci_email = 'diger@t.local' where pazarlamaci_email = 'paz@t.local'`)
      },
      async (sor) => {
        const [y] = await sor<{ r: Pano }>(`select public.rpc_pano_ozeti($1) as r`, [BUGUN])
        expect(y.r.acil).toEqual({ ayar: null, gorunen_firma: 0, firmalar: [] })
        expect(y.r.sorumlusuz).toBeNull()
      },
    )
    // pasif hesap, kaydı VAR olan eşikleri de göremez
    await geciciVeriyle(
      pool,
      PASIF,
      async (yaz) => {
        await yaz(`insert into public.app_settings (key, value) values ('pano_acil', '{"n": 8}'::jsonb)`)
      },
      async (sor) => {
        const [y] = await sor<{ p: Pano; t: Takvim }>(`select public.rpc_pano_ozeti($1) as p, public.rpc_takvim(null, '2026-06-01', '2026-06-30', $1) as t`, [BUGUN])
        expect(y.p.acil).toEqual({ ayar: null, gorunen_firma: 0, firmalar: [] })
        expect(y.p.sorumlusuz).toBeNull()
        expect([y.t.acil_ayar, y.t.firmalar]).toEqual([null, []])
      },
    )
    await expect(kullaniciOlarak(pool, null, `select public.rpc_pano_ozeti('2026-06-15')`)).rejects.toThrow(/permission denied/)
    await expect(kullaniciOlarak(pool, null, `select public.rpc_takvim(null, '2026-06-01', '2026-06-30', '2026-06-15')`)).rejects.toThrow(/permission denied/)
  }, 60_000)

  it('sorumlusuz firmalar: boş, yalnız boşluk ve NULL sorumlu sayılır (takip dışı dahil); borçlu olanlar ayrı; Yönetim sayfasıyla aynı sayı', async () => {
    for (const uid of [YONETICI, TAHSILAT]) {
      const p = await pano(uid, BUGUN)
      expect(p.sorumlusuz).toEqual({ firma: 3, borclu: 1 }) // 63, 64, 65; açık borcu olan yalnız 63
      const [y] = await kullaniciOlarak<{ n: number }>(pool, uid, `select (public.rpc_yonetim_ozeti($1) -> 'firmalar' ->> 'sorumlusuz')::int as n`, [BUGUN])
      expect(p.sorumlusuz!.firma).toBe(y.n)
    }
  })

  it('ayar kaydı olduğu gibi taşınır; kayıt yokken null (anahtar VAR); bozuk kayıt iki ekranı da düşürmez', async () => {
    const yokken = await pano(TAHSILAT, BUGUN)
    expect(yokken.acil.ayar).toBeNull()
    expect((await takvim(TAHSILAT, BUGUN)).acil_ayar).toBeNull()
    const kayitlar: Array<[string, unknown]> = [
      ['{"n": 8, "odemesiz_gun": 45, "alt_sinir_eur": 2500}', { n: 8, odemesizGun: 45, altSinirKurus: 250_000 }],
      ['null', VARSAYILAN_ACIL_AYAR],
      ['"metin"', VARSAYILAN_ACIL_AYAR],
      ['[1, 2]', VARSAYILAN_ACIL_AYAR],
      ['{"n": "5", "odemesiz_gun": 45}', { ...VARSAYILAN_ACIL_AYAR, odemesizGun: 45 }],
    ]
    for (const [ham, beklenen] of kayitlar) {
      // pazarlamacı da aynı kaydı okur: eşikler herkeste aynıdır
      for (const uid of [TAHSILAT, PAZ]) {
        await geciciVeriyle(
          pool,
          uid,
          async (yaz) => {
            await yaz(`insert into public.app_settings (key, value) values ('pano_acil', $1::jsonb) on conflict (key) do update set value = excluded.value`, [ham])
          },
          async (sor) => {
            const [y] = await sor<{ p: Pano; t: Takvim }>(`select public.rpc_pano_ozeti($1) as p, public.rpc_takvim(null, '2026-06-01', '2026-06-30', $1) as t`, [BUGUN])
            expect(y.p.acil.ayar, ham).toEqual(JSON.parse(ham))
            expect(y.t.acil_ayar, ham).toEqual(JSON.parse(ham))
            expect(acilAyarOku(y.p.acil.ayar), ham).toEqual(beklenen)
            // kayıt yalnız taşınır: firmaların ham tutarları değişmez
            if (uid === TAHSILAT) expect(y.p.acil.firmalar, ham).toEqual(yokken.acil.firmalar)
          },
        )
      }
    }
  })

  it('iki fonksiyon da makul sürede yanıt verir', async () => {
    for (const uid of [TAHSILAT, PAZ]) {
      const bas = performance.now()
      await pano(uid, BUGUN)
      await takvim(uid, BUGUN)
      expect(performance.now() - bas).toBeLessThan(2_000)
    }
  })
})

// ---------------------------------------------------------------------------
// GERİ UYUM — önce göç, sonra uygulama sürümü: 0012'yi bilen sürüm 0013'ten sonra AYNI yanıtı alır
// ---------------------------------------------------------------------------
interface Cagri {
  ad: string
  sql: string
  /** yanıttan (r) YALNIZ 0013'ün eklediği anahtarları çıkaran ifade */
  eskiSql: string
}
const TAKVIM_ESKI = `(r - 'acil_ayar'::text) || jsonb_build_object('firmalar', coalesce((
  select jsonb_agg(f.v - array['gecikme_yuku', 'yakin_7', 'son_odeme'] order by f.n) from jsonb_array_elements(r -> 'firmalar') with ordinality as f(v, n)), '[]'::jsonb))`
const CAGRILAR: Cagri[] = [
  { ad: 'rpc_pano_ozeti', sql: `public.rpc_pano_ozeti($1::date)`, eskiSql: `r - array['acil', 'sorumlusuz']` },
  { ad: 'rpc_rapor_verisi', sql: `public.rpc_rapor_verisi($1::date)`, eskiSql: `(r #- '{pano,acil}') #- '{pano,sorumlusuz}'` },
  { ad: 'rpc_takvim süzgeçsiz', sql: `public.rpc_takvim(null, '2026-06-01', '2026-06-30', $1::date)`, eskiSql: TAKVIM_ESKI },
  { ad: 'rpc_takvim VADELI', sql: `public.rpc_takvim('VADELI', '2026-03-01', '2026-03-31', $1::date)`, eskiSql: TAKVIM_ESKI },
  { ad: 'rpc_takvim kategori', sql: `public.rpc_takvim(null, '2026-06-01', '2026-06-30', $1::date, array['PESIN'])`, eskiSql: TAKVIM_ESKI },
]
const ROLLER: Array<[string, string]> = [
  ['yönetici', YONETICI],
  ['tahsilat yöneticisi', TAHSILAT],
  ['pazarlamacı', PAZ],
  ['pasif', PASIF],
]
const GUNLER = ['2026-03-01', '2026-06-15', '2026-11-11', SINIR_GUNU]

const KATALOG_SQL = `
  select p.oid::regprocedure::text as imza, l.lanname as dil, p.prosecdef as definer, p.provolatile as oynaklik, p.proparallel as paralel,
         p.proconfig as ayar, p.proisstrict as kati, pg_get_function_result(p.oid) as donus, pg_get_function_arguments(p.oid) as argumanlar,
         pg_get_userbyid(p.proowner) as sahip, p.proacl::text as hibeler,
         has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as authenticated,
         has_function_privilege('service_role', p.oid, 'execute') as service_role, obj_description(p.oid, 'pg_proc') as aciklama, p.prosrc as govde
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace join pg_language l on l.oid = p.prolang
  where n.nspname = 'public' order by 1`
type Katalog = Record<string, unknown> & { imza: string; govde: string }
const PANO = 'rpc_pano_ozeti(date)'
const TAKVIM = 'rpc_takvim(text,date,date,date,text[])'

describe.skipIf(!SOCKET)('0013 geri uyum: önceki sürüm aynı yanıtı alır; geri alma notu çalışır', () => {
  let pool: Pool
  let once: Map<string, string>
  let katalogOnce: Katalog[]

  const yanitlar = async (metinSql: (c: Cagri) => string) => {
    const m = new Map<string, string>()
    for (const c of CAGRILAR)
      for (const [rol, uid] of ROLLER)
        for (const bugun of GUNLER) {
          const [y] = await kullaniciOlarak<{ metin: string }>(pool, uid, `select (${metinSql(c)})::text as metin from (select ${c.sql} as r) x`, [bugun])
          m.set(`${c.ad} | ${rol} | ${bugun}`, y.metin)
        }
    return m
  }
  const katalog = async () => (await pool.query<Katalog>(KATALOG_SQL)).rows

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB_GERI, { gocler: gocler('0012_borclar.sql') })
    await veriYukle(pool)
    once = await yanitlar(() => 'r')
    katalogOnce = await katalog()
    await pool.query(gocSql('0013_pano_acil.sql'))
    await pool.query(gocSql('0013_pano_acil.sql')) // idempotent
  }, 240_000)

  afterAll(async () => {
    await pool?.end()
  })

  it('YALNIZ yeni anahtarlar çıkarılınca her yanıtın metni 0012 ile harfi harfine aynıdır (dört rol, dört gün)', async () => {
    const ham = await yanitlar(() => 'r')
    const sonra = await yanitlar((c) => c.eskiSql)
    expect(sonra.size).toBe(CAGRILAR.length * ROLLER.length * GUNLER.length)
    for (const [ad, metin] of sonra) expect(metin === once.get(ad), ad).toBe(true)
    // karşılaştırma boşa dönmedi: yeni yanıt 0012'ninkinden farklıdır (pasif hesapta da anahtar vardır)
    for (const [ad, metin] of ham) expect(metin !== once.get(ad), ad).toBe(true)
  }, 120_000)

  it('imzalar, nitelikler, hibeler ve açıklamalar aynı; yalnız iki gövde değişti; yeni fonksiyon yok', async () => {
    const sonra = await katalog()
    expect(sonra.map((x) => x.imza)).toEqual(katalogOnce.map((x) => x.imza))
    for (const [i, e] of katalogOnce.entries()) {
      const { govde: eskiGovde, ...eski } = e
      const { govde: yeniGovde, ...yeni } = sonra[i]
      expect(yeni, e.imza).toEqual(eski)
      expect(yeniGovde !== eskiGovde, e.imza).toBe([PANO, TAKVIM].includes(e.imza))
    }
    for (const imza of [PANO, TAKVIM]) {
      const x = sonra.find((y) => y.imza === imza)!
      expect([x.ayar, x.definer, x.oynaklik, x.anon, x.authenticated, x.service_role], imza).toEqual([['search_path=public, pg_temp'], false, 's', false, true, true])
    }
  })

  // SON test: veritabanını 0012'ye döndürür
  it('dosya başındaki GERİ ALMA adımları veritabanını 0012 durumuna döndürür', async () => {
    const dosya = gocSql('0013_pano_acil.sql')
    const baslik = dosya.slice(0, dosya.indexOf('\ncreate or replace function'))
    expect(baslik).toMatch(/GERİ ALMA[^\n]*0012_borclar\.sql içindeki rpc_takvim ve rpc_pano_ozeti/)
    for (const g of ['0005', '0006', '0007', '0008', '0012']) expect(baslik.slice(baslik.indexOf('UYARI')), g).toContain(g)
    for (const ad of ['rpc_takvim', 'rpc_pano_ozeti']) {
      const m = gocSql('0012_borclar.sql').match(new RegExp(`^create or replace function public\\.${ad}\\([\\s\\S]*?\\$\\$;`, 'm'))
      expect(m, ad).not.toBeNull()
      await pool.query(m![0])
    }
    expect(await katalog()).toEqual(katalogOnce)
    const geri = await yanitlar(() => 'r')
    for (const [ad, metin] of geri) expect(metin === once.get(ad), ad).toBe(true)
  }, 120_000)
})
