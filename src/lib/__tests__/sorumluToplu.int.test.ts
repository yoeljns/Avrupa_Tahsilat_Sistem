import type { SupabaseClient } from '@supabase/supabase-js'
import type { Pool } from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createPgShim } from '@/lib/import/__tests__/pgShim'
import { KULLANICI, SENTETIK_VERI, SOCKET, firmUuid, gocSql, gocler, kullaniciOlarak, testVeritabaniKur } from './testVeritabani'

// 0014_sorumlu_toplu.sql (yerel Postgres):
//   PG_TEST_SOCKET=/tmp/pgs npx vitest run src/lib/__tests__/sorumluToplu.int.test.ts
//
//  1) Göç iki kez çalışır; eski fonksiyon (0009) aynen durur.
//  2) Toplu atama: tek işlem, firma başına denetim kaydı; aynı liste ikinci kez → 0 değişiklik.
//  3) Ret nedenleri (firma_yok, hedef_gecersiz, veri_degisti): HİÇBİR firma değişmez, kayıt düşmez.
//  4) Bozuk girdi (boş, 1000'den çok, eksik alan, aynı firma iki kez) hata verir.
//  5) Tetikleyici: sorumlu e-postası hangi yoldan yazılırsa yazılsın düzelir; hiçbir yazma reddedilmez,
//     ek izin de istemez.
//  6) Atamadan sonra her pazarlamacı YALNIZ kendi firmalarını görür (iki ayrı oturum).
//  7) Yetki: yalnız servis rolü.
//  8) Süren bir irsaliye içe aktarımı (yabancı anahtar kilidi) atamayı bekletmez; süren başka bir
//     firma güncellemesi bekletir.

const DB = 'tahsilat_sorumlu_toplu'
const { YONETICI, TAHSILAT, PAZ } = KULLANICI
const PAZ2 = '00000000-0000-0000-0000-00000000aa21'
const PASIF_PAZ = '00000000-0000-0000-0000-00000000aa22'

interface Yanit {
  ok: boolean
  neden?: string
  degisen?: number
  ayni?: number
  firmalar?: string[]
  epostalar?: string[]
}
interface Atama {
  firm_id: string | null
  email: string | null
  eski: string | null
}

describe.skipIf(!SOCKET)('0014: sorumluların toplu atanması', () => {
  let pool: Pool
  let admin: SupabaseClient

  const ata = async (atamalar: unknown): Promise<Yanit> => {
    const { data, error } = await admin.rpc('rpc_sorumlu_toplu_ata', { p_atamalar: atamalar, p_actor_id: YONETICI, p_actor_email: 'y@t.local' })
    if (error) throw new Error(error.message)
    return data as Yanit
  }
  const sorumlular = async (...no: number[]): Promise<(string | null)[]> => {
    const { rows } = await pool.query<{ e: string | null }>(
      `select f.pazarlamaci_email as e from unnest($1::uuid[]) with ordinality u(id, sira) join public.firms f on f.id = u.id order by u.sira`,
      [no.map(firmUuid)],
    )
    return rows.map((r) => r.e)
  }
  const kayitlar = async () =>
    (
      await pool.query(
        `select entity_type, entity_id, field, old_value, new_value, reason, actor_id, actor_email from public.audit_log
         where action = 'SORUMLU_ATAMA' order by entity_id`,
      )
    ).rows
  /** Bütün sorumluların parmak izi: "hiçbir şey değişmedi" demenin en kısa yolu */
  const iz = async () =>
    (await pool.query<{ v: string }>(`select md5(string_agg(id::text || coalesce(pazarlamaci_email, '-') || updated_at::text, ',' order by id)) as v from public.firms`)).rows[0].v
  const gorunen = async (uid: string) => (await kullaniciOlarak<{ k: string }>(pool, uid, 'select code_norm as k from public.firms order by 1')).map((r) => r.k)

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB)
    await pool.query(SENTETIK_VERI)
    await pool.query(`insert into auth.users (id, email) values ($1, 'paz2@t.local'), ($2, 'pasifpaz@t.local')`, [PAZ2, PASIF_PAZ])
    await pool.query(
      `insert into public.profiles (id, email, full_name, role, is_active) values
        ($1, 'paz2@t.local', 'İkinci Pazarlamacı', 'pazarlamaci', true),
        ($2, 'pasifpaz@t.local', 'Ayrılan Pazarlamacı', 'pazarlamaci', false)`,
      [PAZ2, PASIF_PAZ],
    )
    admin = createPgShim(pool) as unknown as SupabaseClient
  })
  beforeEach(async () => {
    await pool.query(`update public.firms set pazarlamaci_email = null`)
    await pool.query(`delete from public.audit_log`)
  })
  afterAll(async () => {
    await pool?.end()
  })

  it('göç yinelenebilir; 0009 fonksiyonu ve tablo aynen durur', async () => {
    const govde = async () => (await pool.query(`select md5(prosrc) as m from pg_proc where oid = 'public.rpc_sorumlu_ata(uuid[],text,uuid,text)'::regprocedure`)).rows[0].m
    const once = await govde()
    // Bir göç tek başına değil, kendisinden sonrakilerle birlikte yinelenir
    const sonrakiler = gocler().filter((f) => f >= '0014_sorumlu_toplu.sql')
    expect(sonrakiler[0]).toBe('0014_sorumlu_toplu.sql')
    for (const f of sonrakiler) await pool.query(gocSql(f))
    expect(await govde()).toBe(once)
    const { rows } = await pool.query(`select tgname from pg_trigger where tgrelid = 'public.firms'::regclass and not tgisinternal and tgname = 'firms_sorumlu_duzle'`)
    expect(rows).toHaveLength(1)
  })

  it('listeyi tek işlemde yazar, firma başına bir denetim kaydı düşer; ikinci kez hiçbir şey değişmez', async () => {
    const liste: Atama[] = [
      { firm_id: firmUuid(3), email: '  PAZ@T.local ', eski: null }, // büyük harf ve boşluk düzelir
      { firm_id: firmUuid(1), email: 'paz2@t.local', eski: '' }, // '' ile null aynı: "sorumlu yok"
      { firm_id: firmUuid(2), email: 'paz@t.local', eski: null },
    ]
    expect(await ata(liste)).toEqual({ ok: true, degisen: 3, ayni: 0 })
    expect(await sorumlular(1, 2, 3, 4)).toEqual(['paz2@t.local', 'paz@t.local', 'paz@t.local', null])
    const kisi = { entity_type: 'firma', field: 'sorumlu', old_value: null, reason: 'Toplu atama (liste)', actor_id: YONETICI, actor_email: 'y@t.local' }
    expect(await kayitlar()).toEqual([
      { ...kisi, entity_id: '34 T01', new_value: 'paz2@t.local' },
      { ...kisi, entity_id: '34 T02', new_value: 'paz@t.local' },
      { ...kisi, entity_id: '34 T03', new_value: 'paz@t.local' },
    ])

    const once = await iz()
    expect(await ata(liste)).toEqual({ ok: true, degisen: 0, ayni: 3 }) // "eski" artık tutmuyor ama hedef zaten yerinde
    expect(await iz()).toBe(once)
    expect(await kayitlar()).toHaveLength(3)
  })

  it('başkasına atanmış firma, önizlemede görünen sorumluyla gelirse değişir (eski → yeni kayda geçer)', async () => {
    await pool.query(`update public.firms set pazarlamaci_email = 'paz@t.local' where id = $1`, [firmUuid(5)])
    expect(
      await ata([
        { firm_id: firmUuid(5), email: 'paz2@t.local', eski: 'paz@t.local' },
        { firm_id: firmUuid(6), email: 'paz2@t.local', eski: null },
      ]),
    ).toEqual({ ok: true, degisen: 2, ayni: 0 })
    expect((await kayitlar()).map((k) => [k.entity_id, k.old_value, k.new_value])).toEqual([
      ['34 T05', 'paz@t.local', 'paz2@t.local'],
      ['34 T06', null, 'paz2@t.local'],
    ])
  })

  it.each([
    ['firma artık yok', { firm_id: firmUuid(999), email: 'paz@t.local', eski: null }, { neden: 'firma_yok', firmalar: [firmUuid(999)] }],
    ['hedef pasif pazarlamacı', { firm_id: firmUuid(8), email: 'pasifpaz@t.local', eski: null }, { neden: 'hedef_gecersiz', epostalar: ['pasifpaz@t.local'] }],
    ['hedef yönetici hesabı', { firm_id: firmUuid(8), email: 't@t.local', eski: null }, { neden: 'hedef_gecersiz', epostalar: ['t@t.local'] }],
    ['hedefin hesabı yok', { firm_id: firmUuid(8), email: 'yok@t.local', eski: null }, { neden: 'hedef_gecersiz', epostalar: ['yok@t.local'] }],
    ['sorumlu arada değişmiş', { firm_id: firmUuid(9), email: 'paz@t.local', eski: null }, { neden: 'veri_degisti', firmalar: [firmUuid(9)] }],
    ['önizlemede dolu görünen sorumlu artık boş', { firm_id: firmUuid(8), email: 'paz@t.local', eski: 'paz2@t.local' }, { neden: 'veri_degisti', firmalar: [firmUuid(8)] }],
  ])('%s → hiçbir firma değişmez, denetim kaydı düşmez', async (_ad, bozuk, beklenen) => {
    await pool.query(`update public.firms set pazarlamaci_email = 'paz2@t.local' where id = $1`, [firmUuid(9)])
    const once = await iz()
    const saglam = [1, 2, 3].map((n) => ({ firm_id: firmUuid(n), email: 'paz@t.local', eski: null }))
    expect(await ata([...saglam, bozuk])).toEqual({ ok: false, ...beklenen })
    expect(await iz()).toBe(once)
    expect(await kayitlar()).toEqual([])
  })

  it('bozuk girdi hata verir, hiçbir şey yazılmaz', async () => {
    const saglam = { firm_id: firmUuid(1), email: 'paz@t.local', eski: null }
    const once = await iz()
    await expect(ata([])).rejects.toThrow('1 ile 1000 arasında')
    await expect(ata({})).rejects.toThrow('1 ile 1000 arasında')
    await expect(ata(null)).rejects.toThrow('1 ile 1000 arasında')
    await expect(ata(Array.from({ length: 1001 }, () => saglam))).rejects.toThrow('1 ile 1000 arasında')
    await expect(ata([{ ...saglam, firm_id: null }])).rejects.toThrow('firm_id ve email gerekir')
    await expect(ata([{ ...saglam, email: '  ' }])).rejects.toThrow('firm_id ve email gerekir') // toplu boşaltma yok
    await expect(ata([saglam, saglam])).rejects.toThrow('aynı firma birden çok kez')
    await expect(ata([{ ...saglam, firm_id: 'x' }])).rejects.toThrow('uuid')
    expect(await iz()).toBe(once)
    expect(await kayitlar()).toEqual([])
  })

  it('tetikleyici: her yazma yolunda kenar boşluğu atılır, harf küçülür, boş metin NULL olur', async () => {
    const yaz = (n: number, e: string | null) => pool.query(`update public.firms set pazarlamaci_email = $2 where id = $1`, [firmUuid(n), e])
    await yaz(1, '  Ali@T.LOCAL ')
    await yaz(2, '\u00a0ayse@t.local\t\r\n') // Excel'den kopyalanan bölünemez boşluk
    await yaz(3, '   ')
    await yaz(4, 'herhangi bir yazı') // e-posta olmayan değer REDDEDİLMEZ (içe aktarma durmasın)
    expect(await sorumlular(1, 2, 3, 4)).toEqual(['ali@t.local', 'ayse@t.local', null, 'herhangi bir yazı'])

    // yeni satır (bayi listesi içe aktarımı) da düzelir
    await pool.query(`insert into public.firms (id, code_norm, code_raw, name, pazarlamaci_email) values ($1, '34 T77', '34 T77', 'FİRMA 77', ' PAZ@T.local')`, [firmUuid(77)])
    expect(await sorumlular(77)).toEqual(['paz@t.local'])
    await pool.query(`delete from public.firms where id = $1`, [firmUuid(77)])

    // sorumluya dokunmayan güncelleme tetikleyiciyi çalıştırmaz: eski, düzensiz bir kayıt olduğu gibi kalır
    await pool.query(`alter table public.firms disable trigger firms_sorumlu_duzle`)
    await yaz(5, 'PAZ@T.local ')
    await pool.query(`alter table public.firms enable trigger firms_sorumlu_duzle`)
    await pool.query(`update public.firms set city = 'İZMİR' where id = $1`, [firmUuid(5)])
    expect(await sorumlular(5)).toEqual(['PAZ@T.local '])
    // …ve toplu atama onu "zaten atanmış" sayar (karşılaştırma düzeltilmiş hâliyle yapılır)
    expect(await ata([{ firm_id: firmUuid(5), email: 'paz@t.local', eski: 'paz@t.local' }])).toEqual({ ok: true, degisen: 0, ayni: 1 })
  })

  it('tetikleyici ek izin istemez: yardımcı fonksiyonu çalıştıramayan rol de yazar; sonuç fonksiyonunkiyle aynıdır', async () => {
    const c = await pool.connect()
    try {
      await c.query('begin')
      await c.query('revoke all on function public.sorumlu_eposta_duzle(text), public.firms_sorumlu_duzle() from service_role')
      // Uygulamanın bugünkü yazma yolları, servis rolüyle: ekleme, upsert ve doğrudan güncelleme
      await c.query('set local role service_role')
      await c.query(`insert into public.firms (code_norm, code_raw, name, pazarlamaci_email) values ('34 T78', '34 T78', 'FİRMA 78', ' PAZ@T.local')`)
      await c.query(
        `insert into public.firms (code_norm, code_raw, name, pazarlamaci_email) values ('34 T78', '34 T78', 'FİRMA 78', 'PAZ2@T.local ')
         on conflict (code_norm) do update set pazarlamaci_email = excluded.pazarlamaci_email`,
      )
      const oku = async () => (await c.query<{ e: string | null }>(`select pazarlamaci_email as e from public.firms where code_norm = '34 T78'`)).rows[0].e
      expect(await oku()).toBe('paz2@t.local')
      await c.query('reset role')
      for (const e of ['Paz@T.Local', '\t ALI@x.Y\u00a0\r\n', 'iç boşluk kalır', ' \u00a0 ', '', null]) {
        await c.query(`update public.firms set pazarlamaci_email = $1 where code_norm = '34 T78'`, [e])
        expect(await oku(), String(e)).toBe((await c.query('select public.sorumlu_eposta_duzle($1) as v', [e])).rows[0].v)
      }
    } finally {
      await c.query('rollback')
      c.release()
    }
  })

  it('atamadan hemen sonra her pazarlamacı yalnız kendi firmalarını görür', async () => {
    expect(await gorunen(PAZ)).toEqual([])
    expect(await gorunen(PAZ2)).toEqual([])
    await ata([
      { firm_id: firmUuid(11), email: 'paz@t.local', eski: null },
      { firm_id: firmUuid(12), email: 'paz@t.local', eski: null },
      { firm_id: firmUuid(13), email: 'paz2@t.local', eski: null },
    ])
    expect(await gorunen(PAZ)).toEqual(['34 T11', '34 T12'])
    expect(await gorunen(PAZ2)).toEqual(['34 T13'])
    expect(await gorunen(TAHSILAT)).toHaveLength(60)
  })

  it('kilit: irsaliye ekleyen işlemi beklemez, aynı firmayı güncelleyen işlemi bekler', async () => {
    const [suren, atayan] = [await pool.connect(), await pool.connect()]
    const cagir = () =>
      atayan.query(`select public.rpc_sorumlu_toplu_ata($1::jsonb, null, 'y@t.local') as r`, [JSON.stringify([{ firm_id: firmUuid(1), email: 'paz@t.local', eski: null }])])
    try {
      await atayan.query(`set lock_timeout = '300ms'`)
      await suren.query('begin')
      const eklenen = await suren.query(
        `insert into public.installments (invoice_id, firm_id, side, seq, due_date, amount_eur_cents, source, remaining_eur_cents)
         select invoice_id, firm_id, side, 99, due_date, 100, source, 100 from public.installments where firm_id = $1 limit 1 returning id`,
        [firmUuid(1)],
      )
      expect(eklenen.rowCount).toBe(1) // yabancı anahtar denetimi firmanın satırını kilitledi
      expect((await cagir()).rows[0].r).toEqual({ ok: true, degisen: 1, ayni: 0 })
      await suren.query('rollback')

      await suren.query('begin')
      await suren.query(`update public.firms set city = 'BURSA' where id = $1`, [firmUuid(1)])
      await expect(cagir()).rejects.toThrow('lock timeout')
    } finally {
      await suren.query('rollback')
      await atayan.query('reset lock_timeout')
      suren.release()
      atayan.release()
    }
  })

  it('yalnız servis rolü çağırabilir', async () => {
    const cagri = `select public.rpc_sorumlu_toplu_ata('[]'::jsonb, null, null)`
    for (const uid of [YONETICI, TAHSILAT, PAZ]) await expect(kullaniciOlarak(pool, uid, cagri)).rejects.toThrow('permission denied')
    await expect(kullaniciOlarak(pool, YONETICI, `select public.sorumlu_eposta_duzle('x')`)).rejects.toThrow('permission denied')
  })
})
