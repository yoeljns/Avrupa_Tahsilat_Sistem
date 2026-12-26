import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { Pool, types } from 'pg'

// TEST ARACI: gerçek Postgres'te (yerel, PG_TEST_SOCKET) Supabase benzeri bir
// veritabanı kurar — auth taslağı + roller, Supabase'in varsayılan hibeleri,
// TÜM göçler sırayla, dört kullanıcı ve gerçekçi hacimde sentetik veri.
// Üretimde KULLANILMAZ.

export const SOCKET = process.env.PG_TEST_SOCKET
export const PORT = parseInt(process.env.PG_TEST_PORT ?? '55432', 10)

types.setTypeParser(20, (v) => parseInt(v, 10)) // bigint → number (kuruşlar güvenli aralıkta)
types.setTypeParser(1082, (v) => v) // date → 'YYYY-MM-DD'

export const AUTH_STUB = `
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text unique);
-- Supabase'deki gibi: ayar hiç yokken de, işlem sonunda boş metne döndüğünde de NULL sayılır
create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub','')::uuid $$;
create or replace function auth.role() returns text language sql stable as
$$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role','anon') $$;
do $do$ begin
  if not exists (select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $do$;
`

/**
 * Supabase'in public şemasındaki VARSAYILAN hibeleri — göçlerden ÖNCE kurulur ki
 * yerel veritabanı canlıyla aynı yerden başlasın: postgres'in oluşturduğu her
 * tablo / fonksiyon / dizi üç API rolüne açık doğar. 0011_guvenlik.sql bunları
 * daraltır; ondan sonraki göçler gereken hibeyi AÇIKÇA vermek zorundadır.
 */
export const SUPABASE_VARSAYILAN_HIBELER = `
grant usage on schema public to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
`

export const KULLANICI = {
  YONETICI: '00000000-0000-0000-0000-00000000aa01',
  TAHSILAT: '00000000-0000-0000-0000-00000000aa02',
  PAZ: '00000000-0000-0000-0000-00000000aa03',
  PASIF: '00000000-0000-0000-0000-00000000aa04',
} as const

export const firmUuid = (k: number) => `00000000-0000-0000-0000-${k.toString(16).padStart(12, '0')}`

/** supabase/migrations altındaki göçler, numara sırasıyla. `sonuncu` verilirse ona kadar (dahil). */
export function gocler(sonuncu?: string): string[] {
  const hepsi = readdirSync(path.join(process.cwd(), 'supabase/migrations'))
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort()
  return sonuncu ? hepsi.filter((f) => f <= sonuncu) : hepsi
}

export function gocSql(dosya: string): string {
  return readFileSync(path.join(process.cwd(), 'supabase/migrations', dosya), 'utf8')
}

/** Boş veritabanı + auth taslağı + göçler + hibeler + dört kullanıcı. */
export async function testVeritabaniKur(ad: string, opts: { gocler?: string[] } = {}): Promise<Pool> {
  const p = new Pool({ host: SOCKET, port: PORT, user: 'postgres', database: 'postgres', max: 2 })
  await p.query(`drop database if exists ${ad}`)
  await p.query(`create database ${ad}`)
  await p.end()
  const pool = new Pool({ host: SOCKET, port: PORT, user: 'postgres', database: ad, max: 6 })
  await pool.query(AUTH_STUB)
  await pool.query(SUPABASE_VARSAYILAN_HIBELER)
  for (const f of opts.gocler ?? gocler()) await pool.query(gocSql(f))
  const { YONETICI, TAHSILAT, PAZ, PASIF } = KULLANICI
  await pool.query(
    `insert into auth.users (id, email) values ($1,'y@t.local'), ($2,'t@t.local'), ($3,'paz@t.local'), ($4,'pasif@t.local')`,
    [YONETICI, TAHSILAT, PAZ, PASIF],
  )
  await pool.query(
    `insert into public.profiles (id, email, full_name, role, is_active) values
      ($1,'y@t.local','Yönetici','yonetici',true),
      ($2,'t@t.local','Tahsilat','tahsilat_yoneticisi',true),
      ($3,'paz@t.local','Pazarlamacı','pazarlamaci',true),
      ($4,'pasif@t.local','Pasif','yonetici',false)`,
    [YONETICI, TAHSILAT, PAZ, PASIF],
  )
  return pool
}

/**
 * Sentetik veri: 60 firma (1-10 pazarlamacının, 60 = takip dışı '54 Ç03'),
 * 1500 irsaliye (tüm tipler, iptal, iade, 31/12), ~2700 taksit, 1200 ödeme
 * (KDV referanslı, ALC, tamamlanmamış dahil).
 */
export const SENTETIK_VERI = `
insert into public.firms (id, code_norm, code_raw, name, pazarlamaci_email)
select ('00000000-0000-0000-0000-' || lpad(to_hex(g), 12, '0'))::uuid,
       case when g = 60 then '54 Ç03' else '34 T' || lpad(g::text, 2, '0') end,
       case when g = 60 then '54 Ç03' else '34 T' || lpad(g::text, 2, '0') end,
       'FİRMA ' || g,
       case when g <= 10 then 'paz@t.local' else 'diger@t.local' end
from generate_series(1, 60) g;

insert into public.invoices (fis_no, firm_id, invoice_date, turu_raw, belge_no_raw, odeme_plani_raw,
                             amount_eur_cents, sale_type_auto, plan_parse_status, is_31_12, cancelled_at)
select 'AVI2026' || lpad(g::text, 9, '0'),
       ('00000000-0000-0000-0000-' || lpad(to_hex((g % 60) + 1), 12, '0'))::uuid,
       case when g % 89 = 0 then date '2026-12-31' else date '2026-01-02' + (g % 300) end,
       case when g % 97 = 0 then '(03) Toptan Satış İade İrsaliyesi' else '(08) Toptan Satış İrsaliyesi' end,
       '', '',
       10000 + (abs(hashtext('a' || g)) % 3000000),
       (array['PESIN','KONSINYE','KONSINYE_PESIN','KONSINYE','OTHER'])[1 + (g % 5)],
       'ok',
       g % 89 = 0,
       case when g % 53 = 0 then now() end
from generate_series(1, 1500) g;

insert into public.installments (invoice_id, firm_id, side, seq, due_date, amount_eur_cents, source, no_date_flag)
select i.id, i.firm_id,
       case when i.sale_type_auto = 'PESIN' then 'PESIN' else 'VADELI' end,
       s,
       case when i.sale_type_auto = 'PESIN' then i.invoice_date
            else (date_trunc('month', i.invoice_date) + (s || ' month')::interval + interval '4 day')::date end,
       case when s < k.n then i.amount_eur_cents / k.n
            else i.amount_eur_cents - (i.amount_eur_cents / k.n) * (k.n - 1) end,
       'auto_plan', s = 1 and i.sale_type_auto <> 'PESIN' and (abs(hashtext(i.fis_no)) % 17 = 0)
from public.invoices i
cross join lateral (select case when i.sale_type_auto = 'PESIN' then 1 else 1 + (abs(hashtext(i.fis_no)) % 4) end as n) k
cross join lateral generate_series(1, k.n) s
where i.sale_type_auto <> 'OTHER';

insert into public.payments (islem_kodu, sheet_side, firm_id, islem_tarihi, doviz_eur_cents,
                             is_alc, is_complete, is_kdv, kdv_fatura_referansi)
select 'ISL-' || g,
       case when g % 2 = 0 then 'PESIN' else 'VADELI' end,
       ('00000000-0000-0000-0000-' || lpad(to_hex(((g * 7) % 60) + 1), 12, '0'))::uuid,
       timestamptz '2026-01-10 00:00:00+00' + ((g % 250) || ' day')::interval,
       5000 + (abs(hashtext('p' || g)) % 2000000),
       g % 71 = 0,
       g % 67 <> 0,
       g % 23 = 0,
       case when g % 23 = 0 then right(lpad((((g * 7) % 60) + 60)::text, 9, '0'), 4) end
from generate_series(1, 1200) g;
`

/**
 * SENTETIK_VERI'de her firmanın tek tipi (dolayısıyla tek tarafı) vardır. Birleşik
 * görünümü sınamak için ilk 30 firmaya KARŞI taraftan da irsaliye eklenir:
 *   kendi tipi PEŞİN olana KONSİNYE; diğerlerine PEŞİN (takip dışı tipli firmalara
 *   dönüşümlü KONSİNYE PEŞİN). Motor önce peşinleri kapattığı için büyük tutarlı
 *   peşinler iki tarafta da kalan bırakır, küçükler kapanır (tek tarafı kapalı firma).
 * SENTETIK_VERI'den SONRA, hesaptan (runRecompute) ÖNCE yüklenir.
 */
export const IKI_TARAFLI_VERI = `
insert into public.invoices (fis_no, firm_id, invoice_date, turu_raw, belge_no_raw, odeme_plani_raw,
                             amount_eur_cents, sale_type_auto, plan_parse_status, is_31_12, cancelled_at)
select 'AVI2026' || lpad((900000 + g)::text, 9, '0'),
       ('00000000-0000-0000-0000-' || lpad(to_hex((g % 30) + 1), 12, '0'))::uuid,
       date '2026-01-05' + ((g * 11) % 290),
       '(08) Toptan Satış İrsaliyesi', '', '',
       case when (g % 30) % 3 = 0 then 4000000 + (abs(hashtext('k' || g)) % 5000000)
            else 20000 + (abs(hashtext('k' || g)) % 900000) end,
       case when g % 5 = 0 then 'KONSINYE'
            when g % 5 = 4 and (g / 30) % 2 = 0 then 'KONSINYE_PESIN'
            else 'PESIN' end,
       'ok', false, null
from generate_series(1, 240) g;

insert into public.installments (invoice_id, firm_id, side, seq, due_date, amount_eur_cents, source, no_date_flag)
select i.id, i.firm_id,
       case when i.sale_type_auto = 'PESIN' then 'PESIN' else 'VADELI' end,
       s,
       case when i.sale_type_auto = 'PESIN' then i.invoice_date
            else (date_trunc('month', i.invoice_date) + (s || ' month')::interval + interval '9 day')::date end,
       case when s < k.n then i.amount_eur_cents / k.n
            else i.amount_eur_cents - (i.amount_eur_cents / k.n) * (k.n - 1) end,
       'auto_plan', false
from public.invoices i
cross join lateral (select case when i.sale_type_auto = 'PESIN' then 1 else 1 + (abs(hashtext(i.fis_no)) % 3) end as n) k
cross join lateral generate_series(1, k.n) s
where i.fis_no >= 'AVI2026000900000';
`

/**
 * SQL'i verilen kullanıcı olarak çalıştırır (RLS geçerli). uid = null → anonim.
 * Her çağrı kendi işleminde yürür ve geri alınır. `ekIddia`: oturum jetonuna
 * eklenecek iddialar (ör. { iat: 1766400000 }).
 */
export async function kullaniciOlarak<T = Record<string, unknown>>(
  pool: Pool,
  uid: string | null,
  sql: string,
  params: unknown[] = [],
  ekIddia: Record<string, unknown> = {},
): Promise<T[]> {
  const c = await pool.connect()
  try {
    await c.query('begin')
    if (uid) {
      await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated', ...ekIddia })])
      await c.query('set local role authenticated')
    } else {
      await c.query('set local role anon')
    }
    const r = await c.query(sql, params)
    return r.rows as T[]
  } finally {
    await c.query('rollback').catch(() => undefined)
    c.release()
  }
}

/** Açık bir işlemin içinde sorgu çalıştıran işlev (bkz. geciciVeriyle) */
export type Sorgu = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>

/**
 * ELLE BOZULMUŞ VERİYLE sınama (ör. motorun hiç üretmediği eksi kalan): `hazirlik` veritabanı
 * sahibi olarak çalışır (RLS yok), ardından `is` içindeki sorgular verilen kullanıcı olarak
 * (RLS geçerli) AYNI işlemde yürür. Sonunda her şey geri alınır: veritabanı öteki testler için
 * değişmeden kalır.
 */
export async function geciciVeriyle<T>(pool: Pool, uid: string, hazirlik: (yaz: Sorgu) => Promise<void>, is: (sor: Sorgu) => Promise<T>): Promise<T> {
  const c = await pool.connect()
  const sor: Sorgu = async (sql, params = []) => (await c.query(sql, params)).rows
  try {
    await c.query('begin')
    await hazirlik(sor)
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })])
    await c.query('set local role authenticated')
    return await is(sor)
  } finally {
    await c.query('rollback').catch(() => undefined)
    c.release()
  }
}
