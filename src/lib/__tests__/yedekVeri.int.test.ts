import { execFile } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Client, type Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPgShim } from '@/lib/import/__tests__/pgShim'
import { commitOdemelerBatch, odemeChangedFields } from '@/lib/import/commitOdemeler'
import { parseOdemelerXlsx } from '@/lib/import/odemelerParser'
import { kitapYaz } from '@/lib/export/exceljsYaz'
import { runRecompute } from '@/lib/recompute'
import { VERITABANINA_AIT_AYARLAR, YEDEK_DISI, YEDEK_TABLOLARI, kapsamDisiniCikar, nesneler, type YedekVerisi } from '@/lib/yedek/kapsam'
import { odemeKitabiPlanlari, type YedekOdemesi } from '@/lib/yedek/odemeKitabi'
import { tamVeriKitabi } from '@/lib/yedek/tamVeriKitabi'
import { geriYukle, yedekOku } from '../../../betikler/geri-yukle.mjs'
import { IKI_TARAFLI_VERI, PORT, SENTETIK_VERI, SOCKET, testVeritabaniKur } from './testVeritabani'

// 0015_yedek_uyari.sql → rpc_yedek_verisi + yedek dosyaları + geri yükleme betiği (yerel Postgres):
//   PG_TEST_SOCKET=/var/run/postgresql npx vitest run src/lib/__tests__/yedekVeri.int.test.ts
//
//  1) Şemadaki her tablo ya yedektedir ya da "bilerek dışarıda" listesinde.
//  2) Tam veri dosyası boş bir veritabanına BİREBİR geri yüklenir; yeniden hesaplanınca aynı bakiyeler çıkar.
//  3) Dolu veritabanına, değiştirilmiş dosyayla ya da eksik göçle geri yükleme hiçbir şey yazmaz.
//  4) Ödeme dosyası içe aktarmadan geçer: yeni ya da değişen kayıt çıkmaz; dosyada olmayan alanlar durur.

const KAYNAK = 'tahsilat_yedek_kaynak'
const HEDEF = 'tahsilat_yedek_hedef'
const TUM = YEDEK_TABLOLARI.map((t) => t.tablo)

/** Excel'in ve XML'in bozabileceği yazılar */
const ZOR = ['', ' baş ve son ', 'iki\nsatır', 'satır\r\nsonu', '_x0041_', '_x005F_x0041_', '<a>&"\'', '=1+1', '\u0001x', 'Ş İ ı ğ', '😀', '0012', '1e5', 'TRUE', '⟦uzun metin 1⟧']
const UZUN = 'ab😀'.repeat(15_000) + '_x000D_\r\n' // 60.000 birim: Excel hücresine sığmaz

describe.skipIf(!SOCKET)('yedek: dosyalar ve geri yükleme', () => {
  let kaynak: Pool
  let hedef: Pool
  let veri: YedekVerisi

  /** Uygulamanın yaptığı gibi: yalnız servis rolüyle okunur */
  const oku = async (pool: Pool, tablolar = TUM): Promise<YedekVerisi> => {
    const c = await pool.connect()
    try {
      await c.query('begin')
      await c.query('set local role service_role')
      return (await c.query('select public.rpc_yedek_verisi($1) as v', [tablolar])).rows[0].v
    } finally {
      await c.query('rollback')
      c.release()
    }
  }
  const baglan = async (ad: string) => {
    const c = new Client({ host: SOCKET, port: PORT, user: 'postgres', database: ad })
    await c.connect()
    return c
  }
  const sayilar = async (pool: Pool) => Object.fromEntries(await Promise.all(TUM.map(async (t) => [t, (await pool.query(`select count(*)::int as n from public.${t}`)).rows[0].n])))
  const bakiyeler = async (pool: Pool) =>
    (await pool.query(`select b.firm_id, b.pesin_open_eur_cents, b.vadeli_open_eur_cents, b.vadeli_overdue_eur_cents, b.credit_eur_cents, b.next_due_date
                       from public.firm_balances b join public.v_current_run r on r.run_id = b.run_id order by 1`)).rows

  beforeAll(async () => {
    kaynak = await testVeritabaniKur(KAYNAK)
    await kaynak.query(SENTETIK_VERI)
    await kaynak.query(IKI_TARAFLI_VERI)
    await kaynak.query(`update public.payments set hedef_fis_no = 'AVI1', hedef_acik_eur_raw = '10', firma_raw = 'FİRMA', firma_kodu_raw = '34 T01', kur = 41.123456,
                          gelen_tl = 12345.67, toplam_tl = 99999999999.99, aciklama = 'açıklama', kayit_durumu = 'Tamamlandı', kdv_taksit_sayisi = '4' where islem_kodu like '%3'`)
    await kaynak.query(`update public.payments set islem_tarihi = '2026-03-05T14:35:20.123Z', doviz_eur_cents_override = 777 where islem_kodu = 'ISL-3'`)
    await kaynak.query(`update public.payments set islem_tarihi = null where islem_kodu = 'ISL-13'`)
    for (const [i, yazi] of ZOR.entries()) await kaynak.query('update public.firms set name = $1, city = $1 where code_norm = $2', [yazi, `34 T${String(i + 1).padStart(2, '0')}`])
    await kaynak.query(`insert into public.audit_log (actor_email, entity_type, entity_id, action, old_value, new_value, reason) values
      ('a', 'x', '1', 'A', null, 'null', null), ('a', 'x', '2', 'A', '"yazı"', '[1, "iki", null]', ''), ('a', 'x', '3', 'A', '{"k": "⟦uzun metin 1⟧"}', 'true', $1)`, [UZUN])
    await kaynak.query(`insert into public.app_settings (key, value) values ('pano_acil', '{"n": 7}'), ('bos_ayar', 'null'), ('ortam', '"canli"'), ('setup_completed', 'true')
                        on conflict (key) do update set value = excluded.value`)
    // Yöneticinin değiştirdiği başlangıç kayıtları: kural silinmiş ve eklenmiş, kategori adı değişmiş
    await kaynak.query(`with s as (select min(id) as id from public.sale_category_rules) update public.sale_category_rules r set aktif = false from s where r.id = s.id`)
    await kaynak.query(`insert into public.sale_category_rules (id, kategori_kod, alan, islec, deger, sonuc) overriding system value values (41, 'PESIN', 'TURU', 'ICERIR', 'x', 'ATA')`)
    await kaynak.query(`update public.sale_categories set ad = 'Vadeli satış' where kod = 'KONSINYE'`)
    await kaynak.query(`insert into public.excluded_firm_codes (code_norm, note) values ('99 X01', null) on conflict do nothing`)
    await kaynak.query(`update public.gunluk_ayar set alicilar = '{a@t.local,b@t.local}', gunler = '{1,3,5}'`)
    await runRecompute(createPgShim(kaynak), 'setup', 'test@t.local')
    veri = kapsamDisiniCikar(await oku(kaynak))
    hedef = await testVeritabaniKur(HEDEF)
  }, 120_000)

  afterAll(async () => {
    await kaynak?.end()
    await hedef?.end()
  })

  it('şemadaki her tablo ya yedekte ya da bilerek dışarıda', async () => {
    const sema = (await kaynak.query(`select c.relname as ad from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1`)).rows.map((r) => r.ad)
    expect([...TUM, ...Object.keys(YEDEK_DISI)].sort()).toEqual(sema)
  })

  it('sıra: başvurulan tablo başvurandan önce gelir', async () => {
    const baglar = (await kaynak.query(`select c.conrelid::regclass::text as tablo, c.confrelid::regclass::text as basvurulan from pg_constraint c where c.contype = 'f' and c.connamespace = 'public'::regnamespace`)).rows
    const tersler = baglar.filter((b) => TUM.includes(b.tablo) && TUM.includes(b.basvurulan) && TUM.indexOf(b.tablo) < TUM.indexOf(b.basvurulan))
    expect(tersler).toEqual([])
  })

  it('şifre, oturum ve giriş denemesi verilmez; hesaplanan sütun yoktur', async () => {
    for (const t of ['login_attempts', 'password_resets', 'olmayan', 'pg_authid']) await expect(oku(kaynak, [t]), t).rejects.toThrow('yedeklenemeyen tablo')
    expect(veri.profiles.sutunlar).toEqual(['id', 'email', 'full_name', 'role', 'is_active', 'created_at', 'must_change_password'])
    expect(veri.payments.sutunlar).not.toContain('allocatable')
    expect(veri.payments.sutunlar).toContain('doviz_eur_cents_override')
    const ayarlar = nesneler(veri.app_settings).map((a) => a.key)
    expect(ayarlar).toEqual(expect.arrayContaining(['pano_acil', 'bos_ayar']))
    expect(ayarlar.filter((a) => VERITABANINA_AIT_AYARLAR.includes(String(a)))).toEqual([])
  })

  it('satırlar anahtar sırasındadır: sonradan değişen kayıt dosyada yer değiştirmez', () => {
    // Kurulumda en küçük numaralı kural sonradan değiştirildi: tabloda fiziksel olarak en sondadır
    for (const t of ['sale_category_rules', 'audit_log']) {
      const sira = nesneler(veri[t]).map((n) => Number(n.id))
      expect(sira.length, t).toBeGreaterThan(2)
      expect(sira, t).toEqual([...sira].sort((a, b) => a - b))
    }
  })

  it('boş veritabanına birebir geri yüklenir; yeniden hesaplanınca aynı bakiyeler çıkar', async () => {
    await hedef.query(`insert into public.app_settings (key, value) values ('ortam', '"test"') on conflict (key) do update set value = excluded.value`)
    const dosya = tamVeriKitabi(veri, { alindi: '2026-12-26 12:00' })
    const c = await baglan(HEDEF)
    try {
      const sonuc = await geriYukle(c, yedekOku(dosya))
      expect(sonuc.map((s) => s.tablo)).toEqual(TUM.filter((t) => t !== 'profiles'))
      expect(sonuc.filter((s) => s.tablo !== 'app_settings' && s.dosyada !== s.veritabaninda)).toEqual([])
      expect(sonuc.find((s) => s.tablo === 'invoices')?.dosyada).toBe(1740)
    } finally {
      await c.end()
    }
    const yeni = kapsamDisiniCikar(await oku(hedef))
    for (const t of TUM.filter((x) => x !== 'profiles')) {
      // Kategori tetikleyicisi updated_at'i her güncellemede kendisi yazar
      const sade = (v: YedekVerisi) => nesneler(v[t]).map((n) => (t === 'sale_categories' ? { ...n, updated_at: null } : n))
      expect(sade(yeni), t).toEqual(sade(veri))
    }
    // Veritabanının kendi ayarları göçlerin yazdığı gibi kaldı: etiketi değişmedi, kurulum sihirbazı açık
    const ayar = Object.fromEntries((await hedef.query(`select key, value from public.app_settings where key = any ($1)`, [[...VERITABANINA_AIT_AYARLAR]])).rows.map((r) => [r.key, r.value]))
    expect(ayar).toEqual({ ortam: 'test', setup_completed: false, current_recon_run: {} })
    // Sayaçlar yüklenen kayıtların üstünden sürer
    expect((await hedef.query(`insert into public.sale_category_rules (kategori_kod, alan, islec, deger) values ('PESIN', 'TURU', 'ESIT', 'sayaç') returning id`)).rows[0].id).toBe(42)

    await runRecompute(createPgShim(hedef), 'setup', 'test@t.local')
    const eski = await bakiyeler(kaynak)
    expect(eski.length).toBeGreaterThan(50)
    expect(await bakiyeler(hedef)).toEqual(eski)
  }, 120_000)

  it('dolu veritabanına yüklenmez; hata olunca hiçbir şey yazılmaz', async () => {
    const dosya = yedekOku(tamVeriKitabi(veri, { alindi: '' }))
    const once = await sayilar(hedef)
    const c = await baglan(HEDEF)
    try {
      await expect(geriYukle(c, dosya)).rejects.toThrow('Hedef veritabanı boş değil')
      expect(await sayilar(hedef)).toEqual(once)
      // Son tabloda hata: önceki tablolar da geri alınır
      await c.query('begin')
      await c.query('truncate public.firms, public.invoices, public.installments, public.payments, public.import_batches, public.audit_log cascade')
      await c.query('commit')
      const bos = await sayilar(hedef)
      // Tek kayıt bile varsa boş değildir
      await c.query(`insert into public.audit_log (actor_email, entity_type, entity_id, action) values ('a', 'x', '1', 'A')`)
      await expect(geriYukle(c, dosya)).rejects.toThrow('Hedef veritabanı boş değil: "audit_log" tablosunda 1 kayıt var. Hiçbir şey değiştirilmedi.')
      await c.query('truncate public.audit_log')
      const bozuk = dosya.map((t) => (t.tablo === 'audit_log' ? { ...t, satirlar: [...t.satirlar, t.satirlar[0]] } : t))
      await expect(geriYukle(c, bozuk)).rejects.toThrow()
      expect(await sayilar(hedef)).toEqual(bos)
      await expect(geriYukle(c, dosya.map((t) => (t.tablo === 'firms' ? { ...t, sutunlar: [...t.sutunlar, 'yeni_sutun'] } : t)))).rejects.toThrow('daha yeni bir sürümden')
      await expect(geriYukle(c, [{ ...dosya[3], tablo: 'olmayan_tablo' }])).rejects.toThrow('bütün göçleri')
    } finally {
      await c.end()
    }
  }, 60_000)

  describe('komut satırı', () => {
    const CLI = 'tahsilat_yedek_cli'
    const ADRES = `postgresql://postgres@/${CLI}?host=${SOCKET}&port=${PORT}`
    let bosHedef: Pool
    let dosya: string
    const calistir = (...girdiler: string[]) =>
      new Promise<{ kod: number; cikti: string; hata: string }>((bitti) => {
        const env = { ...process.env, GERI_YUKLE_URL: '' }
        execFile(process.execPath, [join(process.cwd(), 'betikler/geri-yukle.mjs'), ...girdiler], { env }, (e, cikti, hata) => bitti({ kod: e ? Number(e.code) : 0, cikti, hata }))
      })
    beforeAll(async () => {
      bosHedef = await testVeritabaniKur(CLI)
      dosya = join(mkdtempSync(join(tmpdir(), 'geri-yukle-')), 'tam-veri.xlsx')
      writeFileSync(dosya, tamVeriKitabi(veri, { alindi: '' }))
    }, 60_000)
    afterAll(() => bosHedef?.end())

    it('dosya ya da adres verilmezse nasıl kullanılacağını yazar', async () => {
      for (const girdiler of [[], [dosya]]) expect(await calistir(...girdiler)).toMatchObject({ kod: 2, cikti: '', hata: expect.stringContaining('Kullanım: node betikler/geri-yukle.mjs') })
    })

    it('yükleme sürerken bağlantı koparsa neden tek satırdır ve hiçbir şey yazılmamıştır', async () => {
      const kilit = await bosHedef.connect()
      try {
        // Betik en son tabloda beklerken oturumu kapatılır
        await kilit.query('begin')
        await kilit.query('lock table public.audit_log in access exclusive mode')
        const sonuc = calistir(dosya, ADRES)
        const bekleyen = `select pid from pg_stat_activity where datname = '${CLI}' and wait_event_type = 'Lock'`
        await expect.poll(async () => (await bosHedef.query(bekleyen)).rowCount, { timeout: 15_000 }).toBe(1)
        await bosHedef.query(`select pg_terminate_backend(pid) from (${bekleyen}) x`)
        const { kod, hata } = await sonuc
        expect([kod, hata.trim().split('\n').length]).toEqual([1, 1])
        expect(hata).toContain('bağlantısı yarıda koptu. Yükleme tek işlemdir, yarım kayıt kalmaz')
      } finally {
        await kilit.query('rollback')
        kilit.release()
      }
      expect((await sayilar(bosHedef)).firms).toBe(0)
    }, 30_000)

    it('tablo tablo sayıları ve sırada ne olduğunu yazar; ikinci kez yüklenmez', async () => {
      const { kod, cikti, hata } = await calistir(dosya, ADRES)
      expect([kod, hata]).toEqual([0, ''])
      expect(cikti).toMatch(/İrsaliyeler +1740 → +1740\n/)
      expect(cikti.split('\n').filter((s) => s.includes('→') && !s.startsWith('Tamam'))).toHaveLength(TUM.length - 1)
      expect(cikti).toContain('Tamam. Sırada: hesapları yeniden açın (')
      expect(cikti).toContain('Yönetim → Genel Bakış → "Yeniden Hesapla"')
      expect((await sayilar(bosHedef)).payments).toBe(1200)
      expect(await calistir(dosya, ADRES)).toMatchObject({ kod: 1, cikti: '', hata: expect.stringContaining('Hedef veritabanı boş değil') })
    }, 60_000)
  })

  it('ödeme dosyası içe aktarmadan geçer: yeni, değişen ya da geçersiz kayıt yok', async () => {
    const odemeler = nesneler(veri.payments) as unknown as YedekOdemesi[]
    const kodlar = new Map(nesneler(veri.firms).map((f) => [String(f.id), String(f.code_raw)]))
    const sonuc = parseOdemelerXlsx(await kitapYaz(odemeKitabiPlanlari(odemeler, kodlar)))
    expect([sonuc.invalids, sonuc.warnings]).toEqual([[], []])
    expect(sonuc.records).toHaveLength(1200)
    type Kayitli = Parameters<typeof odemeChangedFields>[1]
    const kayitli = new Map((nesneler(veri.payments) as unknown as Kayitli[]).map((o) => [o.islem_kodu, o]))
    const farklar = sonuc.records.flatMap((r) => odemeChangedFields(r, kayitli.get(r.islemKodu)!).map((alan) => `${r.islemKodu}: ${alan}`))
    // Sentetik verinin çoğunda firma kodu yazısı boştur: dosyaya firmanın kodu yazılır
    expect(farklar.filter((f) => !f.endsWith(': firma_kodu'))).toEqual([])
    expect(farklar.filter((f) => /3: /.test(f))).toEqual([])
    const uc = sonuc.records.find((r) => r.islemKodu === 'ISL-3')!
    expect([uc.islemTarihiISO, uc.kur, uc.toplamTl, uc.kdvTaksitSayisi]).toEqual(['2026-03-05T14:35:20.123Z', 41.123456, 99999999999.99, '4'])
  })

  it('ödeme dosyası gerçekten içe aktarılınca dosyada olmayan alanlar (hedef, elle EUR) durur', async () => {
    const dosyadaOlmayan = async () => (await kaynak.query('select islem_kodu, hedef_fis_no, hedef_acik_eur_raw, doviz_eur_cents_override from public.payments order by 1')).rows
    const once = await dosyadaOlmayan()
    expect(once.filter((o) => o.hedef_fis_no === 'AVI1' && o.hedef_acik_eur_raw === '10').length).toBeGreaterThan(100)
    const kodlar = new Map(nesneler(veri.firms).map((f) => [String(f.id), String(f.code_raw)]))
    const { records } = parseOdemelerXlsx(await kitapYaz(odemeKitabiPlanlari(nesneler(veri.payments) as unknown as YedekOdemesi[], kodlar)))
    const { id } = (await kaynak.query(`insert into public.import_batches (kind, filename, status, uploaded_by) values ('odemeler', 'yedek.xlsx', 'preview', 't@t.local') returning id`)).rows[0]
    await kaynak.query(
      `insert into public.import_rows (batch_id, row_index, natural_key, payload, diff_status)
       select $1, x.n, x.r ->> 'islemKodu', x.r, 'updated' from jsonb_array_elements($2::jsonb) with ordinality as x(r, n)`,
      [id, JSON.stringify(records)],
    )
    const sonuc = await commitOdemelerBatch(createPgShim(kaynak), id, 't@t.local')
    expect([sonuc.inserted, sonuc.updated + sonuc.unchanged, sonuc.firmsCreated]).toEqual([0, 1200, 0])
    expect(await dosyadaOlmayan()).toEqual(once)
  }, 60_000)
})
