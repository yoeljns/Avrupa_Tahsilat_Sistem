import type { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { KULLANICI, SENTETIK_VERI, SOCKET, gocSql, kullaniciOlarak, testVeritabaniKur } from './testVeritabani'

// 0011_guvenlik.sql (yerel Postgres):
//   PG_TEST_SOCKET=/var/run/postgresql npx vitest run src/lib/__tests__/guvenlik.int.test.ts
//
// Test veritabanı Supabase'in VARSAYILAN hibeleriyle başlar (her tablo ve fonksiyon
// üç API rolüne açık doğar) — göçün bunları gerçekten kapattığı ölçülür.
//
//  1) Hibeler: anon hiçbir tabloya/diziye dokunamaz; authenticated yalnız okur;
//     çağrılabilir fonksiyonlar AÇIK LİSTE ile sabittir; yeni nesneler kapalı doğar.
//  2) RLS: profili olmayan ya da pasif hesap HİÇBİR satır göremez.
//  3) Oturum sınırı (sessions_valid_after) ve muaf oturum (sessions_keep_id)
//     uygulamada ve veride geçerlidir; geçici şifreli hesap veri göremez.
//     Şifre sıfırlama işareti (password_resets): işaret yalnız, değişim başlarken
//     okunan özet hâlâ aynıysa kalkar — sıfırlamayla yarışan değişim hesabı açamaz.
//  4) Giriş denemesi sınırı atomiktir; yalnız servis rolü kullanır; hesabın bilinen
//     cihazı / adresi dışarıdan yapılan kilitleme saldırısından etkilenmez.
//  5) Gece hesabı günde yalnız bir kez alınır.
//  6) Yalnız servis rolüne açık fonksiyonlar hibe genişlese bile başka rolü reddeder.

const DB = 'tahsilat_guvenlik'
/** Kimlik sunucusunun oturum tablosunun taslağı (testlerin kullandığı sütunlarla) */
const OTURUM_TABLOSU = `create table if not exists auth.sessions (
  id uuid primary key default gen_random_uuid(), user_id uuid not null, created_at timestamptz not null default now())`
const { YONETICI, TAHSILAT, PAZ, PASIF } = KULLANICI
const PROFILSIZ = '00000000-0000-0000-0000-00000000aa05'

/** authenticated rolünün çağırabildiği fonksiyonlar — buraya eklemek bilinçli bir karardır. */
const OTURUMLU_CAGIRABILIR = [
  'fold_tr(text)',
  'is_admin()',
  'is_staff()',
  'kategori_meta()',
  'my_firm_ids()',
  'my_role()',
  'rpc_bakiye_verisi(text,boolean)',
  'rpc_firma_detay(uuid)',
  'rpc_firma_listesi(date)',
  'rpc_gecikme_dokumu(date,text,text[],uuid,date,date)',
  'rpc_gunluk_isler(date)',
  'rpc_inceleme()',
  'rpc_kategori_yonetimi()',
  'rpc_matris_ay(text,date,date,date)',
  'rpc_matris_verisi(text)',
  'rpc_oturum_profilim()',
  'rpc_pano_ozeti(date)',
  'rpc_rapor_verisi(date)',
  'rpc_saglik()',
  'rpc_sorumlu_secenekleri()',
  'rpc_taksit_kalemleri(date,uuid,date,date,text,text[],boolean,integer)',
  'rpc_takvim(text,date,date,date,text[])',
  'rpc_yedek_yonetimi()',
  'rpc_yonetim_ozeti(date)',
  'veri_tazeligi()',
]

const YALNIZ_SERVIS = [
  'rpc_giris_baslat(text,text,text,integer,integer,integer,integer,text,text)',
  'rpc_giris_bitir(bigint,boolean,text)',
  'rpc_giris_dogrula(uuid,bigint)',
  'rpc_oturumlari_kapat(uuid,uuid)',
  'rpc_sifirlama_isaretle(uuid,text)',
  'rpc_sifre_degisti(uuid,uuid,text)',
  'rpc_gece_hesabi_al(date)',
  'rpc_gece_hesabi_birak(date)',
  'oturum_gecerli(timestamp with time zone,uuid,timestamp with time zone)',
  'oturum_acilis_ani(uuid)',
  'bulk_set_installment_remaining(jsonb)',
  'rpc_sorumlu_toplu_ata(jsonb,uuid,text)',
  'rpc_gunluk_ayar_yaz(jsonb,timestamp with time zone,uuid,text)',
  'rpc_yedek_alamayanlar(text[])',
  'rpc_yedek_alicisi_cikar(text,uuid,text,text)',
  'rpc_yedek_al(date,text,integer,integer,text)',
  'rpc_yedek_verisi(text[])',
  'sorumlu_eposta_duzle(text)',
  'yalniz_servis()',
]

/** İçeride yalniz_servis() ile denetleyen fonksiyonlar ve zararsız birer çağrıları */
const IC_DENETIMLI: Array<[string, string]> = [
  ['rpc_giris_baslat(text,text,text,integer,integer,integer,integer,text,text)', `public.rpc_giris_baslat('giris', 'k-ic-denetim', '10.9.9.9')`],
  ['rpc_giris_bitir(bigint,boolean,text)', `public.rpc_giris_bitir(999999999, true)`],
  ['rpc_giris_dogrula(uuid,bigint)', `public.rpc_giris_dogrula('00000000-0000-0000-0000-00000000aa05', 999999999)`],
  ['rpc_oturumlari_kapat(uuid,uuid)', `public.rpc_oturumlari_kapat('00000000-0000-0000-0000-00000000aa05')`],
  ['rpc_sifirlama_isaretle(uuid,text)', `public.rpc_sifirlama_isaretle('00000000-0000-0000-0000-00000000aa05', 's1$ic-denetim-ic-denetim$ic-denetim')`],
  ['rpc_sifre_degisti(uuid,uuid,text)', `public.rpc_sifre_degisti('00000000-0000-0000-0000-00000000aa05')`],
  ['rpc_gece_hesabi_al(date)', `public.rpc_gece_hesabi_al(date '2031-01-01')`],
  ['rpc_gece_hesabi_birak(date)', `public.rpc_gece_hesabi_birak(date '2031-01-01')`],
  ['bulk_set_installment_remaining(jsonb)', `public.bulk_set_installment_remaining('[]'::jsonb)`],
  ['rpc_sorumlu_toplu_ata(jsonb,uuid,text)', `public.rpc_sorumlu_toplu_ata('[{"firm_id": "00000000-0000-0000-0000-0000000fffff", "email": "yok@t.local"}]'::jsonb, null, null)`],
  ['rpc_gunluk_ayar_yaz(jsonb,timestamp with time zone,uuid,text)', `public.rpc_gunluk_ayar_yaz('{}'::jsonb, null, null, null)`],
  ['rpc_yedek_alamayanlar(text[])', `public.rpc_yedek_alamayanlar('{}')`],
  ['rpc_yedek_alicisi_cikar(text,uuid,text,text)', `public.rpc_yedek_alicisi_cikar('yok@t.local', null, null, null)`],
  ['rpc_yedek_al(date,text,integer,integer,text)', `public.rpc_yedek_al(date '2031-01-01', '12:00')`],
  ['rpc_yedek_verisi(text[])', `public.rpc_yedek_verisi('{}')`],
  ['yalniz_servis()', `public.yalniz_servis()`],
]

interface FonksiyonSatiri {
  imza: string
  definer: boolean
  anon: boolean
  oturumlu: boolean
  servis: boolean
  ayar: string[] | null
}

describe.skipIf(!SOCKET)('0011: güvenlik sıkılaştırması', () => {
  let pool: Pool

  const tek = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows[0] as T
  const sayi = async (uid: string | null, tablo: string, ek: Record<string, unknown> = {}) =>
    (await kullaniciOlarak<{ n: number }>(pool, uid, `select count(*)::int as n from public.${tablo}`, [], ek))[0].n
  const profil = async (uid: string, ek: Record<string, unknown> = {}) =>
    (await kullaniciOlarak<{ p: Record<string, unknown> | null }>(pool, uid, 'select public.rpc_oturum_profilim() as p', [], ek))[0].p
  const fonksiyonlar = async () =>
    (
      await pool.query<FonksiyonSatiri>(`
        select p.oid::regprocedure::text as imza, p.prosecdef as definer,
               has_function_privilege('anon', p.oid, 'execute') as anon,
               has_function_privilege('authenticated', p.oid, 'execute') as oturumlu,
               has_function_privilege('service_role', p.oid, 'execute') as servis,
               p.proconfig as ayar
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and not exists (select 1 from pg_depend d
                          where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e')
        order by 1`)
    ).rows
  /** authenticated rolünün okuyabildiği tablo ve görünümler */
  const okunabilirler = async () =>
    (
      await pool.query<{ ad: string }>(`
        select c.relname as ad from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind in ('r', 'v')
          and has_table_privilege('authenticated', c.oid, 'select')
        order by 1`)
    ).rows.map((r) => r.ad)

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB)
    await pool.query(SENTETIK_VERI)
    await pool.query(`insert into auth.users (id, email) values ($1, 'profilsiz@t.local')`, [PROFILSIZ])
    await pool.query(`insert into public.excluded_firm_codes (code_norm) values ('54 Ç03') on conflict do nothing`)
    await pool.query(`insert into public.app_settings (key, value) values ('deneme_ayari', '"x"'::jsonb) on conflict (key) do nothing`)
  }, 120_000)

  afterAll(async () => {
    await pool?.end()
  })

  // -------------------------------------------------------------------------
  // 1) Göç ve hibeler
  // -------------------------------------------------------------------------
  it('göç iki kez çalışır', async () => {
    await pool.query(gocSql('0011_guvenlik.sql'))
    await pool.query(gocSql('0011_guvenlik.sql'))
  })

  it('anon hiçbir tablo, görünüm ve diziye dokunamaz', async () => {
    const t = await pool.query(
      `select table_name, privilege_type from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon'`,
    )
    expect(t.rows).toEqual([])
    const d = await pool.query(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'S'
        and (has_sequence_privilege('anon', c.oid, 'usage') or has_sequence_privilege('anon', c.oid, 'select')
          or has_sequence_privilege('authenticated', c.oid, 'usage') or has_sequence_privilege('authenticated', c.oid, 'select')
          or has_sequence_privilege('authenticated', c.oid, 'update'))`)
    expect(d.rows).toEqual([])
  })

  it('authenticated yalnız OKUR; deneme ve işaret tablolarını okuyamaz', async () => {
    const t = await pool.query<{ table_name: string; privilege_type: string }>(
      `select table_name, privilege_type from information_schema.role_table_grants where table_schema = 'public' and grantee = 'authenticated'`,
    )
    expect(t.rows.length).toBeGreaterThan(15)
    expect(t.rows.filter((r) => r.privilege_type !== 'SELECT')).toEqual([])
    const okunan = await okunabilirler()
    expect(okunan).not.toContain('login_attempts')
    expect(okunan).not.toContain('password_resets')
    expect(okunan).not.toContain('firm_recalc_marks')
    for (const ad of ['profiles', 'firms', 'invoices', 'installments', 'payments', 'allocations', 'app_settings', 'audit_log', 'sale_categories', 'v_current_run']) {
      expect(okunan, ad).toContain(ad)
    }
  })

  it('her tabloda RLS açık', async () => {
    const r = await pool.query(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`)
    expect(r.rows).toEqual([])
  })

  it('fonksiyonlar: anon yalnız sağlık yoklamasını çağırabilir; authenticated listesi sabit', async () => {
    const f = await fonksiyonlar()
    expect(f.filter((x) => x.anon).map((x) => x.imza)).toEqual(['rpc_saglik()'])
    expect(f.filter((x) => x.oturumlu).map((x) => x.imza).sort()).toEqual([...OTURUMLU_CAGIRABILIR].sort())
    for (const imza of YALNIZ_SERVIS) {
      const x = f.find((y) => y.imza === imza)
      expect(x, imza).toBeDefined()
      expect([x!.anon, x!.oturumlu, x!.servis], imza).toEqual([false, false, true])
    }
    // authenticated'a açık her fonksiyonu servis rolü de çağırabilir
    expect(f.filter((x) => x.oturumlu && !x.servis).map((x) => x.imza)).toEqual([])
  })

  it('her fonksiyonun search_path’i sabit ve pg_temp en sonda (fold_tr hariç: gövdesi şema nitelikli)', async () => {
    const f = await fonksiyonlar()
    const sabitsiz = f.filter((x) => !(x.ayar ?? []).some((a) => /^search_path=.*pg_temp$/.test(a))).map((x) => x.imza)
    expect(sabitsiz).toEqual(['fold_tr(text)'])
    const govde = await tek<{ g: string }>(`select prosrc as g from pg_proc where oid = 'public.fold_tr(text)'::regprocedure`)
    expect(govde.g).toContain('pg_catalog.upper(pg_catalog.translate(')
    // hâlâ sorguya gömülür (satır başına fonksiyon çağrısı olmaz)
    const plan = await pool.query(`explain (verbose, costs off) select public.fold_tr(turu_raw) from public.invoices`)
    expect(plan.rows.map((r) => r['QUERY PLAN']).join('\n')).not.toContain('fold_tr')
    expect((await tek<{ v: string }>(`select public.fold_tr('çığ İş ü') as v`)).v).toBe('CIG IS U')
  })

  it('yeni oluşturulan tablo ve fonksiyon API rollerine KAPALI doğar (servis rolü hariç)', async () => {
    await pool.query(`create table public.zz_yeni (id int); create function public.zz_yeni_fn() returns int language sql as 'select 1'`)
    try {
      const r = await tek<Record<string, boolean>>(`
        select has_table_privilege('anon', 'public.zz_yeni', 'select') as a_t,
               has_table_privilege('authenticated', 'public.zz_yeni', 'select') as o_t,
               has_table_privilege('service_role', 'public.zz_yeni', 'select') as s_t,
               has_function_privilege('anon', 'public.zz_yeni_fn()', 'execute') as a_f,
               has_function_privilege('authenticated', 'public.zz_yeni_fn()', 'execute') as o_f,
               has_function_privilege('service_role', 'public.zz_yeni_fn()', 'execute') as s_f`)
      expect(r).toEqual({ a_t: false, o_t: false, s_t: true, a_f: false, o_f: false, s_f: true })
    } finally {
      await pool.query(`drop function public.zz_yeni_fn(); drop table public.zz_yeni`)
    }
  })

  // -------------------------------------------------------------------------
  // 2) RLS
  // -------------------------------------------------------------------------
  it('anonim: her tablo ve görünümde "permission denied"; yardımcı fonksiyonlar da kapalı', async () => {
    const hepsi = await pool.query<{ ad: string }>(`
      select c.relname as ad from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'v') order by 1`)
    expect(hepsi.rows.length).toBeGreaterThan(15)
    for (const { ad } of hepsi.rows) {
      await expect(kullaniciOlarak(pool, null, `select 1 from public.${ad} limit 1`), ad).rejects.toThrow(/permission denied/)
    }
    for (const cagri of ['public.my_role()', 'public.is_staff()', 'public.is_admin()', 'public.rpc_oturum_profilim()', 'public.veri_tazeligi()', `public.fold_tr('a')`]) {
      await expect(kullaniciOlarak(pool, null, `select ${cagri}`), cagri).rejects.toThrow(/permission denied/)
    }
    await expect(kullaniciOlarak(pool, null, 'select * from public.my_firm_ids()')).rejects.toThrow(/permission denied/)
    expect((await kullaniciOlarak<{ v: boolean }>(pool, null, 'select public.rpc_saglik() as v'))[0].v).toBe(true)
  })

  it('profili olmayan ve pasif hesap: okunabilen HİÇBİR tablo/görünümde satır yok', async () => {
    const okunan = await okunabilirler()
    for (const uid of [PROFILSIZ, PASIF]) {
      for (const ad of okunan) {
        const r = await kullaniciOlarak<Record<string, unknown>>(pool, uid, `select * from public.${ad} limit 5`)
        // v_current_run tek satırlık bir görünümdür: satır gelse bile içi boş olmalı
        const dolu = r.filter((satir) => Object.values(satir).some((v) => v !== null))
        expect(dolu, `${uid} ${ad}`).toEqual([])
      }
      expect(await profil(uid)).toBeNull()
      const y = (await kullaniciOlarak<{ rol: string | null; staff: boolean; admin: boolean; taze: unknown; firma: number }>(
        pool,
        uid,
        `select public.my_role() as rol, public.is_staff() as staff, public.is_admin() as admin,
                public.veri_tazeligi() as taze, (select count(*)::int from public.my_firm_ids()) as firma`,
      ))[0]
      expect(y).toEqual({ rol: null, staff: false, admin: false, taze: null, firma: 0 })
    }
  })

  it('aktif roller: pazarlamacı yalnız kendi profilini ve firmalarını, yönetici hepsini görür', async () => {
    expect(await sayi(PAZ, 'profiles')).toBe(1)
    expect(await sayi(TAHSILAT, 'profiles')).toBe(1)
    expect(await sayi(YONETICI, 'profiles')).toBe(4)
    expect(await sayi(PAZ, 'firms')).toBe(10)
    expect(await sayi(YONETICI, 'firms')).toBe(60)
    // ortak başvuru tabloları her aktif role açık
    for (const ad of ['app_settings', 'excluded_firm_codes', 'sale_categories']) {
      const n = await sayi(YONETICI, ad)
      expect(n, ad).toBeGreaterThan(0)
      expect(await sayi(PAZ, ad), ad).toBe(n)
    }
    const taze = (await kullaniciOlarak<{ v: Record<string, unknown> | null }>(pool, PAZ, 'select public.veri_tazeligi() as v'))[0].v
    expect(taze).not.toBeNull()
    expect(Object.keys(taze!).sort()).toEqual(['son_hesap', 'son_irsaliye_tarihi', 'son_irsaliye_yukleme', 'son_odeme_tarihi', 'son_odeme_yukleme'])
  })

  it('en yetkili kullanıcı bile oturum jetonuyla YAZAMAZ (rol yükseltme dahil)', async () => {
    const denemeler: Array<[string, string, unknown[]]> = [
      [PAZ, `update public.profiles set role = 'yonetici' where id = $1`, [PAZ]],
      [PAZ, `update public.profiles set must_change_password = false, sessions_valid_after = null, sessions_keep_id = null, sessions_created_after = null where id = $1`, [PAZ]],
      [YONETICI, `insert into public.firms (code_norm, code_raw, name) values ('X 1', 'X 1', 'X')`, []],
      [YONETICI, `update public.installments set remaining_eur_cents = 0`, []],
      [YONETICI, `delete from public.audit_log`, []],
      [YONETICI, `truncate public.payments`, []],
      [YONETICI, `insert into public.app_settings (key, value) values ('setup_completed', 'false'::jsonb)`, []],
      [YONETICI, `select * from public.login_attempts`, []],
      [YONETICI, `select * from public.firm_recalc_marks`, []],
    ]
    for (const [uid, sql, p] of denemeler) {
      await expect(kullaniciOlarak(pool, uid, sql, p), sql).rejects.toThrow(/permission denied/)
    }
    for (const cagri of [
      `public.rpc_giris_baslat('giris', 'k', '1.1.1.1')`,
      `public.rpc_giris_bitir(1, true)`,
      `public.rpc_oturumlari_kapat('${PAZ}')`,
      `public.rpc_gece_hesabi_al(current_date)`,
      `public.rpc_gece_hesabi_birak(current_date)`,
      `public.oturum_gecerli(now(), null, null)`,
      `public.oturum_acilis_ani('${PAZ}')`,
      `public.rpc_giris_dogrula('${PAZ}', 1)`,
      `public.rpc_sifre_degisti('${PAZ}')`,
      `public.rpc_sifirlama_isaretle('${PAZ}', 's1$' || repeat('a', 30))`,
      `public.yalniz_servis()`,
      `public.bulk_set_installment_remaining('[]'::jsonb)`,
    ]) {
      await expect(kullaniciOlarak(pool, YONETICI, `select ${cagri}`), cagri).rejects.toThrow(/permission denied/)
    }
  })

  it('servis rolü tazelik bilgisini alır (profil şartı yalnız kullanıcı jetonuna)', async () => {
    const c = await pool.connect()
    try {
      await c.query('begin')
      await c.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`)
      await c.query('set local role service_role')
      const r = await c.query('select public.veri_tazeligi() as v, public.rpc_saglik() as s')
      expect(r.rows[0].v).not.toBeNull()
      expect(r.rows[0].s).toBe(true)
    } finally {
      await c.query('rollback').catch(() => undefined)
      c.release()
    }
  })

  // -------------------------------------------------------------------------
  // 3) Oturum profili ve oturum sınırı
  // -------------------------------------------------------------------------
  it('rpc_oturum_profilim: eski alanlar aynen + mustChangePassword', async () => {
    expect(await profil(PAZ)).toEqual({ userId: PAZ, email: 'paz@t.local', fullName: 'Pazarlamacı', role: 'pazarlamaci', mustChangePassword: false })
    await pool.query(`update public.profiles set must_change_password = true where id = $1`, [PAZ])
    try {
      // profil okunur (uygulama şifre değiştirme sayfasını gösterebilsin) …
      expect((await profil(PAZ))!.mustChangePassword).toBe(true)
      // … ama geçici şifre değişene kadar VERİ katmanında hiçbir satır görünmez
      for (const ad of await okunabilirler()) {
        const r = await kullaniciOlarak<Record<string, unknown>>(pool, PAZ, `select * from public.${ad} limit 5`)
        expect(r.filter((satir) => Object.values(satir).some((v) => v !== null)), ad).toEqual([])
      }
      const y = (await kullaniciOlarak<{ rol: string | null; staff: boolean; taze: unknown; firma: number }>(
        pool,
        PAZ,
        `select public.my_role() as rol, public.is_staff() as staff, public.veri_tazeligi() as taze,
                (select count(*)::int from public.my_firm_ids()) as firma`,
      ))[0]
      expect(y).toEqual({ rol: null, staff: false, taze: null, firma: 0 })
      // başka kullanıcı etkilenmez
      expect(await sayi(YONETICI, 'firms')).toBe(60)
    } finally {
      await pool.query(`update public.profiles set must_change_password = false where id = $1`, [PAZ])
    }
    expect(await sayi(PAZ, 'firms')).toBe(10)
  })

  it('sessions_valid_after: sınırdan ÖNCE verilmiş jeton uygulamada ve veride geçersiz', async () => {
    const T = 1_900_000_000
    // sınır saniyenin ortasında olsa da karşılaştırma tam saniyeyle yapılır
    await pool.query(`update public.profiles set sessions_valid_after = to_timestamp($1::numeric) where id = $2`, ['1900000000.6', PAZ])
    try {
      for (const [iddia, gecerli] of [
        [{ iat: T - 1 }, false],
        [{ iat: T - 86_400 }, false],
        [{}, false], // iat yok
        [{ iat: 'dun' }, false],
        [{ iat: null }, false],
        [{ iat: T }, true], // aynı saniye
        [{ iat: T + 1 }, true],
        [{ iat: T + 0.5 }, true],
        [{ iat: T + 86_400 }, true],
      ] as Array<[Record<string, unknown>, boolean]>) {
        const p = await profil(PAZ, iddia)
        expect(p !== null, JSON.stringify(iddia)).toBe(gecerli)
        expect(await sayi(PAZ, 'firms', iddia), JSON.stringify(iddia)).toBe(gecerli ? 10 : 0)
        expect(await sayi(PAZ, 'profiles', iddia), JSON.stringify(iddia)).toBe(gecerli ? 1 : 0)
        expect(await sayi(PAZ, 'app_settings', iddia) > 0, JSON.stringify(iddia)).toBe(gecerli)
      }
      // başka kullanıcı etkilenmez
      expect(await profil(TAHSILAT, { iat: 1 })).not.toBeNull()
    } finally {
      await pool.query(`update public.profiles set sessions_valid_after = null where id = $1`, [PAZ])
    }
    // sınır yokken iat aranmaz
    expect(await profil(PAZ)).not.toBeNull()
    expect(await sayi(PAZ, 'firms', { iat: 1 })).toBe(10)
  })

  it('sessions_keep_id: muaf oturumun jetonu sınırdan önce verilmiş olsa da geçerli; başka hiçbir jeton değil', async () => {
    const T = 1_900_000_000
    const KORU = '11111111-2222-4333-8444-555555555555'
    const BASKA = '99999999-2222-4333-8444-555555555555'
    await pool.query(`update public.profiles set sessions_valid_after = to_timestamp($1), sessions_keep_id = $2 where id = $3`, [T, KORU, PAZ])
    try {
      for (const [iddia, gecerli] of [
        [{ iat: T - 500, session_id: KORU }, true],
        [{ iat: T - 500, session_id: KORU.toUpperCase() }, true],
        [{ session_id: KORU }, true], // iat yok ama oturum muaf
        [{ iat: T - 500, session_id: BASKA }, false],
        [{ iat: T - 500 }, false], // session_id yok
        [{ iat: T - 500, session_id: null }, false],
        [{ iat: T - 500, session_id: '' }, false],
        [{ iat: T - 500, session_id: 'uuid-degil' }, false],
        [{ iat: T + 5, session_id: BASKA }, true], // sınırdan sonra verilmiş her oturum geçerli
      ] as Array<[Record<string, unknown>, boolean]>) {
        expect((await profil(PAZ, iddia)) !== null, JSON.stringify(iddia)).toBe(gecerli)
        expect(await sayi(PAZ, 'firms', iddia), JSON.stringify(iddia)).toBe(gecerli ? 10 : 0)
        expect(await sayi(PAZ, 'profiles', iddia), JSON.stringify(iddia)).toBe(gecerli ? 1 : 0)
      }
      // muafiyet yalnız o kullanıcının profilinde geçerlidir: aynı oturum kimliğini taşıyan
      // BAŞKA kullanıcının jetonu, kendi sınırından kurtulamaz
      await pool.query(`update public.profiles set sessions_valid_after = to_timestamp($1) where id = $2`, [T, TAHSILAT])
      expect(await profil(TAHSILAT, { iat: T - 500, session_id: KORU })).toBeNull()
      // muafiyet kalkınca jeton yine geçersiz
      await pool.query(`update public.profiles set sessions_keep_id = null where id = $1`, [PAZ])
      expect(await profil(PAZ, { iat: T - 500, session_id: KORU })).toBeNull()
    } finally {
      await pool.query(`update public.profiles set sessions_valid_after = null, sessions_keep_id = null, sessions_created_after = null`)
    }
  })

  it('oturum_gecerli hiçbir zaman NULL dönmez (jeton yokken de)', async () => {
    const r = await tek<{ a: boolean; b: boolean; c: boolean; d: boolean; e: boolean; f: boolean }>(`
      select public.oturum_gecerli(null, null, null) as a,
             public.oturum_gecerli(now(), null, null) as b,
             public.oturum_gecerli(now(), gen_random_uuid(), null) as c,
             public.oturum_gecerli(null, gen_random_uuid(), null) as d,
             public.oturum_gecerli(null, null, now()) as e,
             public.oturum_gecerli(null, gen_random_uuid(), now()) as f`)
    expect(r).toEqual({ a: true, b: false, c: false, d: true, e: false, f: false })
    const c = await pool.connect()
    try {
      await c.query('begin')
      for (const [iddialar, beklenen] of [
        ['{}', false],
        ['{"session_id":null,"iat":null}', false],
        ['{"session_id":"11111111-2222-4333-8444-555555555555"}', true],
        ['{"iat":4102444800}', true],
      ] as Array<[string, boolean]>) {
        await c.query(`select set_config('request.jwt.claims', $1, true)`, [iddialar])
        const x = await c.query(`select public.oturum_gecerli(to_timestamp(1900000000), '11111111-2222-4333-8444-555555555555', null) as v`)
        expect(x.rows[0].v, iddialar).toBe(beklenen)
        // açılış sınırı varken (oturum tablosu yok / kayıt yok): yalnız MUAF oturum geçerli — sonuç yine NULL değil
        const y = await c.query(`select public.oturum_gecerli(null, '11111111-2222-4333-8444-555555555555', now()) as v`)
        expect(y.rows[0].v, iddialar).toBe(iddialar.includes('11111111-2222-4333-8444-555555555555'))
      }
    } finally {
      await c.query('rollback').catch(() => undefined)
      c.release()
    }
  })

  it('rpc_oturumlari_kapat: içinde bulunulan saniye dahil bütün jetonlar geçersiz, oturum satırları silinir', async () => {
    await pool.query(OTURUM_TABLOSU)
    await pool.query(`insert into auth.sessions (user_id) values ($1), ($1), ($2)`, [PAZ, TAHSILAT])
    try {
      const simdi = Math.floor(Date.now() / 1000)
      const r = await tek<{ n: number }>(`select public.rpc_oturumlari_kapat($1) as n`, [PAZ])
      expect(r.n).toBe(2)
      const kalan = await pool.query(`select user_id from auth.sessions`)
      expect(kalan.rows.map((x) => x.user_id)).toEqual([TAHSILAT])
      expect(await profil(PAZ, { iat: simdi - 5 })).toBeNull()
      expect(await profil(PAZ, { iat: simdi })).toBeNull()
      expect(await sayi(PAZ, 'firms', { iat: simdi })).toBe(0)
      // yeniden giriş (sonraki saniyelerde verilen jeton) geçerli
      expect(await profil(PAZ, { iat: simdi + 3 })).not.toBeNull()
      expect(await profil(TAHSILAT, { iat: simdi - 5 })).not.toBeNull()
      // olmayan kullanıcı / null: hata yok
      expect((await tek<{ n: number }>(`select public.rpc_oturumlari_kapat(null) as n`)).n).toBe(0)
      expect((await tek<{ n: number }>(`select public.rpc_oturumlari_kapat($1) as n`, [PROFILSIZ])).n).toBe(0)
    } finally {
      await pool.query(`update public.profiles set sessions_valid_after = null, sessions_keep_id = null, sessions_created_after = null`)
      await pool.query(`drop table auth.sessions`)
    }
    // auth.sessions yokken (yerel taslak) de çalışır
    expect((await tek<{ n: number }>(`select public.rpc_oturumlari_kapat($1) as n`, [PAZ])).n).toBe(0)
    await pool.query(`update public.profiles set sessions_valid_after = null, sessions_keep_id = null, sessions_created_after = null`)
  })

  it('rpc_oturumlari_kapat(p_koru): yalnız o oturum açık kalır; sonraki tam kapatma muafiyeti de kaldırır', async () => {
    await pool.query(OTURUM_TABLOSU)
    const ids = (
      await pool.query<{ id: string }>(`insert into auth.sessions (user_id) values ($1), ($1), ($1), ($2) returning id`, [PAZ, TAHSILAT])
    ).rows.map((x) => x.id)
    const [koru, diger] = ids
    try {
      const simdi = Math.floor(Date.now() / 1000)
      expect((await tek<{ n: number }>(`select public.rpc_oturumlari_kapat($1, $2) as n`, [PAZ, koru])).n).toBe(2)
      const kalan = await pool.query<{ id: string; user_id: string }>(`select id, user_id from auth.sessions order by user_id, id`)
      expect(kalan.rows.map((x) => `${x.user_id}:${x.id}`).sort()).toEqual([`${PAZ}:${koru}`, `${TAHSILAT}:${ids[3]}`].sort())
      const p = await tek<{ k: string; s: Date }>(`select sessions_keep_id as k, sessions_valid_after as s from public.profiles where id = $1`, [PAZ])
      expect(p.k).toBe(koru)
      expect(p.s.getTime()).toBeGreaterThan(Date.now())
      // şifreyi değiştiren cihaz (eski jetonuyla) sürer; diğer cihazların jetonları hemen geçersiz
      expect(await profil(PAZ, { iat: simdi - 600, session_id: koru })).not.toBeNull()
      expect(await sayi(PAZ, 'firms', { iat: simdi - 600, session_id: koru })).toBe(10)
      expect(await profil(PAZ, { iat: simdi, session_id: diger })).toBeNull()
      expect(await sayi(PAZ, 'firms', { iat: simdi, session_id: diger })).toBe(0)
      expect(await profil(PAZ, { iat: simdi })).toBeNull()
      // sonradan yeni bir cihazdan giriş geçerli
      expect(await profil(PAZ, { iat: simdi + 3, session_id: diger })).not.toBeNull()

      // tam kapatma (şifre sıfırlama / çıkış): muaf oturum da kapanır
      expect((await tek<{ n: number }>(`select public.rpc_oturumlari_kapat($1) as n`, [PAZ])).n).toBe(1)
      expect((await tek<{ k: string | null }>(`select sessions_keep_id as k from public.profiles where id = $1`, [PAZ])).k).toBeNull()
      expect(await profil(PAZ, { iat: simdi - 600, session_id: koru })).toBeNull()
      expect((await pool.query(`select 1 from auth.sessions where user_id = $1`, [PAZ])).rowCount).toBe(0)
      // başka kullanıcının oturum kimliği verilse bile yalnız HEDEF kullanıcının oturumları silinir
      expect((await tek<{ n: number }>(`select public.rpc_oturumlari_kapat($1, $2) as n`, [PAZ, ids[3]])).n).toBe(0)
      expect((await pool.query(`select 1 from auth.sessions where user_id = $1`, [TAHSILAT])).rowCount).toBe(1)
      // ...ve başkasının oturumu muafiyet olarak YAZILMAZ
      expect((await tek<{ k: string | null }>(`select sessions_keep_id as k from public.profiles where id = $1`, [PAZ])).k).toBeNull()
    } finally {
      await pool.query(`update public.profiles set sessions_valid_after = null, sessions_keep_id = null, sessions_created_after = null`)
      await pool.query(`drop table auth.sessions`)
    }
  })

  it('kapatılmış oturum sonradan "korunamaz": tümünü kapat → ardından gelen "bunu koru" çağrısı muafiyet vermez', async () => {
    await pool.query(OTURUM_TABLOSU)
    const [s1, s2] = (await pool.query<{ id: string }>(`insert into auth.sessions (user_id) values ($1), ($1) returning id`, [PAZ])).rows.map((x) => x.id)
    try {
      const simdi = Math.floor(Date.now() / 1000)
      // Yarış: yönetici şifreyi sıfırlıyor (tümünü kapat) — aynı anda kullanıcının kendi şifre
      // değişimi "bu oturumu koru" diyor ama çağrısı SONRA ulaşıyor.
      expect((await tek<{ n: number }>(`select public.rpc_oturumlari_kapat($1) as n`, [PAZ])).n).toBe(2)
      expect((await tek<{ n: number }>(`select public.rpc_oturumlari_kapat($1, $2) as n`, [PAZ, s1])).n).toBe(0)
      expect((await tek<{ k: string | null }>(`select sessions_keep_id as k from public.profiles where id = $1`, [PAZ])).k).toBeNull()
      expect(await profil(PAZ, { iat: simdi - 60, session_id: s1 })).toBeNull()
      expect(await sayi(PAZ, 'firms', { iat: simdi - 60, session_id: s1 })).toBe(0)
      expect(await profil(PAZ, { iat: simdi - 60, session_id: s2 })).toBeNull()
      // hiç var olmamış bir oturum kimliği de muafiyet sağlamaz
      await pool.query(`insert into auth.sessions (id, user_id) values ($1, $2)`, [s2, PAZ])
      expect((await tek<{ n: number }>(`select public.rpc_oturumlari_kapat($1, $2) as n`, [PAZ, '00000000-0000-4000-8000-00000000dead'])).n).toBe(1)
      expect((await tek<{ k: string | null }>(`select sessions_keep_id as k from public.profiles where id = $1`, [PAZ])).k).toBeNull()
    } finally {
      await pool.query(`update public.profiles set sessions_valid_after = null, sessions_keep_id = null, sessions_created_after = null`)
      await pool.query(`drop table auth.sessions`)
    }
    // auth.sessions yokken doğrulanamaz → muafiyet verilmez (güvenli taraf)
    await pool.query(`select public.rpc_oturumlari_kapat($1, $2)`, [PAZ, s1])
    expect((await tek<{ k: string | null }>(`select sessions_keep_id as k from public.profiles where id = $1`, [PAZ])).k).toBeNull()
    await pool.query(`update public.profiles set sessions_valid_after = null, sessions_keep_id = null, sessions_created_after = null`)
  })

  it('aynı kullanıcı için eşzamanlı kapatma çağrıları sıraya girer (kilitlenme / hata yok)', async () => {
    await pool.query(OTURUM_TABLOSU)
    try {
      for (let tur = 0; tur < 5; tur++) {
        const ids = (await pool.query<{ id: string }>(`insert into auth.sessions (user_id) select $1 from generate_series(1, 12) returning id`, [PAZ])).rows.map((x) => x.id)
        const sonuc = await Promise.allSettled([
          pool.query(`select public.rpc_oturumlari_kapat($1)`, [PAZ]),
          pool.query(`select public.rpc_oturumlari_kapat($1, $2)`, [PAZ, ids[0]]),
          pool.query(`select public.rpc_oturumlari_kapat($1, $2)`, [PAZ, ids[5]]),
          pool.query(`select public.rpc_oturumlari_kapat($1)`, [PAZ]),
          pool.query(`select public.rpc_oturumlari_kapat($1, $2)`, [PAZ, ids[11]]),
        ])
        expect(sonuc.filter((x) => x.status === 'rejected')).toEqual([])
        // Son durum tutarlı: ya hiç oturum kalmadı ve muafiyet yok, ya da kalan TEK oturum muaf olandır
        const kalan = (await pool.query<{ id: string }>(`select id from auth.sessions where user_id = $1`, [PAZ])).rows.map((x) => x.id)
        const k = (await tek<{ k: string | null }>(`select sessions_keep_id as k from public.profiles where id = $1`, [PAZ])).k
        expect(kalan.length).toBeLessThanOrEqual(1)
        expect(k).toBe(kalan[0] ?? null)
        await pool.query(`delete from auth.sessions where user_id = $1`, [PAZ])
      }
    } finally {
      await pool.query(`update public.profiles set sessions_valid_after = null, sessions_keep_id = null, sessions_created_after = null`)
      await pool.query(`drop table auth.sessions`)
    }
  })

  // --- Şifre sıfırlama işareti ---
  const OZET_1 = 's1$' + 'a'.repeat(22) + '$' + 'b'.repeat(43)
  const OZET_2 = 's1$' + 'c'.repeat(22) + '$' + 'd'.repeat(43)
  const isaretDurumu = async (uid: string) =>
    tek<{ m: boolean; h: string | null }>(
      `select p.must_change_password as m, r.secret_hash as h from public.profiles p left join public.password_resets r on r.user_id = p.id where p.id = $1`,
      [uid],
    )
  /**
   * Kimlik sunucusunda `saniye` sn sonra (eksi: önce) AÇILMIŞ bir oturum kaydı. Varsayılan
   * 11 sn: şifre değişiminden sonraki açılış sınırının (10 sn) ötesinde — "yeniden giriş".
   */
  const yeniOturum = async (uid: string, saniye = 11) =>
    (await tek<{ id: string }>(`insert into auth.sessions (user_id, created_at) values ($1, now() + make_interval(secs => $2)) returning id`, [uid, saniye])).id
  const degisti = async (uid: string | null, koru: string | null, ozet: string | null) =>
    (await tek<{ r: { kapanan: number; acik: boolean; isaret_kalkti: boolean } }>(`select public.rpc_sifre_degisti($1, $2, $3) as r`, [uid, koru, ozet])).r
  const isaretTemizle = async () => {
    await pool.query(`delete from public.password_resets`)
    await pool.query(`update public.profiles set must_change_password = false, sessions_valid_after = null, sessions_keep_id = null, sessions_created_after = null where id = $1`, [PAZ])
  }

  it('sıfırlama işareti: hesap işaretlenir ve özet yazılır; yenisi eskisinin yerine geçer; tablo API rollerine kapalı', async () => {
    try {
      expect((await tek<{ r: boolean }>(`select public.rpc_sifirlama_isaretle($1, $2) as r`, [PAZ, OZET_1])).r).toBe(true)
      expect(await isaretDurumu(PAZ)).toEqual({ m: true, h: OZET_1 })
      // işaretli hesap veri göremez; uygulama "şifre değiştirmeli" bilgisini alır
      expect(await sayi(PAZ, 'firms')).toBe(0)
      expect((await profil(PAZ))?.mustChangePassword).toBe(true)
      // yenisi eskisinin yerine geçer (tek satır)
      await pool.query(`select public.rpc_sifirlama_isaretle($1, $2)`, [PAZ, OZET_2])
      expect((await pool.query(`select secret_hash from public.password_resets where user_id = $1`, [PAZ])).rows).toEqual([{ secret_hash: OZET_2 }])
      // profili olmayan kimlik: false, satır yazılmaz
      expect((await tek<{ r: boolean }>(`select public.rpc_sifirlama_isaretle($1, $2) as r`, [PROFILSIZ, OZET_1])).r).toBe(false)
      expect((await pool.query(`select 1 from public.password_resets where user_id = $1`, [PROFILSIZ])).rowCount).toBe(0)
      // eksik / kısa özet: hata, hiçbir şey yazılmaz
      await expect(pool.query(`select public.rpc_sifirlama_isaretle($1, null)`, [TAHSILAT])).rejects.toThrow(/Sıfırlama işareti eksik/)
      await expect(pool.query(`select public.rpc_sifirlama_isaretle($1, 'kisa')`, [TAHSILAT])).rejects.toThrow(/Sıfırlama işareti eksik/)
      await expect(pool.query(`select public.rpc_sifirlama_isaretle(null, $1)`, [OZET_1])).rejects.toThrow(/Sıfırlama işareti eksik/)
      expect(await isaretDurumu(TAHSILAT)).toEqual({ m: false, h: null })
      // özet hiçbir API rolünce okunamaz, yazılamaz (en yetkili kullanıcı dahil)
      for (const uid of [null, PAZ, YONETICI]) {
        await expect(kullaniciOlarak(pool, uid, `select * from public.password_resets`), String(uid)).rejects.toThrow(/permission denied/)
        await expect(kullaniciOlarak(pool, uid, `delete from public.password_resets`), String(uid)).rejects.toThrow(/permission denied/)
        await expect(
          kullaniciOlarak(pool, uid, `insert into public.password_resets (user_id, secret_hash) values ($1, $2)`, [TAHSILAT, OZET_1]),
          String(uid),
        ).rejects.toThrow(/permission denied/)
      }
      const rls = await tek<{ r: boolean; n: number }>(
        `select c.relrowsecurity as r, (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'password_resets') as n
         from pg_class c where c.oid = 'public.password_resets'::regclass`,
      )
      expect(rls).toEqual({ r: true, n: 0 })
    } finally {
      await isaretTemizle()
    }
  })

  it('rpc_sifre_degisti: işaret yalnız değişim başlarken okunan özet hâlâ aynıysa kalkar (karşılaştır-ve-değiştir)', async () => {
    await pool.query(OTURUM_TABLOSU)
    try {
      // a) işaret satırı yok, özet yok (olağan değişim / eski "şifre değiştirmeli" hesap): kalkar
      await pool.query(`update public.profiles set must_change_password = true where id = $1`, [PAZ])
      expect((await degisti(PAZ, null, null)).isaret_kalkti).toBe(true)
      expect(await isaretDurumu(PAZ)).toEqual({ m: false, h: null })
      // b) işaret var, aynı özet (kullanıcı geçici şifreyle değiştirdi): kalkar, satır silinir
      await pool.query(`select public.rpc_sifirlama_isaretle($1, $2)`, [PAZ, OZET_1])
      expect((await degisti(PAZ, null, OZET_1)).isaret_kalkti).toBe(true)
      expect(await isaretDurumu(PAZ)).toEqual({ m: false, h: null })
      // (yeniden giriş: açılış sınırından sonra açılmış oturum)
      expect(await sayi(PAZ, 'firms', { iat: Math.floor(Date.now() / 1000) + 12, session_id: await yeniOturum(PAZ) })).toBe(10)
      // c) değişim sıfırlamadan ÖNCE başlamış (özet okunduğunda işaret yoktu), sıfırlama araya girmiş: KALKMAZ
      await pool.query(`select public.rpc_sifirlama_isaretle($1, $2)`, [PAZ, OZET_1])
      expect((await degisti(PAZ, null, null)).isaret_kalkti).toBe(false)
      expect(await isaretDurumu(PAZ)).toEqual({ m: true, h: OZET_1 })
      expect(await sayi(PAZ, 'firms', { iat: Math.floor(Date.now() / 1000) + 12, session_id: await yeniOturum(PAZ) })).toBe(0)
      // d) arada YENİDEN sıfırlanmış (özet değişmiş): KALKMAZ; yeni işaret aynen durur
      await pool.query(`select public.rpc_sifirlama_isaretle($1, $2)`, [PAZ, OZET_2])
      expect((await degisti(PAZ, null, OZET_1)).isaret_kalkti).toBe(false)
      expect(await isaretDurumu(PAZ)).toEqual({ m: true, h: OZET_2 })
      // ...doğru özetle gelen kaldırır
      expect((await degisti(PAZ, null, OZET_2)).isaret_kalkti).toBe(true)
      // e) özet verilmiş ama işaret bu arada kalkmış (aynı geçici şifreyle iki eşzamanlı değişim): zararsız
      expect((await degisti(PAZ, null, OZET_2)).isaret_kalkti).toBe(true)
      expect(await isaretDurumu(PAZ)).toEqual({ m: false, h: null })
      // başka kullanıcının işaretine dokunmaz
      await pool.query(`select public.rpc_sifirlama_isaretle($1, $2)`, [TAHSILAT, OZET_1])
      expect((await degisti(PAZ, null, OZET_1)).isaret_kalkti).toBe(true)
      expect(await isaretDurumu(TAHSILAT)).toEqual({ m: true, h: OZET_1 })
      // kullanıcı yok / null: hata yok, hiçbir şey olmaz
      expect(await degisti(null, null, null)).toEqual({ kapanan: 0, acik: false, isaret_kalkti: false })
      expect((await degisti(PROFILSIZ, null, null)).acik).toBe(false)
    } finally {
      await isaretTemizle()
      await pool.query(`update public.profiles set must_change_password = false, sessions_valid_after = null, sessions_keep_id = null, sessions_created_after = null where id = $1`, [TAHSILAT])
      await pool.query(`drop table auth.sessions`)
    }
  })

  it('rpc_sifre_degisti açılış sınırını koyar: değişimden hemen sonra AÇILAN oturum (eski şifreyle süren giriş) veri göremez — jetonu yenilense de', async () => {
    await pool.query(OTURUM_TABLOSU)
    try {
      const simdi = Math.floor(Date.now() / 1000)
      const koru = await yeniOturum(PAZ, -300)
      const eski = await yeniOturum(PAZ, -60)
      expect(await degisti(PAZ, koru, null)).toEqual({ kapanan: 1, acik: true, isaret_kalkti: true })
      const fark = await tek<{ s: number }>(`select extract(epoch from (sessions_created_after - now()))::float8 as s from public.profiles where id = $1`, [PAZ])
      expect(fark.s).toBeGreaterThan(8)
      expect(fark.s).toBeLessThanOrEqual(10)
      // Kimlik sunucusu şifreyi değişimden ÖNCE doğrulamış, oturumu kapatmadan SONRA açmış:
      const hayatta = await yeniOturum(PAZ, 0)
      const azSonra = await yeniOturum(PAZ, 6)
      const yeni = await yeniOturum(PAZ, 11)
      for (const [ad, iddia, gecerli] of [
        ['şifreyi değiştiren oturum (muaf)', { iat: simdi - 200, session_id: koru }, true],
        ['kapatılan eski oturum, taze jeton', { iat: simdi + 30, session_id: eski }, false],
        ['yarışı kazanan oturum, ilk jeton', { iat: simdi + 2, session_id: hayatta }, false],
        ['yarışı kazanan oturum, YENİLENMİŞ jeton', { iat: simdi + 3600, session_id: hayatta }, false],
        ['bekleme süresi içinde açılan oturum', { iat: simdi + 3600, session_id: azSonra }, false],
        ['bekleme süresinden sonra açılan oturum', { iat: simdi + 30, session_id: yeni }, true],
        ['büyük harfli oturum kimliği', { iat: simdi + 30, session_id: yeni.toUpperCase() }, true],
        ['oturum kimliği yok', { iat: simdi + 3600 }, false],
        ['oturum kimliği bozuk', { iat: simdi + 3600, session_id: 'uuid-degil' }, false],
        ['kaydı olmayan oturum', { iat: simdi + 3600, session_id: '11111111-2222-4333-8444-555555555555' }, false],
      ] as Array<[string, Record<string, unknown>, boolean]>) {
        expect((await profil(PAZ, iddia)) !== null, ad).toBe(gecerli)
        expect(await sayi(PAZ, 'firms', iddia), ad).toBe(gecerli ? 10 : 0)
        expect(await sayi(PAZ, 'profiles', iddia), ad).toBe(gecerli ? 1 : 0)
      }
      // sınır yalnız O kullanıcıyı bağlar
      expect(await profil(TAHSILAT, { iat: simdi - 500 })).not.toBeNull()
      // çıkış (tam kapatma) açılış sınırını KALDIRMAZ; kapanan oturumların kaydı da silinir
      await pool.query(`select public.rpc_oturumlari_kapat($1)`, [PAZ])
      expect((await tek<{ v: boolean }>(`select sessions_created_after is not null as v from public.profiles where id = $1`, [PAZ])).v).toBe(true)
      expect(await profil(PAZ, { iat: simdi + 3600, session_id: yeni })).toBeNull()
      expect(await profil(PAZ, { iat: simdi + 3600, session_id: koru })).toBeNull()
      expect(await profil(PAZ, { iat: simdi + 3600, session_id: await yeniOturum(PAZ, 12) })).not.toBeNull()
      // oturum tablosu yoksa (doğrulanamaz) sınırı olan hesabın hiçbir oturumu geçerli sayılmaz
      await pool.query(`drop table auth.sessions`)
      expect(await profil(PAZ, { iat: simdi + 3600, session_id: yeni })).toBeNull()
      expect(await profil(TAHSILAT, { iat: simdi - 500, session_id: yeni })).not.toBeNull()
      await pool.query(OTURUM_TABLOSU)
    } finally {
      await isaretTemizle()
      await pool.query(`drop table auth.sessions`)
    }
  })

  it('oturum_acilis_ani yalnız kimlik sunucusundaki kaydın açılış anını döndürür; API rolleri çağıramaz', async () => {
    await pool.query(OTURUM_TABLOSU)
    try {
      const id = await yeniOturum(PAZ, -90)
      const r = await tek<{ a: number; b: Date | null; c: Date | null }>(
        `select extract(epoch from (now() - public.oturum_acilis_ani($1)))::float8 as a, public.oturum_acilis_ani(gen_random_uuid()) as b, public.oturum_acilis_ani(null) as c`,
        [id],
      )
      expect(Math.round(r.a)).toBe(90)
      expect([r.b, r.c]).toEqual([null, null])
      for (const uid of [null, PAZ, YONETICI]) {
        await expect(kullaniciOlarak(pool, uid, `select public.oturum_acilis_ani($1)`, [id]), String(uid)).rejects.toThrow(/permission denied/)
        await expect(kullaniciOlarak(pool, uid, `select public.oturum_gecerli(null, null, null)`), String(uid)).rejects.toThrow(/permission denied/)
      }
    } finally {
      await pool.query(`drop table auth.sessions`)
    }
  })

  it('rpc_sifre_degisti: diğer oturumları kapatır; korunan oturum gerçekten açıksa "acik" döner', async () => {
    await pool.query(OTURUM_TABLOSU)
    const [s1, s2, s3] = (await pool.query<{ id: string }>(`insert into auth.sessions (user_id) values ($1), ($1), ($1) returning id`, [PAZ])).rows.map((x) => x.id)
    try {
      const simdi = Math.floor(Date.now() / 1000)
      await pool.query(`select public.rpc_sifirlama_isaretle($1, $2)`, [PAZ, OZET_1])
      expect(await degisti(PAZ, s1, OZET_1)).toEqual({ kapanan: 2, acik: true, isaret_kalkti: true })
      expect((await pool.query<{ id: string }>(`select id from auth.sessions where user_id = $1`, [PAZ])).rows.map((x) => x.id)).toEqual([s1])
      // şifreyi değiştiren oturum sürer ve veri görür; ötekiler göremez
      expect(await sayi(PAZ, 'firms', { iat: simdi - 60, session_id: s1 })).toBe(10)
      expect(await sayi(PAZ, 'firms', { iat: simdi - 60, session_id: s2 })).toBe(0)
      // korunmak istenen oturum bu arada kapatılmışsa: acik=false (uygulama yeniden giriş ister)
      await pool.query(`select public.rpc_oturumlari_kapat($1)`, [PAZ])
      expect(await degisti(PAZ, s1, null)).toEqual({ kapanan: 0, acik: false, isaret_kalkti: true })
      expect(await degisti(PAZ, s3, null)).toEqual({ kapanan: 0, acik: false, isaret_kalkti: true })
    } finally {
      await isaretTemizle()
      await pool.query(`drop table auth.sessions`)
    }
  })

  it('yarış: şifre sıfırlama ↔ aynı anda süren şifre değişimi — hangi sırayla biterse bitsin hesap geçici şifre bilinmeden açılmaz', async () => {
    await pool.query(OTURUM_TABLOSU)
    try {
      for (let tur = 0; tur < 8; tur++) {
        const [s1] = (await pool.query<{ id: string }>(`insert into auth.sessions (user_id) values ($1), ($1) returning id`, [PAZ])).rows.map((x) => x.id)
        // Kullanıcının değişim isteği işaret YOKKEN başlamıştır (özet = null). Yönetici aynı anda sıfırlar.
        const sonuc = await Promise.allSettled([
          pool.query(`select public.rpc_sifirlama_isaretle($1, $2)`, [PAZ, OZET_1]).then(() => pool.query(`select public.rpc_oturumlari_kapat($1)`, [PAZ])),
          pool.query(`select public.rpc_sifre_degisti($1, $2, null)`, [PAZ, s1]),
          pool.query(`select public.rpc_sifre_degisti($1, $2, null)`, [PAZ, s1]),
        ])
        expect(sonuc.filter((x) => x.status === 'rejected')).toEqual([])
        // Sıfırlama işareti her sırada durur; hesap hiçbir jetonla veri göremez
        expect(await isaretDurumu(PAZ), `tur ${tur}`).toEqual({ m: true, h: OZET_1 })
        expect((await pool.query(`select 1 from auth.sessions where user_id = $1`, [PAZ])).rowCount, `tur ${tur}`).toBe(0)
        expect((await tek<{ k: string | null }>(`select sessions_keep_id as k from public.profiles where id = $1`, [PAZ])).k).toBeNull()
        const simdi = Math.floor(Date.now() / 1000)
        expect(await sayi(PAZ, 'firms', { iat: simdi - 60, session_id: s1 })).toBe(0)
        expect(await sayi(PAZ, 'firms', { iat: simdi + 5 })).toBe(0)
        // geçici şifreyi bilen (doğru özetle gelen) değişim hesabı açar
        expect((await degisti(PAZ, null, OZET_1)).isaret_kalkti).toBe(true)
        expect(await sayi(PAZ, 'firms', { iat: Math.floor(Date.now() / 1000) + 12, session_id: await yeniOturum(PAZ) })).toBe(10)
        await pool.query(`truncate auth.sessions`)
        await isaretTemizle()
      }
    } finally {
      await isaretTemizle()
      await pool.query(`drop table auth.sessions`)
    }
  })

  it('profil silinince sıfırlama işareti de silinir', async () => {
    const GECICI = '00000000-0000-0000-0000-00000000aa77'
    await pool.query(`insert into auth.users (id, email) values ($1, 'gecici-isaret@t.local')`, [GECICI])
    try {
      await pool.query(`insert into public.profiles (id, email, role) values ($1, 'gecici-isaret@t.local', 'pazarlamaci')`, [GECICI])
      await pool.query(`select public.rpc_sifirlama_isaretle($1, $2)`, [GECICI, OZET_1])
      expect((await pool.query(`select 1 from public.password_resets where user_id = $1`, [GECICI])).rowCount).toBe(1)
      await pool.query(`delete from auth.users where id = $1`, [GECICI])
      expect((await pool.query(`select 1 from public.profiles where id = $1`, [GECICI])).rowCount).toBe(0)
      expect((await pool.query(`select 1 from public.password_resets where user_id = $1`, [GECICI])).rowCount).toBe(0)
    } finally {
      await pool.query(`delete from auth.users where id = $1`, [GECICI])
    }
  })

  it('hiç giriş yapmamış hesaplar göçte "şifre değiştirmeli" işaretlenir (girmiş olanlar değil)', async () => {
    await pool.query(`alter table auth.users add column if not exists last_sign_in_at timestamptz`)
    await pool.query(`update auth.users set last_sign_in_at = now() where id = $1`, [YONETICI])
    try {
      await pool.query(gocSql('0011_guvenlik.sql'))
      const r = await pool.query<{ email: string; m: boolean }>(`select email, must_change_password as m from public.profiles order by email`)
      expect(Object.fromEntries(r.rows.map((x) => [x.email, x.m]))).toEqual({
        'pasif@t.local': true,
        'paz@t.local': true,
        't@t.local': true,
        'y@t.local': false,
      })
    } finally {
      await pool.query(`update public.profiles set must_change_password = false`)
      await pool.query(`alter table auth.users drop column last_sign_in_at`)
    }
  })

  // -------------------------------------------------------------------------
  // 4) Giriş denemesi sınırı
  // -------------------------------------------------------------------------
  interface Baslat {
    izin: boolean
    deneme_id?: number
    bekle_sn?: number
    guven?: 'cihaz' | 'adres' | 'yok'
  }
  const baslat = async (tur: string, anahtar: string, ip: string, cihaz: string | null = null) =>
    (await tek<{ r: Baslat }>(`select public.rpc_giris_baslat($1, $2, $3, p_cihaz => $4) as r`, [tur, anahtar, ip, cihaz])).r
  const bitir = (id: number, basarili: boolean, yeniCihaz: string | null = null) =>
    pool.query(`select public.rpc_giris_bitir($1, $2, $3)`, [id, basarili, yeniCihaz])
  /** Şifresi doğru giriş: denemeyi başlatır ve başarıyla kapatır (isteğe bağlı yeni cihaz özeti). */
  const basariliGiris = async (anahtar: string, ip: string, cihaz: string | null = null, yeniCihaz: string | null = null) => {
    const r = await baslat('giris', anahtar, ip, cihaz)
    expect(r.izin, `${anahtar} ${ip}`).toBe(true)
    await bitir(r.deneme_id!, true, yeniCihaz)
    return r
  }
  /** Bir hesaba dışarıdan (her seferinde başka adresten) hatalı deneme yağdırır. */
  const yagdir = async (anahtar: string, adet: number, onEk: string) => {
    for (let i = 0; i < adet; i++) await baslat('giris', anahtar, `${onEk}.${i + 1}`)
  }
  const kayit = async (anahtar: string) =>
    (await tek<{ n: number }>(`select count(*)::int as n from public.login_attempts where key_hash = $1`, [anahtar])).n

  it('rpc_giris_baslat(p_eposta): etkin hesabı olmayan e-posta "hesap: false" alır; deneme yine sayılır, e-posta saklanmaz', async () => {
    const b = async (anahtar: string, eposta: string | null) =>
      (await tek<{ r: Baslat & { hesap?: boolean | null } }>(`select public.rpc_giris_baslat('giris', $1, '10.6.6.6', p_eposta => $2) as r`, [anahtar, eposta])).r
    expect((await b('k-hesap-var', 'paz@t.local')).hesap).toBe(true)
    expect((await b('k-hesap-var', '  PAZ@T.Local ')).hesap).toBe(true)
    expect((await b('k-hesap-yok', 'yok@t.local')).hesap).toBe(false)
    expect((await b('k-hesap-pasif', 'pasif@t.local')).hesap).toBe(false) // pasif hesap
    expect((await b('k-hesap-profilsiz', 'profilsiz@t.local')).hesap).toBe(false) // kimlik sunucusunda var, profili yok
    expect((await b('k-hesap-bos', '')).hesap).toBe(false)
    // e-posta verilmezse bilgi de dönmez (şifre doğrulama denemeleri)
    expect((await b('k-hesap-yok', null)).hesap).toBeNull()
    expect((await baslat('sifre', 'k-hesap-yok', '10.6.6.7')).izin).toBe(true)
    // deneme her durumda yazılır (var olmayan hesaba yapılan denemeler de sınıra tabidir)
    expect(await kayit('k-hesap-yok')).toBe(3)
    expect(await kayit('k-hesap-var')).toBe(2)
    for (let i = 0; i < 3; i++) await b('k-hesap-yok', 'yok@t.local')
    const kilit = await b('k-hesap-yok', 'yok@t.local')
    expect(kilit.izin).toBe(false)
    expect(kilit.hesap).toBeUndefined() // kilitliyken hesap bilgisi dönmez
    // tabloda e-postanın kendisi yoktur
    const sutunlar = (await pool.query<{ c: string }>(`select column_name as c from information_schema.columns where table_schema = 'public' and table_name = 'login_attempts' order by 1`)).rows.map((x) => x.c)
    expect(sutunlar).toEqual(['created_at', 'device_hash', 'id', 'ip', 'key_hash', 'kind', 'succeeded'])
    expect((await pool.query(`select 1 from public.login_attempts where key_hash like '%@%' or ip like '%@%' or device_hash like '%@%'`)).rowCount).toBe(0)
  })

  describe('rpc_giris_dogrula (şifre doğrulanırken hesabın şifresi değişmiş / oturumları kapatılmış mı)', () => {
    type Dogrula = { gecerli: boolean; bekle_ms?: number }
    const dogrula = async (uid: string | null, id: number | null) => (await tek<{ r: Dogrula }>(`select public.rpc_giris_dogrula($1, $2) as r`, [uid, id])).r
    const sinirlariSil = () => pool.query(`update public.profiles set sessions_valid_after = null, sessions_keep_id = null, sessions_created_after = null`)

    it('deneme, sınırdan ÖNCE başladıysa geçersizdir (şifre yeniden doğrulanır); sonra başladıysa geçerlidir', async () => {
      try {
        const once = (await baslat('giris', 'k-dogrula', '10.7.7.7')).deneme_id!
        // hiçbir sınır yok
        expect(await dogrula(PAZ, once)).toEqual({ gecerli: true })
        // deneme başladıktan SONRA şifre değişti: açılış sınırı 10 sn ileride
        await pool.query(`update public.profiles set sessions_created_after = now() + interval '10 seconds' where id = $1`, [PAZ])
        const r1 = await dogrula(PAZ, once)
        expect(r1.gecerli).toBe(false)
        expect(r1.bekle_ms).toBeGreaterThan(8000)
        expect(r1.bekle_ms).toBeLessThanOrEqual(10000)
        // sınır geçmişte ama denemeden sonra (oturumlar az önce kapatıldı): yine yeniden doğrula, bekleme yok
        await pool.query(`update public.profiles set sessions_created_after = null, sessions_valid_after = now() where id = $1`, [PAZ])
        expect(await dogrula(PAZ, once)).toEqual({ gecerli: false, bekle_ms: 0 })
        // sınırdan SONRA başlayan deneme geçerli
        const sonra = (await baslat('giris', 'k-dogrula', '10.7.7.7')).deneme_id!
        expect(await dogrula(PAZ, sonra)).toEqual({ gecerli: true })
        // iki sınırdan BÜYÜĞÜ belirler
        await pool.query(`update public.profiles set sessions_created_after = now() + interval '4 seconds' where id = $1`, [PAZ])
        const r2 = await dogrula(PAZ, sonra)
        expect(r2.gecerli).toBe(false)
        expect(r2.bekle_ms).toBeGreaterThan(3000)
        expect(r2.bekle_ms).toBeLessThanOrEqual(4000)
        // başka kullanıcının sınırı etkilemez
        expect(await dogrula(TAHSILAT, sonra)).toEqual({ gecerli: true })
        // gerçek akış: rpc_oturumlari_kapat (çıkış) sınırı en çok 1 sn ileri koyar
        await sinirlariSil()
        const cikisOncesi = (await baslat('giris', 'k-dogrula', '10.7.7.8')).deneme_id!
        await pool.query(`select public.rpc_oturumlari_kapat($1)`, [PAZ])
        const r3 = await dogrula(PAZ, cikisOncesi)
        expect(r3.gecerli).toBe(false)
        expect(r3.bekle_ms).toBeLessThanOrEqual(1000)
        // gerçek akış: rpc_sifre_degisti → ~10 sn
        const degisimOncesi = (await baslat('giris', 'k-dogrula', '10.7.7.9')).deneme_id!
        await pool.query(`select public.rpc_sifre_degisti($1, null, null)`, [PAZ])
        const r4 = await dogrula(PAZ, degisimOncesi)
        expect(r4.gecerli).toBe(false)
        expect(r4.bekle_ms).toBeGreaterThan(8000)
      } finally {
        await sinirlariSil()
      }
    })

    it('doğrulanamayan durumda geçersiz sayar (güvenli taraf); profili olmayan kimlikte sınır yoktur', async () => {
      const id = (await baslat('giris', 'k-dogrula-2', '10.7.8.1')).deneme_id!
      expect(await dogrula(PAZ, 999999999)).toEqual({ gecerli: false, bekle_ms: 0 }) // deneme kaydı yok (silinmiş)
      expect(await dogrula(null, id)).toEqual({ gecerli: false, bekle_ms: 0 })
      expect(await dogrula(PAZ, null)).toEqual({ gecerli: false, bekle_ms: 0 })
      // profili olmayan kimlik: sınır yok → geçerli (giriş ucu profili okuyamayacağı için yine içeri almaz)
      expect(await dogrula(PROFILSIZ, id)).toEqual({ gecerli: true })
    })

    it('kapatma ile sıraya girer: süren bir şifre değişimi bitmeden "geçerli" demez', async () => {
      const id = (await baslat('giris', 'k-dogrula-3', '10.7.9.1')).deneme_id!
      const c = await pool.connect()
      try {
        await c.query('begin')
        await c.query(`select public.rpc_sifre_degisti($1, null, null)`, [PAZ]) // kilidi tutar, henüz işlenmedi
        const bekleyen = pool.query<{ r: Dogrula }>(`select public.rpc_giris_dogrula($1, $2) as r`, [PAZ, id])
        const erken = await Promise.race([bekleyen.then(() => 'bitti'), new Promise<string>((coz) => setTimeout(() => coz('bekliyor'), 400))])
        expect(erken).toBe('bekliyor')
        await c.query('commit')
        const r = (await bekleyen).rows[0].r
        expect(r.gecerli).toBe(false)
        expect(r.bekle_ms).toBeGreaterThan(8000)
      } finally {
        await c.query('rollback').catch(() => undefined)
        c.release()
        await sinirlariSil()
      }
    })
  })

  it('aynı hesap + adres: 5 hatalı denemeden sonra kilit; engellenen deneme kaydedilmez', async () => {
    for (let i = 0; i < 5; i++) expect((await baslat('giris', 'k-cift', '10.0.0.1')).izin).toBe(true)
    const r = await baslat('giris', 'k-cift', '10.0.0.1')
    expect(r.izin).toBe(false)
    expect(r.bekle_sn).toBeGreaterThan(880)
    expect(r.bekle_sn).toBeLessThanOrEqual(900)
    expect((await baslat('giris', 'k-cift', '10.0.0.1')).izin).toBe(false)
    expect(await kayit('k-cift')).toBe(5)
    // başka adresten aynı hesap ve aynı adresten başka hesap hâlâ deneyebilir
    expect((await baslat('giris', 'k-cift', '10.0.0.2')).izin).toBe(true)
    expect((await baslat('giris', 'k-baska', '10.0.0.1')).izin).toBe(true)
    // tür ayrı sayılır
    expect((await baslat('sifre', 'k-cift', '10.0.0.1')).izin).toBe(true)
  })

  it('bekleme süresi en eski denemeye göre hesaplanır; pencere dolunca kilit kalkar', async () => {
    for (let i = 0; i < 5; i++) await baslat('giris', 'k-sure', '10.0.1.1')
    await pool.query(`update public.login_attempts set created_at = now() - interval '890 seconds' where key_hash = 'k-sure'`)
    const r = await baslat('giris', 'k-sure', '10.0.1.1')
    expect(r.izin).toBe(false)
    expect(r.bekle_sn).toBeGreaterThanOrEqual(1)
    expect(r.bekle_sn).toBeLessThanOrEqual(11)
    await pool.query(`update public.login_attempts set created_at = now() - interval '901 seconds' where key_hash = 'k-sure'`)
    expect((await baslat('giris', 'k-sure', '10.0.1.1')).izin).toBe(true)
  })

  it('başarılı giriş o hesap + adresin hatalı denemelerini siler', async () => {
    for (let i = 0; i < 4; i++) await baslat('giris', 'k-ok', '10.0.2.1')
    await baslat('giris', 'k-ok', '10.0.2.9') // başka adresin hatası durur
    const r = await baslat('giris', 'k-ok', '10.0.2.1')
    expect(r.izin).toBe(true)
    await bitir(r.deneme_id!, true)
    const satirlar = await pool.query<{ ip: string; succeeded: boolean }>(
      `select ip, succeeded from public.login_attempts where key_hash = 'k-ok' order by ip`,
    )
    expect(satirlar.rows).toEqual([
      { ip: '10.0.2.1', succeeded: true },
      { ip: '10.0.2.9', succeeded: false },
    ])
    for (let i = 0; i < 5; i++) expect((await baslat('giris', 'k-ok', '10.0.2.1')).izin).toBe(true)
    expect((await baslat('giris', 'k-ok', '10.0.2.1')).izin).toBe(false)
    // başarısız bitiş ve olmayan kimlik: değişiklik yok, hata yok
    await bitir(999_999_999, true)
    await bitir(r.deneme_id!, false)
    expect((await baslat('giris', 'k-ok', '10.0.2.1')).izin).toBe(false)
  })

  it('hesap başına 20 (adres fark etmez) ve adres başına 30 (hesap fark etmez) sınırı', async () => {
    for (let a = 1; a <= 4; a++) for (let i = 0; i < 5; i++) expect((await baslat('giris', 'k-hesap', `10.0.3.${a}`)).izin).toBe(true)
    const r = await baslat('giris', 'k-hesap', '10.0.3.99')
    expect(r.izin).toBe(false)
    expect(r.bekle_sn).toBeGreaterThan(880)

    for (let i = 0; i < 30; i++) expect((await baslat('giris', `k-ip-${i}`, '10.0.4.1')).izin, String(i)).toBe(true)
    expect((await baslat('giris', 'k-ip-yeni', '10.0.4.1')).izin).toBe(false)
    expect((await baslat('giris', 'k-ip-yeni', '10.0.4.2')).izin).toBe(true)
    // adresi bilinmeyen istekler tek havuzda sayılmaz (adres sınırı yok), çift sınırı yine geçerli
    for (let i = 0; i < 40; i++) expect((await baslat('giris', `k-ipsiz-${i}`, '')).izin).toBe(true)
    for (let i = 0; i < 4; i++) expect((await baslat('giris', 'k-ipsiz-0', '')).izin).toBe(true)
    expect((await baslat('giris', 'k-ipsiz-0', '')).izin).toBe(false)
  })

  it('eşzamanlı 24 deneme: tam 5 tanesi geçer (sayım + yazım atomik)', async () => {
    const s = await Promise.all(Array.from({ length: 24 }, () => baslat('giris', 'k-es', '10.0.5.1')))
    expect(s.filter((x) => x.izin).length).toBe(5)
    expect(await kayit('k-es')).toBe(5)
  })

  it('servis rolü çağırabilir; boş anahtar reddedilir; uzun adres kırpılır', async () => {
    const c = await pool.connect()
    try {
      await c.query('begin')
      await c.query('set local role service_role')
      const r = await c.query(`select public.rpc_giris_baslat('kurulum', 'k-servis', $1) as r`, ['x'.repeat(200)])
      expect(r.rows[0].r.izin).toBe(true)
      await c.query(`select public.rpc_giris_bitir($1, true)`, [r.rows[0].r.deneme_id])
      const ip = await c.query(`select length(ip)::int as n, succeeded from public.login_attempts where key_hash = 'k-servis'`)
      expect(ip.rows).toEqual([{ n: 64, succeeded: true }])
    } finally {
      await c.query('rollback').catch(() => undefined)
      c.release()
    }
    await expect(baslat('giris', '', '1.1.1.1')).rejects.toThrow(/zorunlu/)
    await expect(pool.query(`select public.rpc_giris_baslat('baska', 'k', '1.1.1.1')`)).rejects.toThrow(/login_attempts_kind_check|violates check/)
  })

  it('başarılı giriş eski kayıtları temizler: hatalılar 30, başarılılar 90 günde', async () => {
    const a = await baslat('giris', 'k-eski', '10.0.6.1')
    await basariliGiris('k-eski-ok', '10.0.6.1')
    await basariliGiris('k-eski-ok2', '10.0.6.1')
    await pool.query(`update public.login_attempts set created_at = now() - interval '31 days' where key_hash in ('k-eski', 'k-eski-ok')`)
    await pool.query(`update public.login_attempts set created_at = now() - interval '91 days' where key_hash = 'k-eski-ok2'`)
    expect([await kayit('k-eski'), await kayit('k-eski-ok'), await kayit('k-eski-ok2')]).toEqual([1, 1, 1])
    await basariliGiris('k-yeni', '10.0.6.2')
    expect([await kayit('k-eski'), await kayit('k-eski-ok'), await kayit('k-eski-ok2')]).toEqual([0, 1, 0])
    expect(a.izin).toBe(true)
  })

  // --- Hesap kilitleme saldırısı: bilinen cihaz / adres ---------------------
  it('hesap kilidi dışarıdan doldurulsa da hesabın bilinen adresi ve cihazı girebilir', async () => {
    const K = 'k-kilit'
    // hesabın sahibi ofisten (10.1.0.1) giriyor; tarayıcısına C1 cihaz çerezi veriliyor
    expect((await basariliGiris(K, '10.1.0.1', null, 'cihaz-1')).guven).toBe('yok')
    // saldırgan 20 ayrı adresten yanlış şifre deniyor → hesap geneli sınır doluyor
    await yagdir(K, 20, '10.66.0')
    expect((await baslat('giris', K, '10.77.0.1')).izin).toBe(false) // tanınmayan istemci: kilitli
    expect((await baslat('giris', K, '10.77.0.2', 'uydurma-cihaz')).izin).toBe(false) // uydurma çerez işe yaramaz
    // bilinen adres (çerez olmasa da) ve bilinen cihaz (başka adresten, ör. mobil ağ) girebilir
    const adres = await baslat('giris', K, '10.1.0.1')
    expect([adres.izin, adres.guven]).toEqual([true, 'adres'])
    const cihaz = await baslat('giris', K, '10.88.0.1', 'cihaz-1')
    expect([cihaz.izin, cihaz.guven]).toEqual([true, 'cihaz'])
    await bitir(cihaz.deneme_id!, true, 'cihaz-2')
    // yenilenen çerez tanınır; ESKİ değeri artık tanınmaz (ele geçse de işe yaramaz)
    expect((await baslat('giris', K, '10.88.0.2', 'cihaz-2')).guven).toBe('cihaz')
    const eski = await baslat('giris', K, '10.88.0.3', 'cihaz-1')
    expect(eski.izin).toBe(false)
  })

  it('çerez yenilenince eski değer yalnız O HESAP için düşer; adres güveni ve öteki cihazlar etkilenmez', async () => {
    const K = 'k-yenileme'
    await basariliGiris(K, '10.20.0.1', null, 'c-ev') // ev tarayıcısı
    await basariliGiris(K, '10.20.0.2', null, 'c-is') // iş tarayıcısı
    await basariliGiris('k-yenileme-b', '10.20.0.3', null, 'c-ev') // aynı çerez değeri başka hesapta da kayıtlı
    // ev tarayıcısı yeniden giriyor: çerezi c-ev → c-ev2
    const r = await baslat('giris', K, '10.20.0.9', 'c-ev')
    expect(r.guven).toBe('cihaz')
    await bitir(r.deneme_id!, true, 'c-ev2')
    const ozet = async (anahtar: string) =>
      (await pool.query<{ d: string | null; ip: string }>(`select device_hash as d, ip from public.login_attempts where key_hash = $1 and succeeded order by id`, [anahtar])).rows.map((x) => `${x.ip}:${x.d}`)
    expect(await ozet(K)).toEqual(['10.20.0.1:null', '10.20.0.2:c-is', '10.20.0.9:c-ev2'])
    expect(await ozet('k-yenileme-b')).toEqual(['10.20.0.3:c-ev']) // başka hesabın kaydına dokunulmaz
    expect((await baslat('giris', K, '10.20.5.1', 'c-ev')).guven).toBe('yok')
    expect((await baslat('giris', K, '10.20.5.2', 'c-ev2')).guven).toBe('cihaz')
    expect((await baslat('giris', K, '10.20.5.3', 'c-is')).guven).toBe('cihaz')
    expect((await baslat('giris', K, '10.20.0.1')).guven).toBe('adres') // eski kaydın adresi hâlâ tanınır
    // yeni çerez verilmeyen başarı (ör. şifre doğrulama) eski değeri düşürmez
    const s1 = await baslat('giris', K, '10.20.5.4', 'c-is')
    await bitir(s1.deneme_id!, true, null)
    expect((await baslat('giris', K, '10.20.5.5', 'c-is')).guven).toBe('cihaz')
  })

  it('tanınan istemci sayısı sınırlı: yalnız SON 10 başarılı girişin cihazı ve adresi', async () => {
    const K = 'k-son-on'
    // şifreyi bir dönem bilen biri 30 ayrı "cihaz" ve adres biriktirmeye çalışıyor
    for (let i = 1; i <= 30; i++) await basariliGiris(K, `10.30.0.${i}`, null, `c-${i}`)
    await pool.query(`update public.login_attempts set created_at = now() - make_interval(mins => (31 - id_sira)::int) from (select id, row_number() over (order by id) as id_sira from public.login_attempts where key_hash = $1) x where public.login_attempts.id = x.id`, [K])
    const guven = async (ip: string, cihaz: string | null) => (await baslat('giris', K, ip, cihaz)).guven
    // en yeni 10 (21..30) tanınır; daha eskiler tanınmaz
    expect(await guven('10.31.0.1', 'c-30')).toBe('cihaz')
    expect(await guven('10.31.0.1', 'c-21')).toBe('cihaz')
    expect(await guven('10.31.0.1', 'c-20')).toBe('yok')
    expect(await guven('10.31.0.1', 'c-1')).toBe('yok')
    expect(await guven('10.30.0.30', null)).toBe('adres')
    expect(await guven('10.30.0.21', null)).toBe('adres')
    expect(await guven('10.30.0.20', null)).toBe('yok')
    expect(await guven('10.30.0.1', null)).toBe('yok')
    // dolayısıyla eski "cihazlar" hesap geneli kilidi aşamaz
    await pool.query(`delete from public.login_attempts where key_hash = $1 and not succeeded`, [K])
    await yagdir(K, 20, '10.32.0')
    expect((await baslat('giris', K, '10.33.0.1', 'c-5')).izin).toBe(false)
    expect((await baslat('giris', K, '10.30.0.5', null)).izin).toBe(false)
    expect((await baslat('giris', K, '10.33.0.2', 'c-25')).izin).toBe(true)
  })

  it('bilinen cihaz yalnız KENDİ hatalarıyla kilitlenir (5); bilinen adres hesap + adres sınırıyla (5)', async () => {
    const K = 'k-cihaz-sinir'
    await basariliGiris(K, '10.2.0.1', null, 'c-a')
    await basariliGiris(K, '10.2.0.2', null, 'c-b')
    // aynı ofis adresinden başkası (çerezsiz) 5 kez yanılıyor → o adres + hesap çifti dolar
    for (let i = 0; i < 5; i++) expect((await baslat('giris', K, '10.2.0.1')).izin).toBe(true)
    expect((await baslat('giris', K, '10.2.0.1')).izin).toBe(false)
    // cihaz çerezi olan kullanıcı aynı adresten yine girebilir (yalnız kendi hataları sayılır)
    for (let i = 0; i < 5; i++) expect((await baslat('giris', K, '10.2.0.1', 'c-a')).izin, String(i)).toBe(true)
    const r = await baslat('giris', K, '10.2.0.1', 'c-a')
    expect(r.izin).toBe(false)
    expect(r.bekle_sn).toBeGreaterThan(880)
    // cihaz adres değiştirse de kendi sınırı sürer; öteki bilinen cihaz etkilenmez
    expect((await baslat('giris', K, '10.2.9.9', 'c-a')).izin).toBe(false)
    expect((await baslat('giris', K, '10.2.9.9', 'c-b')).izin).toBe(true)
    // başarılı giriş o cihazın hatalarını siler
    const ok = await baslat('giris', K, '10.2.0.2', 'c-b')
    await bitir(ok.deneme_id!, true, 'c-b2')
    expect((await tek<{ n: number }>(`select count(*)::int as n from public.login_attempts where key_hash = $1 and device_hash = 'c-b' and not succeeded`, [K])).n).toBe(0)
    expect((await tek<{ n: number }>(`select count(*)::int as n from public.login_attempts where key_hash = $1 and device_hash = 'c-a' and not succeeded`, [K])).n).toBe(5)
  })

  it('güven hesaba özeldir: bir hesabın cihazı / adresi başka hesapta tanınmaz; tür de ayrıdır', async () => {
    await basariliGiris('k-guven-a', '10.3.0.1', null, 'c-ortak')
    await yagdir('k-guven-b', 20, '10.67.0')
    // A hesabının cihazı ve adresi B hesabının kilidini AŞAMAZ
    expect((await baslat('giris', 'k-guven-b', '10.3.0.1', 'c-ortak')).izin).toBe(false)
    expect((await baslat('giris', 'k-guven-a', '10.3.0.9', 'c-ortak')).guven).toBe('cihaz')
    // 'giris' türündeki başarı 'sifre' türünde güven sağlamaz
    expect((await baslat('sifre', 'k-guven-a', '10.3.0.1', 'c-ortak')).guven).toBe('yok')
    // boş / eksik değerler güven sağlamaz
    await basariliGiris('k-guven-c', '', null, null)
    expect((await baslat('giris', 'k-guven-c', '')).guven).toBe('yok')
    expect((await baslat('giris', 'k-guven-c', '', '')).guven).toBe('yok')
  })

  it('güven süresi: cihaz 90 gün, adres 30 gün; süre dolunca hesap kilidi yeniden geçerli', async () => {
    const K = 'k-sure-guven'
    await basariliGiris(K, '10.4.0.1', null, 'c-s')
    await pool.query(`update public.login_attempts set created_at = now() - interval '31 days' where key_hash = $1 and succeeded`, [K])
    expect((await baslat('giris', K, '10.4.0.1')).guven).toBe('yok') // adres güveni bitti
    expect((await baslat('giris', K, '10.4.0.1', 'c-s')).guven).toBe('cihaz') // cihaz güveni sürüyor
    await pool.query(`update public.login_attempts set created_at = now() - interval '89 days 23 hours' where key_hash = $1 and succeeded`, [K])
    expect((await baslat('giris', K, '10.4.0.2', 'c-s')).guven).toBe('cihaz')
    await pool.query(`update public.login_attempts set created_at = now() - interval '91 days' where key_hash = $1 and succeeded`, [K])
    expect((await baslat('giris', K, '10.4.0.3', 'c-s')).guven).toBe('yok')
    await yagdir(K, 20, '10.68.0')
    expect((await baslat('giris', K, '10.4.0.4', 'c-s')).izin).toBe(false)
  })

  it('adres geneli sınır (30) dolsa da o adresten daha önce girmiş hesap girebilir', async () => {
    await basariliGiris('k-nat-ali', '10.5.5.5', null, 'c-ali')
    for (let i = 0; i < 30; i++) expect((await baslat('giris', `k-nat-${i}`, '10.5.5.5')).izin, String(i)).toBe(true)
    expect((await baslat('giris', 'k-nat-yeni', '10.5.5.5')).izin).toBe(false) // o adresten hiç girmemiş hesap
    expect((await baslat('giris', 'k-nat-ali', '10.5.5.5')).guven).toBe('adres')
    expect((await baslat('giris', 'k-nat-ali', '10.5.5.5', 'c-ali')).guven).toBe('cihaz')
  })

  it('saldırgan bilinen istemci gibi davranarak tahmin hakkını artıramaz', async () => {
    const K = 'k-tahmin'
    await basariliGiris(K, '10.6.0.1', null, 'c-sahip')
    // çerez uyduran, her seferinde adres değiştiren saldırgan: hesap geneli 20 sınırı yine geçerli
    let gecen = 0
    for (let i = 0; i < 40; i++) if ((await baslat('giris', K, `10.69.${i}.1`, `uydurma-${i}`)).izin) gecen++
    expect(gecen).toBe(20)
    // çok uzun cihaz değeri kırpılır, hata vermez
    expect((await baslat('giris', 'k-uzun', '10.6.0.2', 'x'.repeat(500))).izin).toBe(true)
    expect((await tek<{ n: number }>(`select length(device_hash)::int as n from public.login_attempts where key_hash = 'k-uzun'`)).n).toBe(128)
  })

  // -------------------------------------------------------------------------
  // 6) Yalnız servis rolüne açık fonksiyonların iç denetimi
  // -------------------------------------------------------------------------
  it('iç denetim: hibe yanlışlıkla genişletilse de oturumlu kullanıcı çağıramaz', async () => {
    const imzalar = IC_DENETIMLI.map(([imza]) => `public.${imza}`).join(', ')
    await pool.query(`grant execute on function ${imzalar} to authenticated, anon`)
    try {
      for (const [imza, cagri] of IC_DENETIMLI) {
        await expect(kullaniciOlarak(pool, YONETICI, `select ${cagri}`), imza).rejects.toThrow(/yalnız servis rolüne açıktır/)
      }
      // hiçbir yan etki olmadı
      expect(await kayit('k-ic-denetim')).toBe(0)
      expect((await pool.query(`select 1 from public.password_resets`)).rowCount).toBe(0)
      expect((await tek<{ s: Date | null }>(`select sessions_valid_after as s from public.profiles where id = $1`, [YONETICI])).s).toBeNull()
    } finally {
      await pool.query(`revoke execute on function ${imzalar} from authenticated, anon`)
    }
    for (const [imza, cagri] of IC_DENETIMLI) {
      await expect(kullaniciOlarak(pool, YONETICI, `select ${cagri}`), imza).rejects.toThrow(/permission denied/)
    }
  })

  it('iç denetim: API geçidinden (authenticator) jetonsuz gelen çağrı reddedilir; servis rolü ve doğrudan bağlantı çalışır', async () => {
    await pool.query(`do $do$ begin
      if not exists (select from pg_roles where rolname = 'authenticator') then
        begin create role authenticator login noinherit; exception when duplicate_object or unique_violation then null; end;
      end if;
    end $do$`)
    // Supabase'deki gibi: geçit rolü API rollerinin üyesidir (yoksa "set role service_role" yapamaz).
    // Rol kümeye aittir, veritabanına değil: taze bir kümede üyelik burada kurulur (yinelenebilir).
    await pool.query(`grant anon, authenticated, service_role to authenticator`)
    const c = await pool.connect()
    try {
      // doğrudan bağlantı (göç / SQL Editor): jeton yok, geçit yok
      for (const [, cagri] of IC_DENETIMLI) await c.query(`begin; select ${cagri}; rollback`)
      // servis rolü jetonuyla, geçit üzerinden
      await c.query('begin')
      await c.query('set local session authorization authenticator')
      await c.query(`select set_config('request.jwt.claims', '{"role":"service_role"}', true)`)
      await c.query('set local role service_role')
      for (const [, cagri] of IC_DENETIMLI) await c.query(`select ${cagri}`)
      await c.query('rollback')
      // geçit üzerinden ama jetonsuz / başka rolle: hibe olsa bile ret
      for (const iddia of [null, '{}', '{"role":"authenticated"}', '{"role":"anon"}', '{"role":"SERVICE_ROLE"}']) {
        await c.query('begin')
        await c.query('set local session authorization authenticator')
        if (iddia !== null) await c.query(`select set_config('request.jwt.claims', $1, true)`, [iddia])
        await c.query('set local role service_role')
        await expect(c.query(`select public.rpc_oturumlari_kapat($1)`, [PAZ]), String(iddia)).rejects.toThrow(/yalnız servis rolüne açıktır/)
        await c.query('rollback')
      }
    } finally {
      await c.query('rollback').catch(() => undefined)
      await c.query('reset session authorization').catch(() => undefined)
      c.release()
    }
    expect((await tek<{ s: Date | null }>(`select sessions_valid_after as s from public.profiles where id = $1`, [PAZ])).s).toBeNull()
  })

  it('taksit kalanlarının toplu yazımı iç denetimden sonra da aynı çalışır', async () => {
    const t = await tek<{ id: string; r: number | null }>(`select id, remaining_eur_cents as r from public.installments order by id limit 1`)
    try {
      await pool.query(`select public.bulk_set_installment_remaining($1::jsonb)`, [JSON.stringify([{ id: t.id, remaining: 12345 }])])
      expect((await tek<{ r: number }>(`select remaining_eur_cents as r from public.installments where id = $1`, [t.id])).r).toBe(12345)
      await pool.query(`select public.bulk_set_installment_remaining($1::jsonb)`, [JSON.stringify([{ id: t.id, remaining: null }])])
      expect((await tek<{ r: number | null }>(`select remaining_eur_cents as r from public.installments where id = $1`, [t.id])).r).toBeNull()
    } finally {
      await pool.query(`update public.installments set remaining_eur_cents = $2 where id = $1`, [t.id, t.r])
    }
  })

  // -------------------------------------------------------------------------
  // 5) Gece hesabı kilidi
  // -------------------------------------------------------------------------
  it('gece hesabı: aynı gün yalnız bir kez alınır; bırakılınca yeniden alınabilir', async () => {
    const al = async (gun: string) => (await tek<{ v: boolean }>(`select public.rpc_gece_hesabi_al($1::date) as v`, [gun])).v
    expect(await al('2026-12-22')).toBe(true)
    expect(await al('2026-12-22')).toBe(false)
    expect(await al('2026-12-23')).toBe(true)
    expect(await al('2026-12-23')).toBe(false)
    // yanlış günü bırakmak etkisizdir
    await pool.query(`select public.rpc_gece_hesabi_birak('2026-12-22'::date)`)
    expect(await al('2026-12-23')).toBe(false)
    await pool.query(`select public.rpc_gece_hesabi_birak('2026-12-23'::date)`)
    expect(await al('2026-12-23')).toBe(true)
    await expect(pool.query(`select public.rpc_gece_hesabi_al(null)`)).rejects.toThrow(/zorunlu/)
  })

  it('gece hesabı: eşzamanlı 12 çağrıdan tam biri alır', async () => {
    const s = await Promise.all(
      Array.from({ length: 12 }, () => tek<{ v: boolean }>(`select public.rpc_gece_hesabi_al('2027-01-05'::date) as v`)),
    )
    expect(s.filter((x) => x.v).length).toBe(1)
  })
})
