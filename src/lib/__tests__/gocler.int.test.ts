import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SENTETIK_VERI, SOCKET, gocSql, gocler, testVeritabaniKur } from './testVeritabani'

// Göç dosyalarını YENİDEN çalıştırmak (yerel Postgres):
//   PG_TEST_SOCKET=/tmp/pgs npx vitest run src/lib/__tests__/gocler.int.test.ts
//
// README (4. adım) ile "Veritabanı güncellemesi gerekli" kartı ne diyorsa burada o denenir:
//  1) 0003'ten son dosyaya kadar sırayla yeniden çalıştırmak hatasızdır ve hiçbir şeyi değiştirmez.
//  2) 0001 ve 0002, sonraki dosyalar uygulandıktan sonra hata verir; yarım iş bırakmaz.
// Yeni bir göç dosyası kendiliğinden bu denemeye girer.

const DB = 'tahsilat_gocler'
const HATA = 'cannot drop columns from view'

// Şemanın tamamı: fonksiyonlar, görünümler, tablolar, politikalar, dizinler, tetikleyiciler, hibeler.
// Sütunlar ada göre dizilir: 0003 bir sütunu silip yeniden ekler, tablodaki yeri değişir (önemsiz).
const SEMA_SQL = `
  select 'fonksiyon' as tur, p.oid::regprocedure::text as ad,
         concat_ws('|', md5(p.prosrc), p.prosecdef, p.provolatile, p.proconfig::text, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid),
                   (select string_agg(x::text, ',' order by x::text) from unnest(p.proacl) x), md5(obj_description(p.oid, 'pg_proc'))) as tanim
  from pg_proc p where p.pronamespace = 'public'::regnamespace
  union all
  select 'iliski ' || c.relkind::text, c.relname::text,
         concat_ws('|', c.relrowsecurity, c.reloptions::text, case when c.relkind = 'v' then md5(pg_get_viewdef(c.oid)) end,
                   (select string_agg(x::text, ',' order by x::text) from unnest(c.relacl) x),
                   (select string_agg(concat_ws(' ', a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attgenerated, pg_get_expr(d.adbin, d.adrelid)), ',' order by a.attname)
                    from pg_attribute a left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
                    where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped))
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'S')
  union all
  select 'kisit', conrelid::regclass::text || '.' || conname, pg_get_constraintdef(oid) from pg_constraint where connamespace = 'public'::regnamespace
  union all
  select 'dizin', indexname::text, indexdef from pg_indexes where schemaname = 'public'
  union all
  select 'politika', tablename || '.' || policyname, concat_ws('|', cmd, roles::text, qual, with_check) from pg_policies where schemaname = 'public'
  union all
  select 'tetikleyici', tgrelid::regclass::text || '.' || tgname, pg_get_triggerdef(t.oid)
  from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
  order by 1, 2`

describe.skipIf(!SOCKET)('göç dosyaları yeniden çalıştırılınca', () => {
  let pool: Pool

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB)
    await pool.query(SENTETIK_VERI)
  }, 120_000)

  afterAll(async () => {
    await pool?.end()
  })

  const sema = async () => (await pool.query<{ tur: string; ad: string; tanim: string }>(SEMA_SQL)).rows
  /** her tablonun içeriği (satır ve sütun sırasından bağımsız) */
  const kayitlar = async () => {
    const { rows: tablolar } = await pool.query<{ ad: string }>(`select relname as ad from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1`)
    const m: Record<string, string> = {}
    for (const { ad } of tablolar) {
      const { rows } = await pool.query<{ n: number; ozet: string | null }>(`select count(*)::int as n, md5(string_agg(to_jsonb(t)::text, '~' order by to_jsonb(t)::text)) as ozet from public."${ad}" t`)
      m[ad] = `${rows[0].n} ${rows[0].ozet}`
    }
    return m
  }

  it("0003'ten son dosyaya kadar sırayla: hata yok; şema, hibeler ve kayıtlar aynı", async () => {
    const [onceSema, onceKayit] = [await sema(), await kayitlar()]
    expect(onceSema.length).toBeGreaterThan(100)
    expect(onceKayit.installments).toMatch(/^2501 /)
    const dosyalar = gocler().filter((g) => g >= '0003')
    expect(dosyalar.length).toBe(gocler().length - 2)
    for (const g of dosyalar) await expect(pool.query(gocSql(g)), g).resolves.toBeDefined()
    expect(await sema()).toEqual(onceSema)
    expect(await kayitlar()).toEqual(onceKayit)
  }, 60_000)

  it('0001 ve 0002: zaten uygulanmış veritabanında hata verir ve hiçbir şeyi değiştirmez', async () => {
    const once = await sema()
    for (const g of gocler('0003').slice(0, 2)) {
      await expect(pool.query(gocSql(g)), g).rejects.toMatchObject({ code: '42P16', message: HATA })
    }
    expect(await sema()).toEqual(once)
  })
})

it('README ve güncelleme kartı bu hatayı ve ne yapılacağını söyler', () => {
  const oku = (yol: string) => readFileSync(path.join(process.cwd(), yol), 'utf8').replace(/\s+/g, ' ')
  const kart = oku('src/components/MigrationNeeded.tsx')
  expect(kart).toContain(HATA)
  expect(kart).toContain('0003 ile devam edin')
  const readme = oku('README.md')
  expect(readme).toContain('`' + HATA + '`')
  expect(readme).toContain('`0003` ve sonrası için bu güvenlidir')
  for (const metin of [kart, readme]) expect(metin).not.toMatch(/baştan sona[^.]*(iki|ikinci) kez/)
})
