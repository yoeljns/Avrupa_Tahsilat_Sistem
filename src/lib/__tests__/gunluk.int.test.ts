import type { Pool, PoolClient } from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { GunlukIsler } from '@/lib/gunluk/kart'
import type { YedekYonetimi } from '@/lib/yedek/yonetim'
import { KULLANICI, SOCKET, gocSql, kullaniciOlarak, testVeritabaniKur } from './testVeritabani'

// 0015_yedek_uyari.sql: ayar, yedek kayıtları, uyarı yanıtları (yerel Postgres):
//   PG_TEST_SOCKET=/var/run/postgresql npx vitest run src/lib/__tests__/gunluk.int.test.ts
//
//  1) Göç iki kez çalışır; yöneticinin ayarı ve kayıtlar aynen kalır.
//  2) Kim ne okur: alıcı adreslerini (ayarda ve denetim kaydında) ve hata nedenlerini yalnız yönetici;
//     pazarlamacı hiçbir şey.
//  3) Ayar yazma: değişen alan başına bir denetim kaydı; arada değiştiyse hiçbir şey yazılmaz;
//     var olan saat başlangıcını korur, yeni saat ve yeni açılan gün şimdi başlar.
//  4) Kapatılmış hesap ve pazarlamacı yedek alıcısı olamaz; hesabı kapatılan kişi listeden çıkar.
//  5) Yedek alma: bir dilimi (ya da elle yedeği) aynı anda iki çağrı alamaz; yarıda kalan devralınır; deneme sınırı.
//  6) Servis fonksiyonlarının yetkisi: guvenlik.int.test.ts

const DB = 'tahsilat_gunluk'
const { YONETICI, TAHSILAT, PAZ, PASIF } = KULLANICI
const TABLOLAR = ['gunluk_ayar', 'yedekler', 'uyari_yanitlari']

interface Ayar {
  dilimler: { saat: string; baslangic: string }[]
  gun_baslangic: Record<string, string>
  alicilar: string[]
  updated_at: Date
  [k: string]: unknown
}

describe.skipIf(!SOCKET)('0015: günlük yedek ve irsaliye uyarısı', () => {
  let pool: Pool

  const ayar = async (): Promise<Ayar> => (await pool.query('select * from public.gunluk_ayar')).rows[0]
  /** Uygulamanın yaptığı gibi: servis rolüyle */
  const servis = async <T>(is: (c: PoolClient) => Promise<T>): Promise<T> => {
    const c = await pool.connect()
    try {
      await c.query('begin')
      await c.query('set local role service_role')
      const sonuc = await is(c)
      await c.query('commit')
      return sonuc
    } catch (e) {
      await c.query('rollback')
      throw e
    } finally {
      c.release()
    }
  }
  const yaz = (degisen: Record<string, unknown>, beklenen: string | null = null) =>
    servis(async (c) => (await c.query(`select public.rpc_gunluk_ayar_yaz($1::jsonb, $2::timestamptz, $3::uuid, 'y@t.local') as v`, [JSON.stringify(degisen), beklenen, YONETICI])).rows[0].v)
  const al = (gun: string, dilim: string | null, enCok = 4, takilma = 10) =>
    servis(async (c) => (await c.query(`select public.rpc_yedek_al($1::date, $2, $3, $4, 'sistem') as v`, [gun, dilim, enCok, takilma])).rows[0].v)
  const isler = async (uid: string, gun: string) =>
    (await kullaniciOlarak<{ v: GunlukIsler | null }>(pool, uid, 'select public.rpc_gunluk_isler($1) as v', [gun]))[0].v
  const yonetim = async (uid: string) => (await kullaniciOlarak<{ v: YedekYonetimi | null }>(pool, uid, 'select public.rpc_yedek_yonetimi() as v'))[0].v
  const denetim = async (islem: string) =>
    (await pool.query('select entity_type, entity_id, field, old_value, new_value, actor_id, actor_email from public.audit_log where action = $1 order by id', [islem])).rows
  const yedek = async (id: string) => (await pool.query('select * from public.yedekler where id = $1', [id])).rows[0]

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB)
  })
  beforeEach(async () => {
    await pool.query(`truncate public.yedekler, public.uyari_yanitlari, public.audit_log, public.import_batches restart identity cascade`)
    await pool.query(`update public.gunluk_ayar set gunler = '{1,2,3,4,5,6,7}', bekleme_dk = 15, ses = true, uyari_rolleri = '{tahsilat_yoneticisi}', hatirlatma_eposta = false,
                        alicilar = '{}', gun_baslangic = '{}', updated_at = '2026-01-01T00:00:00.123456Z', updated_by = null,
                        dilimler = '[{"saat": "12:00", "baslangic": "2026-01-01T00:00:00Z"}, {"saat": "18:30", "baslangic": "2026-01-01T00:00:00Z"}]'`)
  })
  afterAll(async () => {
    await pool?.end()
  })

  it('göç iki kez çalışır: ayar, kayıtlar ve hibeler değişmez', async () => {
    await yaz({ bekleme_dk: 30, alicilar: ['a@t.local'] })
    await al('2026-12-25', '12:00')
    const once = { ayar: await ayar(), yedek: (await pool.query('select * from public.yedekler')).rows }
    await pool.query(gocSql('0015_yedek_uyari.sql'))
    expect({ ayar: await ayar(), yedek: (await pool.query('select * from public.yedekler')).rows }).toEqual(once)
    await pool.query(`update public.gunluk_ayar set ses = ses`)
  })

  it('ilk kurulum: 12:00 ve 18:30, her gün, 15 dk, ses açık, yalnız tahsilat yöneticisi, hatırlatma kapalı, alıcı yok', async () => {
    const taze = await testVeritabaniKur(`${DB}_taze`)
    try {
      const a = (await taze.query('select * from public.gunluk_ayar')).rows
      expect(a).toHaveLength(1)
      expect(a[0]).toMatchObject({ gunler: [1, 2, 3, 4, 5, 6, 7], bekleme_dk: 15, ses: true, uyari_rolleri: ['tahsilat_yoneticisi'], hatirlatma_eposta: false, alicilar: [], gun_baslangic: {} })
      expect(a[0].dilimler.map((d: { saat: string }) => d.saat)).toEqual(['12:00', '18:30'])
      // Başlangıç = göçün uygulandığı an: geçmiş dilimler için yedek ve uyarı istenmez
      for (const d of a[0].dilimler) expect(Math.abs(Date.parse(d.baslangic) - Date.now())).toBeLessThan(60_000)

      // Supabase'deki gibi depolama şeması varken: yedeklerin durduğu alan özeldir, sonradan açılmışsa kapanır
      await taze.query('create schema storage; create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint)')
      const kovalar = async () => (await taze.query('select id, name, public, file_size_limit::int as sinir from storage.buckets')).rows
      await taze.query(gocSql('0015_yedek_uyari.sql'))
      expect(await kovalar()).toEqual([{ id: 'yedekler', name: 'yedekler', public: false, sinir: 50 * 1024 * 1024 }])
      await taze.query('update storage.buckets set public = true')
      await taze.query(gocSql('0015_yedek_uyari.sql'))
      expect((await kovalar())[0].public).toBe(false)
    } finally {
      await taze.end()
    }
  })

  it('kim ne okur: ayar ve yedek kayıtları yalnız yöneticide; pazarlamacı ve pasif hesap hiçbir satır görmez', async () => {
    await yaz({ alicilar: ['a@t.local'] })
    await al('2026-12-25', '12:00')
    await pool.query(`insert into public.uyari_yanitlari (dilim_zamani, kullanici, eposta, secim) values (now(), $1, 't@t.local', 'yapiliyor')`, [TAHSILAT])
    const gorunen = async (uid: string) =>
      Promise.all(TABLOLAR.map(async (t) => (await kullaniciOlarak<{ n: number }>(pool, uid, `select count(*)::int as n from public.${t}`))[0].n))
    expect(await gorunen(YONETICI)).toEqual([1, 1, 1])
    expect(await gorunen(TAHSILAT)).toEqual([0, 0, 1])
    expect(await gorunen(PAZ)).toEqual([0, 0, 0])
    expect(await gorunen(PASIF)).toEqual([0, 0, 0])
    const yazabilir = (await pool.query(`select t from unnest($1::text[]) t where has_table_privilege('authenticated', 'public.' || t, 'insert, update, delete, truncate')
                                            or has_table_privilege('anon', 'public.' || t, 'select, insert, update, delete, truncate')`, [TABLOLAR])).rows
    expect(yazabilir).toEqual([])
  })

  it('denetim kaydı: alıcı adreslerini taşıyan satırı yalnız yönetici görür; öteki satırlar eskisi gibi', async () => {
    await yaz({ alicilar: ['a@t.local'], bekleme_dk: 20 })
    await pool.query(`insert into public.audit_log (actor_email, entity_type, entity_id, action) values ('y@t.local', 'kullanici', 'x', 'PASIFLESTIRME')`)
    const gorunen = async (uid: string) => (await kullaniciOlarak<{ ad: string }>(pool, uid, `select coalesce(field, action) as ad from public.audit_log order by 1`)).map((x) => x.ad)
    expect(await gorunen(YONETICI)).toEqual(['PASIFLESTIRME', 'alicilar', 'bekleme_dk'])
    expect(await gorunen(TAHSILAT)).toEqual(['PASIFLESTIRME', 'bekleme_dk'])
    for (const uid of [PAZ, PASIF]) expect(await gorunen(uid)).toEqual([])
  })

  it('rpc_gunluk_isler: yönetim rolleri görür; alıcı adresi hiç, hata metinleri yalnız yöneticiye döner', async () => {
    await yaz({ alicilar: ['gizli@t.local', 'gizli2@t.local'] })
    const y = await al('2026-12-25', '12:00')
    await pool.query(`update public.yedekler set durum = 'hata', hata = 'gizli neden', hatirlatma_hatasi = 'gizli neden 2', alici_sayisi = 2, bitti = now() where id = $1`, [y.id])
    await al('2026-12-25', null)
    await al('2026-12-16', '12:00')
    for (const uid of [YONETICI, TAHSILAT]) {
      const v = (await isler(uid, '2026-12-25'))!
      expect(v.ayar).toEqual({ dilimler: (await ayar()).dilimler, gunler: [1, 2, 3, 4, 5, 6, 7], gun_baslangic: {}, bekleme_dk: 15, ses: true, uyari_rolleri: ['tahsilat_yoneticisi'], hatirlatma_eposta: false, alici_sayisi: 2 })
      // elle alınan ve 8 günden eski yedek kartta yoktur
      expect(v.yedekler).toHaveLength(1)
      expect(v.yedekler[0]).toMatchObject({ gun: '2026-12-25', dilim: '12:00', durum: 'hata', deneme: 1, alici_sayisi: 2, hata: uid === YONETICI ? 'gizli neden' : null, hatirlatma_hatasi: uid === YONETICI ? 'gizli neden 2' : null })
      expect(JSON.stringify(v)).not.toContain('gizli@')
    }
    // Haftada bir gün: bir önceki dilim 8 gün geride kalabilir. Sıra: en yeni önce
    await al('2026-12-17', '18:30')
    await al('2026-12-25', '18:30')
    expect((await isler(TAHSILAT, '2026-12-25'))!.yedekler.map((x) => [x.gun, x.dilim])).toEqual([['2026-12-25', '18:30'], ['2026-12-25', '12:00'], ['2026-12-17', '18:30']])
    expect(await isler(PAZ, '2026-12-25')).toBeNull()
    expect(await isler(PASIF, '2026-12-25')).toBeNull()
    await expect(kullaniciOlarak(pool, YONETICI, 'select public.rpc_gunluk_isler(null)')).rejects.toThrow('gün zorunlu')
  })

  it('rpc_gunluk_isler: yalnız onaylanmış irsaliye yüklemeleri; son yükleme ne kadar eski olursa olsun gelir', async () => {
    const ekle = (kind: string, status: string, at: string | null, kim = 'k@t.local') =>
      pool.query(`insert into public.import_batches (kind, status, uploaded_by, committed_at) values ($1, $2, $3, $4)`, [kind, status, kim, at])
    await ekle('irsaliye', 'committed', '2026-11-01T10:00:00Z', 'eski@t.local')
    expect(await isler(TAHSILAT, '2026-12-25')).toMatchObject({ irsaliyeler: [], son_irsaliye: { kim: 'eski@t.local' } })
    expect((await isler(TAHSILAT, '2026-11-09'))!.irsaliyeler).toHaveLength(1)
    expect((await isler(TAHSILAT, '2026-11-10'))!.irsaliyeler).toHaveLength(0)
    await ekle('odemeler', 'committed', '2026-12-25T10:00:00Z')
    await ekle('irsaliye', 'preview', null)
    await ekle('irsaliye', 'committed', '2026-12-25T11:00:00Z', 'b@t.local')
    await ekle('irsaliye', 'committed', '2026-12-24T09:30:00Z', 'a@t.local')
    const v = (await isler(TAHSILAT, '2026-12-25'))!
    expect(v.irsaliyeler.map((i) => [i.kim, Date.parse(i.at)])).toEqual([
      ['a@t.local', Date.parse('2026-12-24T09:30:00Z')],
      ['b@t.local', Date.parse('2026-12-25T11:00:00Z')],
    ])
    expect(v.son_irsaliye?.kim).toBe('b@t.local')
  })

  it('rpc_gunluk_isler: kişi başına son yanıt, kendi yanıtı işaretli', async () => {
    const yanit = (uid: string, eposta: string, secim: string, at: string) =>
      pool.query(`insert into public.uyari_yanitlari (dilim_zamani, kullanici, eposta, secim, at) values ('2026-12-25T09:00:00Z', $1, $2, $3, $4)`, [uid, eposta, secim, at])
    await yanit(TAHSILAT, 't@t.local', 'yapiliyor', '2026-12-25T09:01:00Z')
    await yanit(TAHSILAT, 't@t.local', 'simdi_yukle', '2026-12-25T09:20:00Z')
    await yanit(YONETICI, 'y@t.local', 'yapiliyor', '2026-12-25T09:05:00Z')
    await yanit(YONETICI, 'y@t.local', 'yapiliyor', '2026-12-01T09:05:00Z')
    await yanit(PASIF, 'eski@t.local', 'yapiliyor', '2026-12-16T23:59:00Z')
    const ozet = async (uid: string) => (await isler(uid, '2026-12-25'))!.yanitlar.map((y) => [y.eposta, y.secim, y.ben])
    expect(await ozet(TAHSILAT)).toEqual([['t@t.local', 'simdi_yukle', true], ['y@t.local', 'yapiliyor', false]])
    expect(await ozet(YONETICI)).toEqual([['t@t.local', 'simdi_yukle', false], ['y@t.local', 'yapiliyor', true]])
  })

  it('rpc_yedek_yonetimi: yalnız yönetici; alıcılar, son yedekler (elle alınanlar dahil), önerilecek kişiler, etkin hesapların alan adları', async () => {
    await yaz({ alicilar: ['b@t.local', 'a@t.local'] })
    const y = await al('2026-12-25', null)
    await pool.query(`update public.yedekler set durum = 'saklandi', dosyalar = '[{"ad": "x.xlsx", "yol": "gizli/yol", "boyut": 12}, {"ad": "a.xlsx", "yol": "gizli/yol2", "boyut": 3}]' where id = $1`, [y.id])
    const v = (await yonetim(YONETICI))!
    expect(v.ayar).toMatchObject({ saatler: ['12:00', '18:30'], alicilar: ['a@t.local', 'b@t.local'], bekleme_dk: 15, updated_by: 'y@t.local' })
    expect(v.ayar).not.toHaveProperty('dilimler')
    expect(v.ayar).not.toHaveProperty('gun_baslangic')
    expect(v.yedekler).toHaveLength(1)
    expect(v.yedekler[0]).toMatchObject({ id: y.id, gun: '2026-12-25', dilim: null, durum: 'saklandi', silindi: false, dosyalar: [{ ad: 'x.xlsx', boyut: 12 }, { ad: 'a.xlsx', boyut: 3 }] })
    expect(JSON.stringify(v)).not.toContain('gizli/yol')
    expect(v.alan_adlari).toEqual(['t.local'])
    // Alıcı olarak yalnız bütün firmaları zaten gören etkin hesaplar önerilir (pazarlamacı ve pasif hesap değil)
    expect(v.kisiler).toEqual([
      { ad: 'Yönetici', eposta: 'y@t.local', rol: 'yonetici' },
      { ad: 'Tahsilat', eposta: 't@t.local', rol: 'tahsilat_yoneticisi' },
    ])
    for (const uid of [TAHSILAT, PAZ, PASIF]) expect(await yonetim(uid)).toBeNull()
  })

  it('rpc_yedek_yonetimi: son 61 günün yedekleri, kaç tane olursa olsun; en yeni önce, uyarıları ve hatalarıyla', async () => {
    await pool.query(`insert into public.yedekler (gun, dilim, durum, baslatan, created_at, ozet, hatirlatma_hatasi)
      select date '2026-01-01' + g / 4, lpad((g % 4)::text, 2, '0') || ':00', 'gonderildi', 'sistem', now() - g * interval '6 hours',
             jsonb_build_object('uyari', case when g = 0 then 'yarım aktarma' end), case when g = 1 then 'kota' end
      from generate_series(0, 250) g`)
    const { yedekler } = (await yonetim(YONETICI))!
    // 61 gün × 4 dilim; dosyası henüz silinmemiş (60 gün) hiçbir yedek listeden düşmez
    expect(yedekler).toHaveLength(61 * 4)
    expect(yedekler.map((x) => x.created_at)).toEqual(yedekler.map((x) => x.created_at).sort().reverse())
    expect(yedekler.slice(0, 2).map((x) => [x.uyari, x.hatirlatma_hatasi])).toEqual([['yarım aktarma', null], [null, 'kota']])
  })

  it('alan adları yalnız etkin hesaplardandır', async () => {
    await pool.query(`update public.profiles set email = 'pasif@baska.test' where id = $1`, [PASIF])
    try {
      expect((await yonetim(YONETICI))!.alan_adlari).toEqual(['t.local'])
      await pool.query(`update public.profiles set is_active = true where id = $1`, [PASIF])
      expect((await yonetim(YONETICI))!.alan_adlari).toEqual(['baska.test', 't.local'])
    } finally {
      await pool.query(`update public.profiles set email = 'pasif@t.local', is_active = false where id = $1`, [PASIF])
    }
  })

  it('ayar yazma: değişen alan başına bir kayıt (eski → yeni); değişmeyen alan ve aynı ayar kayıt düşürmez', async () => {
    expect(await yaz({ bekleme_dk: 20, ses: false, alicilar: [' B@T.local', 'a@t.local', 'b@t.local'], hatirlatma_eposta: false })).toEqual({ ok: true, degisen: ['alicilar', 'bekleme_dk', 'ses'] })
    const a = await ayar()
    expect(a).toMatchObject({ bekleme_dk: 20, ses: false, alicilar: ['a@t.local', 'b@t.local'], updated_by: 'y@t.local' })
    expect((await denetim('GUNLUK_AYAR')).sort((x, y) => x.field.localeCompare(y.field))).toEqual([
      { entity_type: 'ayar', entity_id: 'gunluk_isler', field: 'alicilar', old_value: [], new_value: ['a@t.local', 'b@t.local'], actor_id: YONETICI, actor_email: 'y@t.local' },
      { entity_type: 'ayar', entity_id: 'gunluk_isler', field: 'bekleme_dk', old_value: 15, new_value: 20, actor_id: YONETICI, actor_email: 'y@t.local' },
      { entity_type: 'ayar', entity_id: 'gunluk_isler', field: 'ses', old_value: true, new_value: false, actor_id: YONETICI, actor_email: 'y@t.local' },
    ])
    expect(await yaz({ bekleme_dk: 20, ses: false, saatler: ['18:30', '12:00'], gunler: [7, 6, 5, 4, 3, 2, 1] })).toEqual({ ok: true, degisen: [] })
    expect(await denetim('GUNLUK_AYAR')).toHaveLength(3)
    expect((await ayar()).updated_at).toEqual(a.updated_at)
  })

  it('ayar yazma: ekranın gördüğü an tutmuyorsa hiçbir şey yazılmaz', async () => {
    const gorulen = (await yonetim(YONETICI))!.ayar.updated_at
    expect(gorulen).toContain('.123456')
    expect(await yaz({ bekleme_dk: 20 }, gorulen)).toMatchObject({ ok: true })
    expect(await yaz({ bekleme_dk: 60 }, gorulen)).toEqual({ ok: false, neden: 'degisti' })
    expect((await ayar()).bekleme_dk).toBe(20)
    expect(await denetim('GUNLUK_AYAR')).toHaveLength(1)
  })

  it('ayar yazma: bozuk değer hata verir, hiçbir şey değişmez', async () => {
    const once = await ayar()
    const bozuk: Record<string, unknown>[] = [
      { saatler: [] },
      { saatler: ['25:00'] },
      { saatler: ['9:00'] },
      { saatler: ['01:00', '02:00', '03:00', '04:00', '05:00'] },
      { gunler: [] },
      { gunler: [8] },
      { bekleme_dk: 0 },
      { bekleme_dk: 241 },
      { uyari_rolleri: ['pazarlamaci'] },
      { alicilar: ['adres değil'] },
      { alicilar: ['a@b.c, d@e.f'] },
      { alicilar: Array.from({ length: 21 }, (_, i) => `a${i}@t.local`) },
    ]
    for (const b of bozuk) await expect(yaz({ ses: false, ...b }), JSON.stringify(b)).rejects.toThrow()
    await expect(servis((c) => c.query(`select public.rpc_gunluk_ayar_yaz('[]'::jsonb, null, null, null)`))).rejects.toThrow('Ayar boş')
    expect(await ayar()).toEqual(once)
    expect(await denetim('GUNLUK_AYAR')).toEqual([])
    // Sınırın kendisi geçerlidir
    const yirmi = Array.from({ length: 20 }, (_, i) => `a${i}@t.local`)
    expect(await yaz({ saatler: ['07:05'], gunler: [3], bekleme_dk: 1, uyari_rolleri: [], alicilar: yirmi })).toMatchObject({ ok: true })
    expect(await yaz({ saatler: ['01:00', '02:00', '03:00', '04:00'], bekleme_dk: 240 })).toMatchObject({ ok: true })
  })

  it('başlangıçlar: var olan saat ve açık kalan gün korur; yeni saat ve sonradan açılan gün şimdi başlar', async () => {
    const yeniMi = (an: string) => Math.abs(Date.parse(an) - Date.now()) < 60_000
    await yaz({ saatler: ['18:30', '09:15', '18:30'] })
    let a = await ayar()
    expect(a.dilimler.map((x) => [x.saat, yeniMi(x.baslangic)])).toEqual([['09:15', true], ['18:30', false]])
    expect(a.gun_baslangic).toEqual({})

    // Günlerin değişmesi saatlerin bekleyen dilimini düşürmez; kapanan günün başlangıcı da kalkar
    await yaz({ gunler: [1, 2] })
    a = await ayar()
    expect([yeniMi(a.dilimler[1].baslangic), a.gun_baslangic]).toEqual([false, {}])
    await yaz({ gunler: [1, 2, 6] })
    a = await ayar()
    expect(Object.keys(a.gun_baslangic)).toEqual(['6'])
    expect([yeniMi(a.gun_baslangic['6']), yeniMi(a.dilimler[1].baslangic)]).toEqual([true, false])

    // Açık kalan gün ilk açıldığı anı korur (başka ayar değişse de); kapatılıp açılırsa yeniden başlar
    await pool.query(`update public.gunluk_ayar set gun_baslangic = '{"6": "2026-03-01T00:00:00Z"}'`)
    await yaz({ gunler: [2, 6, 7], ses: false })
    a = await ayar()
    expect(a.gun_baslangic['6']).toBe('2026-03-01T00:00:00Z')
    expect([Object.keys(a.gun_baslangic), yeniMi(a.gun_baslangic['7'])]).toEqual([['6', '7'], true])
    await yaz({ bekleme_dk: 30 })
    expect((await ayar()).gun_baslangic).toEqual(a.gun_baslangic)
    await yaz({ gunler: [2] })
    expect((await ayar()).gun_baslangic).toEqual({})
    await yaz({ gunler: [2, 6] })
    expect(yeniMi((await ayar()).gun_baslangic['6'])).toBe(true)
  })

  it('kapatılmış hesap ve pazarlamacı alıcı olamaz: hangi adresler olduğu söylenir, hiçbir şey yazılmaz', async () => {
    const once = await ayar()
    expect(await yaz({ bekleme_dk: 30, alicilar: ['dis@x.test', 'PAZ@t.local', 'pasif@t.local', 'y@t.local'] })).toEqual({ ok: false, neden: 'alamayan_alici', adresler: ['pasif@t.local', 'paz@t.local'] })
    expect(await ayar()).toEqual(once)
    expect(await denetim('GUNLUK_AYAR')).toEqual([])
    expect(await yaz({ alicilar: ['dis@x.test', 't@t.local', 'y@t.local'] })).toMatchObject({ ok: true })
    // Aynı adres ikinci, etkin bir hesapta da olamaz (tek adres = tek hesap); hesabın yazımı fark etmez
    await pool.query(`update public.profiles set email = 'Paz@T.local' where id = $1`, [PAZ])
    try {
      expect(await yaz({ alicilar: ['paz@t.local'] })).toMatchObject({ ok: false, adresler: ['paz@t.local'] })
    } finally {
      await pool.query(`update public.profiles set email = 'paz@t.local' where id = $1`, [PAZ])
    }
  })

  it('hesabı kapatılan kişi alıcılardan nedeniyle çıkar; listede yoksa hiçbir şey yazılmaz', async () => {
    const cikar = (eposta: string) =>
      servis(async (c) => (await c.query(`select public.rpc_yedek_alicisi_cikar($1, $2, 'y@t.local', 'Hesap kapatıldı') as v`, [eposta, YONETICI])).rows[0].v)
    await yaz({ alicilar: ['dis@x.test', 't@t.local'] })
    const once = await ayar()
    expect(await cikar('yok@t.local')).toBe(false)
    expect(await ayar()).toEqual(once)
    expect(await cikar(' T@t.local')).toBe(true)
    const sonra = await ayar()
    expect(sonra).toMatchObject({ alicilar: ['dis@x.test'], updated_by: 'y@t.local', dilimler: once.dilimler })
    // Açık duran ayar formu eski listeyi geri yazamaz
    expect(sonra.updated_at.getTime()).toBeGreaterThan(once.updated_at.getTime())
    const kayitlar = (await pool.query(`select old_value, new_value, reason, actor_id, actor_email, field, entity_id from public.audit_log where action = 'GUNLUK_AYAR' order by id`)).rows
    expect(kayitlar).toHaveLength(2)
    expect(kayitlar[1]).toEqual({ old_value: ['dis@x.test', 't@t.local'], new_value: ['dis@x.test'], reason: 'Hesap kapatıldı', actor_id: YONETICI, actor_email: 'y@t.local', field: 'alicilar', entity_id: 'gunluk_isler' })
  })

  it('yedek alma: dilimi ilk çağrı alır, süren ve biten yedek yeniden alınmaz', async () => {
    const y = await al('2026-12-25', '12:00')
    expect(y).toMatchObject({ gun: '2026-12-25', dilim: '12:00', durum: 'calisiyor', deneme: 1, dosyalar: [], eposta_kimligi: null, baslatan: 'sistem' })
    expect(await al('2026-12-25', '12:00')).toBeNull()
    for (const durum of ['gonderildi', 'saklandi']) {
      await pool.query('update public.yedekler set durum = $2 where id = $1', [y.id, durum])
      expect(await al('2026-12-25', '12:00'), durum).toBeNull()
    }
    expect(await al('2026-12-25', '18:30')).toMatchObject({ deneme: 1 })
    expect(await al('2026-12-26', '12:00')).toMatchObject({ deneme: 1 })
    await expect(al('2026-12-25', '12.00')).rejects.toThrow()
    await expect(servis((c) => c.query('select public.rpc_yedek_al(null, null)'))).rejects.toThrow('gün zorunlu')
  })

  it('elle alınan yedek: aynı anda gelen iki çağrıdan yalnız biri alır; bitince yenisi alınabilir', async () => {
    const a = await pool.connect()
    try {
      await a.query('begin')
      await a.query('set local role service_role')
      const ilk = (await a.query(`select public.rpc_yedek_al('2026-12-25', null, 4, 10, 'y@t.local') as v`)).rows[0].v
      const ikinci = al('2026-12-25', null) // ilk işlem bitene kadar bekler
      await new Promise((r) => setTimeout(r, 100))
      await a.query('commit')
      expect(ilk).toMatchObject({ dilim: null, durum: 'calisiyor', baslatan: 'y@t.local' })
      expect(await ikinci).toBeNull()
      // Dilimin yedeği elle alınanı beklemez
      expect(await al('2026-12-25', '12:00')).toMatchObject({ deneme: 1 })
      await pool.query(`update public.yedekler set durum = 'saklandi' where id = $1`, [ilk.id])
      expect((await al('2026-12-25', null)).id).not.toBe(ilk.id)
    } finally {
      a.release()
    }
  })

  it('yedek alma: aynı anda gelen iki çağrıdan yalnız biri alır', async () => {
    for (const [i, hazirla] of [async () => undefined, () => pool.query(`update public.yedekler set durum = 'hata'`)].entries()) {
      await hazirla()
      const a = await pool.connect()
      try {
        await a.query('begin')
        await a.query('set local role service_role')
        const ilk = (await a.query(`select public.rpc_yedek_al('2026-12-25', '12:00') as v`)).rows[0].v
        const ikinci = al('2026-12-25', '12:00') // ilk işlem bitene kadar bekler
        await new Promise((r) => setTimeout(r, 100))
        await a.query('commit')
        expect(ilk).toMatchObject({ deneme: i + 1 })
        expect(await ikinci).toBeNull()
      } finally {
        a.release()
      }
    }
    expect((await pool.query('select count(*)::int as n from public.yedekler')).rows[0].n).toBe(1)
  })

  it('yedek alma: hatalı yedek deneme sınırına kadar yeniden alınır; aynı satır, saklanan dosyalarıyla', async () => {
    const y = await al('2026-12-25', '12:00')
    await pool.query(`update public.yedekler set dosyalar = '[{"ad": "a", "yol": "b", "boyut": 1}]' where id = $1`, [y.id])
    for (const deneme of [2, 3, 4]) {
      await pool.query(`update public.yedekler set durum = 'hata', hata = 'x', bitti = now() where id = $1`, [y.id])
      const r = await al('2026-12-25', '12:00')
      expect(r).toMatchObject({ id: y.id, deneme, durum: 'calisiyor', hata: null, bitti: null })
      expect(r.dosyalar).toHaveLength(1)
    }
    await pool.query(`update public.yedekler set durum = 'hata' where id = $1`, [y.id])
    expect(await al('2026-12-25', '12:00')).toBeNull()
  })

  it('yedek alma: yarıda kalan yedek hata olur, denetim kaydı düşer ve devralınır; yeni başlamış olana dokunulmaz', async () => {
    const eski = await al('2026-12-25', '12:00')
    const suren = await al('2026-12-25', '18:30')
    const elle = await al('2026-12-25', null)
    await pool.query(`update public.yedekler set basladi = now() - interval '9 minutes 50 seconds'`)
    expect(await al('2026-12-25', null)).toBeNull()
    await pool.query(`update public.yedekler set basladi = now() - interval '10 minutes 10 seconds' where id = any($1)`, [[eski.id, elle.id]])
    expect(await al('2026-12-25', '12:00')).toMatchObject({ id: eski.id, deneme: 2, durum: 'calisiyor' })
    expect(await yedek(suren.id)).toMatchObject({ durum: 'calisiyor', deneme: 1 })
    expect(await yedek(elle.id)).toMatchObject({ durum: 'hata', hata: 'Yedek yarıda kaldı (süre doldu).' })
    const k = await denetim('YEDEK_HATASI')
    expect(k.map((x) => x.entity_id).sort()).toEqual([eski.id, elle.id].sort())
    expect(k.find((x) => x.entity_id === eski.id)).toMatchObject({ entity_type: 'yedek', actor_email: 'sistem', new_value: { gun: '2026-12-25', dilim: '12:00', deneme: 1 } })
    // Neden denetim kaydında değil, yalnız yedeğin kendi kaydındadır
    expect(JSON.stringify(k)).not.toContain('süre doldu')
  })
})
