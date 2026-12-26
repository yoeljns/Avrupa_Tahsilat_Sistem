import { read, utils } from 'xlsx'
import type { Pool } from 'pg'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Dilim } from '@/lib/gunluk/dilim'
import { EN_COK_DENEME } from '@/lib/gunluk/kart'
import { hatirlat } from '@/lib/gunluk/hatirlat'
import { createPgShim } from '@/lib/import/__tests__/pgShim'
import { runRecompute } from '@/lib/recompute'
import { EK_SINIRI, elleYedek, yedekAl, yedekEpostasi } from '@/lib/yedek/calistir'
import { SAKLAMA_GUN, eskiDosyalariSil } from '@/lib/yedek/depo'
import { yedekHazirla } from '@/lib/yedek/topla'
import { SOCKET, SENTETIK_VERI, testVeritabaniKur } from './testVeritabani'

// Yedeğin bütün işi gerçek PostgreSQL ile; depolama ve e-posta hizmeti taklittir:
//   PG_TEST_SOCKET=/var/run/postgresql npx vitest run src/lib/__tests__/yedekCalistir.int.test.ts
//
//  1) Dosyalar üretilir, saklanır, gönderilir; sonuç ve özet yedeğin satırına yazılır.
//  2) Bir adım başarısızsa öteki yine yapılır; yeniden deneme yalnız eksik kalanı yapar ve e-postayı ikinci kez göndermez.
//  3) Başarısızlık satıra ve denetim kaydına düşer.
//  4) 60 günden eski dosyalar silinir, kayıtları kalır.
//  5) Bitmemiş içe aktarma beklenir; bitmezse yedek uyarısıyla alınır.
//  6) Kapatılmış hesap ve pazarlamacı yedek almaz.
//  7) Hatırlatma e-postası dilim başına bir kez, yalnız irsaliye beklenirken gider.

const DB = 'tahsilat_yedek_calistir'
const ISTEK = { gun: '2026-12-26', dilim: '12:00', baslatan: 'sistem' }

interface Ileti {
  from: string
  to: string[]
  subject: string
  text: string
  attachments?: { filename: string; content: string }[]
}

describe.skipIf(!SOCKET)('yedek alma, gönderme ve hatırlatma', () => {
  let pool: Pool
  let admin: SupabaseClient
  /** Taklit depolama: Supabase Storage'ın uygulamanın kullandığı kadarı */
  const depo = { dosyalar: new Map<string, Buffer>(), kova: null as object | null, hata: null as string | null }
  /** Taklit e-posta hizmeti: gelen istekler ve verilecek yanıt */
  const posta = { iletiler: [] as { anahtar: string; ileti: Ileti }[], durum: 200, hata: '' }

  const satir = async () => (await pool.query('select * from public.yedekler order by created_at desc limit 1')).rows[0]
  const denetim = async () => (await pool.query(`select action, entity_id, actor_email, new_value from public.audit_log where entity_type = 'yedek' order by id`)).rows
  const alicilar = (...a: string[]) => pool.query('update public.gunluk_ayar set alicilar = $1', [a])
  const uretimSayisi = vi.fn()

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB)
    await pool.query(SENTETIK_VERI)
    const shim = createPgShim(pool)
    await runRecompute(shim, 'setup', 'test@t.local')
    const kova = {
      upload: async (yol: string, icerik: Buffer, s: { upsert: boolean; contentType: string }) => {
        if (depo.hata) return { data: null, error: { message: depo.hata } }
        if (!depo.kova) return { data: null, error: { message: 'Bucket not found' } }
        if (depo.dosyalar.has(yol) && !s.upsert) return { data: null, error: { message: 'The resource already exists' } }
        depo.dosyalar.set(yol, icerik)
        return { data: { path: yol }, error: null }
      },
      download: async (yol: string) => {
        const d = depo.dosyalar.get(yol)
        return d ? { data: new Blob([new Uint8Array(d)]), error: null } : { data: null, error: { message: 'Object not found' } }
      },
      remove: async (yollar: string[]) => {
        if (depo.hata) return { data: null, error: { message: depo.hata } }
        for (const y of yollar) depo.dosyalar.delete(y)
        return { data: [], error: null }
      },
    }
    admin = {
      from: shim.from,
      rpc: (fn: string, args: Record<string, unknown>) => {
        if (fn === 'rpc_yedek_verisi') uretimSayisi()
        return shim.rpc(fn, args)
      },
      storage: {
        from: () => kova,
        createBucket: async (_ad: string, s: object) => {
          depo.kova = s
          return { data: null, error: null }
        },
      },
    } as unknown as SupabaseClient
  }, 60_000)

  beforeEach(async () => {
    await pool.query(`truncate public.yedekler; delete from public.audit_log where entity_type = 'yedek';
                      truncate public.import_batches cascade; update public.gunluk_ayar set alicilar = '{}';`)
    depo.dosyalar.clear()
    depo.kova = null
    depo.hata = null
    posta.iletiler = []
    posta.durum = 200
    posta.hata = ''
    uretimSayisi.mockClear()
    vi.stubEnv('RESEND_API_KEY', 'anahtar-1')
    vi.stubEnv('YEDEK_GONDEREN', 'Yedek <yedek@x.test>')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubGlobal('fetch', async (_url: string, istek: { headers: Record<string, string>; body: string }) => {
      posta.iletiler.push({ anahtar: istek.headers['Idempotency-Key'], ileti: JSON.parse(istek.body) })
      return Response.json(posta.durum === 200 ? { id: `ileti-${posta.iletiler.length}` } : { name: posta.hata, message: 'taklit' }, { status: posta.durum })
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })
  afterAll(async () => {
    await pool?.end()
  })

  it('üç dosyayı üretir, saklar, alıcılara gönderir; ikinci çağrı aynı dilim için hiçbir şey yapmaz', async () => {
    await alicilar('a@x.test', 'b@x.test')
    const s = (await yedekAl(admin, ISTEK))!
    expect(s).toMatchObject({ durum: 'gonderildi', aliciSayisi: 2, hata: null })
    const ADLAR = ['gelen-odemeler_2026-12-26_1200.xlsx', 'vadeli-bakiyeler_2026-12-26_1200.xlsx', 'tam-veri_2026-12-26_1200.xlsx']
    expect(s.dosyalar.map((d) => d.ad)).toEqual(ADLAR)
    expect(depo.kova).toEqual({ public: false, fileSizeLimit: '50MB' })

    const [{ ileti }] = posta.iletiler
    expect(posta.iletiler).toHaveLength(1)
    expect([ileti.from, ileti.to, ileti.subject]).toEqual(['Yedek <yedek@x.test>', ['a@x.test', 'b@x.test'], 'Tahsilat yedeği 26.12.2026 12:00'])
    // E-postadaki dosya, sunucudaki dosyanın aynısıdır
    expect(ileti.attachments!.map((e) => e.filename)).toEqual(ADLAR)
    ileti.attachments!.forEach((e, i) => expect(Buffer.from(e.content, 'base64').equals(depo.dosyalar.get(s.dosyalar[i].yol)!)).toBe(true))
    expect(ileti.text).toContain('Kayıt sayıları: 60 firma, 1.500 irsaliye')
    expect(ileti.text).toContain('Aynı dosyalar 60 gün boyunca sunucuda durur')

    const y = await satir()
    expect(y).toMatchObject({ id: s.id, durum: 'gonderildi', deneme: 1, alici_sayisi: 2, eposta_kimligi: 'ileti-1', hata: null, baslatan: 'sistem' })
    expect(y.bitti).not.toBeNull()
    expect(y.ozet).toMatchObject({ firma: 60, irsaliye: 1500, odeme: 1200, uyari: null })
    expect(Date.now() - Date.parse(y.ozet.alindi)).toBeLessThan(60_000)
    // Özetteki "toplam kalan" hesabın kendi toplamıdır
    const kalan = (await pool.query(`select coalesce(sum(remaining_eur_cents) filter (where side = 'VADELI'), 0)::bigint as v, coalesce(sum(remaining_eur_cents) filter (where side = 'PESIN'), 0)::bigint as p from public.installments`)).rows[0]
    expect([y.ozet.kalan_vadeli, y.ozet.kalan_pesin]).toEqual([kalan.v, kalan.p])
    expect(kalan.v).toBeGreaterThan(0)
    const sonOdeme = (await pool.query(`select to_char(max(islem_tarihi) at time zone 'UTC', 'YYYY-MM-DD') as gun from public.payments`)).rows[0].gun
    expect(y.ozet.son_odeme_tarihi).toBe(sonOdeme)

    expect(await yedekAl(admin, ISTEK)).toBeNull()
    expect([posta.iletiler.length, uretimSayisi.mock.calls.length]).toEqual([1, 1])
    expect(await denetim()).toEqual([])
  }, 60_000)

  it('özetteki tarihler veritabanındakilerdir; vadeli bakiyeler dosyası hücre notlarını ve taksit dökümünü taşır', async () => {
    await alicilar('a@x.test')
    await pool.query(`insert into public.import_batches (kind, filename, status, committed_at) values ('irsaliye', 'a.xlsx', 'committed', '2026-12-25T15:45:00Z')`)
    const s = (await yedekAl(admin, ISTEK))!
    const { irsaliye, odeme } = (
      await pool.query(`select (select to_char(max(invoice_date), 'DD.MM.YYYY') from public.invoices where not is_31_12) as irsaliye,
                               (select to_char(max(islem_tarihi at time zone 'UTC'), 'DD.MM.YYYY') from public.payments) as odeme`)
    ).rows[0]
    const metin = posta.iletiler[0].ileti.text
    expect(metin).toContain(`Son irsaliye tarihi: ${irsaliye} (dosya 25.12.2026 18:45 yüklendi)`)
    expect(metin).toContain(`Son ödeme tarihi: ${odeme}`)
    const kitap = read(depo.dosyalar.get(s.dosyalar[1].yol)!)
    const notlu = Object.values(kitap.Sheets[kitap.SheetNames[0]]).filter((h) => h && typeof h === 'object' && 'c' in h)
    expect(notlu.length).toBeGreaterThan(0)
    // Uygulamadaki "Vadeli Bakiyeler" indirmesi gibi taksit dökümü de içindedir
    const taksitler = (await pool.query(`select count(*)::int as n from public.installments where side = 'VADELI' and remaining_eur_cents > 0`)).rows[0].n
    expect(utils.sheet_to_json(kitap.Sheets[kitap.SheetNames[2]], { header: 1 }).length).toBeGreaterThan(taksitler)
  }, 60_000)

  it('kayıtlar okunamazsa yedek başarısız sayılır ve nedeni yazılır', async () => {
    const bozuk = {
      ...admin,
      rpc: (fn: string, args: Record<string, unknown>) =>
        fn === 'rpc_yedek_verisi' ? Promise.resolve({ data: null, error: { message: 'süre aşıldı' } }) : admin.rpc(fn, args),
    } as unknown as SupabaseClient
    expect(await yedekAl(bozuk, ISTEK)).toMatchObject({ durum: 'hata', dosyalar: [], hata: 'Yedek verisi okunamadı: süre aşıldı' })
    expect([posta.iletiler.length, depo.dosyalar.size]).toEqual([0, 0])
  })

  it('alıcı yoksa ya da gönderim kurulmamışsa yedek yine saklanır; hata sayılmaz', async () => {
    expect(await yedekAl(admin, ISTEK)).toMatchObject({ durum: 'saklandi', aliciSayisi: 0, hata: null })
    await alicilar('a@x.test')
    vi.stubEnv('RESEND_API_KEY', '')
    expect(await yedekAl(admin, { ...ISTEK, dilim: '18:30' })).toMatchObject({ durum: 'saklandi', aliciSayisi: 0, hata: null })
    vi.stubEnv('RESEND_API_KEY', 'anahtar-1')
    vi.stubEnv('YEDEK_GONDEREN', '')
    expect(await yedekAl(admin, { ...ISTEK, gun: '2026-12-25' })).toMatchObject({ durum: 'saklandi' })
    expect([posta.iletiler.length, depo.dosyalar.size]).toEqual([0, 9])
  }, 60_000)

  it('e-posta gitmezse dosyalar durur; yeniden deneme saklanan dosyaları gönderir, yeniden üretmez', async () => {
    await alicilar('a@x.test')
    posta.durum = 429
    posta.hata = 'daily_quota_exceeded'
    const ilk = (await yedekAl(admin, ISTEK))!
    expect(ilk).toMatchObject({ durum: 'hata', aliciSayisi: 0, hata: 'E-posta hizmetinin gönderim kotası doldu.' })
    expect(await satir()).toMatchObject({ durum: 'hata', hata: ilk.hata, eposta_kimligi: null })
    expect(await denetim()).toEqual([
      { action: 'YEDEK_HATASI', entity_id: ilk.id, actor_email: 'sistem', new_value: { gun: '2026-12-26', dilim: '12:00', deneme: 1 } },
    ])

    posta.durum = 200
    const ikinci = (await yedekAl(admin, ISTEK))!
    expect(ikinci).toMatchObject({ id: ilk.id, durum: 'gonderildi', aliciSayisi: 1, hata: null, dosyalar: ilk.dosyalar })
    expect(uretimSayisi).toHaveBeenCalledTimes(1)
    // İki istek birebir aynı: hizmet ilkini gerçekte göndermiş olsaydı ikinciyi göndermeyecekti
    expect(posta.iletiler).toHaveLength(2)
    expect(posta.iletiler[1]).toEqual(posta.iletiler[0])
    expect(await satir()).toMatchObject({ durum: 'gonderildi', deneme: 2, hata: null, eposta_kimligi: 'ileti-2' })
  }, 60_000)

  it('sunucuya yazılamazsa e-posta yine gider; yeniden deneme yalnız saklar', async () => {
    await alicilar('a@x.test')
    depo.hata = 'depo kapalı'
    const ilk = (await yedekAl(admin, ISTEK))!
    expect(ilk).toMatchObject({ durum: 'hata', aliciSayisi: 1, dosyalar: [] })
    expect(ilk.hata).toBe('gelen-odemeler_2026-12-26_1200.xlsx sunucuya yazılamadı: depo kapalı')
    expect(posta.iletiler[0].ileti.text).toContain('Dosyalar sunucuya yazılamadı: bu iletiyi saklayın.')
    expect(posta.iletiler[0].ileti.text).not.toContain('60 gün')
    expect(posta.iletiler).toHaveLength(1)

    depo.hata = null
    const ikinci = (await yedekAl(admin, ISTEK))!
    expect(ikinci).toMatchObject({ durum: 'gonderildi', aliciSayisi: 1, hata: null })
    expect([ikinci.dosyalar.length, depo.dosyalar.size, posta.iletiler.length]).toEqual([3, 3, 1])
  }, 60_000)

  it('yükleme yarıda kalırsa yazılan dosyalar geri alınır: kaydı olmayan dosya sunucuda kalmaz', async () => {
    const kova = admin.storage.from('yedekler')
    const asil = kova.upload
    let sira = 0
    // 1. çağrı alanı açtırır, 2. ilk dosyayı yazar, 3. (ikinci dosya) yarıda kalır
    vi.spyOn(kova, 'upload').mockImplementation(async (...a) => (++sira === 3 ? ({ data: null, error: { message: 'bağlantı koptu' } } as never) : asil(...a)))
    expect(await yedekAl(admin, ISTEK)).toMatchObject({ durum: 'hata', dosyalar: [], hata: 'vadeli-bakiyeler_2026-12-26_1200.xlsx sunucuya yazılamadı: bağlantı koptu' })
    expect(depo.dosyalar.size).toBe(0)
    const ikinci = (await yedekAl(admin, ISTEK))!
    expect(ikinci).toMatchObject({ durum: 'saklandi', hata: null })
    expect([ikinci.dosyalar.length, depo.dosyalar.size]).toEqual([3, 3])

    // Geri alınamasa da asıl neden kaybolmaz
    sira = 0
    vi.spyOn(kova, 'remove').mockResolvedValueOnce({ data: null, error: { message: 'silinemedi' } } as never)
    vi.spyOn(kova, 'upload').mockImplementation(async (...a) => (++sira === 2 ? ({ data: null, error: { message: 'bağlantı koptu' } } as never) : asil(...a)))
    const aksam = { ...ISTEK, dilim: '18:30' }
    expect((await yedekAl(admin, aksam))!.hata).toBe('vadeli-bakiyeler_2026-12-26_1830.xlsx sunucuya yazılamadı: bağlantı koptu')
    expect(depo.dosyalar.size).toBe(4)
    // Kalan dosya yeniden denemeyi durdurmaz: üstüne yazılır
    expect(await yedekAl(admin, aksam)).toMatchObject({ durum: 'saklandi', hata: null })
    expect(depo.dosyalar.size).toBe(6)
  }, 60_000)

  it('saklama alanını aynı anda başka bir çalışma açtıysa sorun olmaz; açılamıyorsa nedeni yazılır', async () => {
    const ac = vi.spyOn(admin.storage, 'createBucket')
    ac.mockImplementationOnce(async () => {
      depo.kova = {}
      return { data: null, error: { message: 'The resource already exists' } } as never
    })
    expect(await yedekAl(admin, ISTEK)).toMatchObject({ durum: 'saklandi', hata: null })
    depo.kova = null
    ac.mockResolvedValueOnce({ data: null, error: { message: 'yetki yok' } } as never)
    expect(await yedekAl(admin, { ...ISTEK, dilim: '18:30' })).toMatchObject({ durum: 'hata', hata: 'Yedek alanı açılamadı: yetki yok' })
  }, 60_000)

  it('gönderilecek dosya sunucudan okunamıyorsa hangisi olduğu yazılır, eksik ekli ileti gitmez', async () => {
    await alicilar('a@x.test')
    posta.durum = 500
    const ilk = (await yedekAl(admin, ISTEK))!
    depo.dosyalar.delete(ilk.dosyalar[1].yol)
    posta.durum = 200
    expect(await yedekAl(admin, ISTEK)).toMatchObject({ durum: 'hata', hata: 'vadeli-bakiyeler_2026-12-26_1200.xlsx sunucudan okunamadı: Object not found' })
    expect(posta.iletiler).toHaveLength(1)
  }, 60_000)

  it(`en çok ${EN_COK_DENEME} kez denenir`, async () => {
    depo.hata = 'depo kapalı'
    for (let i = 0; i < EN_COK_DENEME; i++) expect((await yedekAl(admin, ISTEK))?.durum).toBe('hata')
    expect(await yedekAl(admin, ISTEK)).toBeNull()
    expect(await denetim()).toHaveLength(EN_COK_DENEME)
  }, 60_000)

  it('süresi dolup devredilen deneme, sonradan bitse de yenisinin sonucunu ezemez', async () => {
    await alicilar('a@x.test')
    let birak!: () => void
    const bekle = new Promise<void>((r) => (birak = r))
    const gercekFetch = fetch
    vi.stubGlobal('fetch', async (...a: Parameters<typeof fetch>) => {
      await bekle
      return gercekFetch(...a)
    })
    const eski = yedekAl(admin, ISTEK)
    await vi.waitFor(async () => expect((await satir())?.dosyalar).toHaveLength(3), { timeout: 20_000 })
    await pool.query(`update public.yedekler set basladi = now() - interval '11 minutes'`)
    vi.stubGlobal('fetch', gercekFetch)
    const yeni = (await yedekAl(admin, ISTEK))!
    expect(yeni).toMatchObject({ durum: 'gonderildi' })
    const once = await satir()
    birak()
    await eski
    expect(await satir()).toEqual(once)
    // İki deneme de aynı iletiyi istedi: gönderim hizmeti ikinciyi yeniden göndermez
    expect(new Set(posta.iletiler.map((i) => i.anahtar)).size).toBe(1)
  }, 60_000)

  it('elle alınan yedek dilimi etkilemez; sürerken ikincisi alınmaz', async () => {
    const elle = (await yedekAl(admin, elleYedek('y@t.local')))!
    expect(elle.durum).toBe('saklandi')
    // Dilimi yoktur: dosyanın adında alındığı saat yazar
    expect(elle.dosyalar[0].ad).toMatch(/^gelen-odemeler_\d{4}-\d\d-\d\d_\d{4}\.xlsx$/)
    expect(await satir()).toMatchObject({ dilim: null, baslatan: 'y@t.local' })
    expect(await yedekAl(admin, ISTEK)).toMatchObject({ durum: 'saklandi' })
    // Süren bir dilim yedeği elle almayı engellemez; süren elle yedek engeller, yarıda kalmışı engellemez
    await pool.query(`update public.yedekler set durum = 'calisiyor'`)
    expect(await yedekAl(admin, elleYedek('t@t.local'))).toBeNull()
    await pool.query(`update public.yedekler set basladi = now() - interval '11 minutes' where dilim is null`)
    expect(await yedekAl(admin, elleYedek('t@t.local'))).toMatchObject({ durum: 'saklandi' })
    expect((await pool.query(`select dilim, durum from public.yedekler order by created_at`)).rows).toEqual([
      { dilim: null, durum: 'hata' },
      { dilim: '12:00', durum: 'calisiyor' },
      { dilim: null, durum: 'saklandi' },
    ])
  }, 60_000)

  it('kapatılmış hesap ve pazarlamacı, listede kalmış olsa da yedek almaz', async () => {
    await alicilar('dis@x.test', 'pasif@t.local', 'paz@t.local', 'y@t.local')
    expect(await yedekAl(admin, ISTEK)).toMatchObject({ durum: 'gonderildi', aliciSayisi: 2 })
    expect(posta.iletiler.map((i) => i.ileti.to)).toEqual([['dis@x.test', 'y@t.local']])

    await alicilar('pasif@t.local', 'paz@t.local')
    expect(await yedekAl(admin, { ...ISTEK, dilim: '18:30' })).toMatchObject({ durum: 'saklandi', aliciSayisi: 0, hata: null })

    // Kural sorulamıyorsa gönderilmez: yanlış kişiye gitmesindense yeniden denensin
    const bozuk = {
      ...admin,
      rpc: (fn: string, args: Record<string, unknown>) => (fn === 'rpc_yedek_alamayanlar' ? Promise.resolve({ data: null, error: { message: 'bağlantı koptu' } }) : admin.rpc(fn, args)),
    } as unknown as SupabaseClient
    expect(await yedekAl(bozuk, { ...ISTEK, gun: '2026-12-25' })).toMatchObject({ durum: 'hata', hata: 'Yedek alıcıları denetlenemedi: bağlantı koptu' })
    expect(posta.iletiler).toHaveLength(1)
  }, 60_000)

  describe('içe aktarma sürerken', () => {
    const ADIM = { gun: '2026-12-26', saat: '12:00' }
    const parti = async (tur: string, durum: string, bitti: string | null = null) =>
      (await pool.query(`insert into public.import_batches (kind, filename, status, committed_at) values ($1, 'a.xlsx', $2, ${bitti ?? 'null'}) returning id`, [tur, durum])).rows[0].id as string
    const bagla = (tablo: string, adet: number, id: string) =>
      pool.query(`update public.${tablo} set last_import_batch_id = $1 where id in (select id from public.${tablo} order by id limit ${adet})`, [id])
    afterEach(() => pool.query(`update public.invoices set last_import_batch_id = null; update public.payments set last_import_batch_id = null`))

    it('kayıtları yazılmış ama tamamlanmamış aktarma beklenir; bitince yeniden okunur', async () => {
      const id = await parti('irsaliye', 'preview')
      await bagla('invoices', 3, id)
      const bitis = vi.fn<(ms: number) => Promise<void>>(async () => {
        await pool.query(`update public.import_batches set status = 'committed', committed_at = '2026-12-01T10:00:00Z' where id = $1`, [id])
      })
      const once = new Date().toISOString()
      const { dosyalar, ozet } = await yedekHazirla(admin, ADIM, bitis)
      expect([bitis.mock.calls, uretimSayisi.mock.calls.length]).toEqual([[[10_000]], 2])
      expect([dosyalar.length, ozet.uyari, ozet.son_irsaliye_yukleme !== null, ozet.alindi > once]).toEqual([3, null, true, true])
    }, 60_000)

    it('aktarma tamam ama borç hesabı bitmemişse hesap beklenir', async () => {
      await parti('odemeler', 'committed', 'clock_timestamp()')
      const hesap = vi.fn(async () => void (await runRecompute(createPgShim(pool), 'import', 'test@t.local')))
      const { ozet } = await yedekHazirla(admin, ADIM, hesap)
      expect([hesap.mock.calls.length, ozet.uyari]).toEqual([1, null])
    }, 60_000)

    it('bitmeyen aktarma bir dakika beklenir, sonra yedek uyarısıyla alınır', async () => {
      const id = await parti('irsaliye', 'preview')
      await bagla('invoices', 3, id)
      await bagla('payments', 2, id)
      const bekle = vi.fn<(ms: number) => Promise<void>>(async () => {})
      const { dosyalar, ozet } = await yedekHazirla(admin, ADIM, bekle)
      expect([dosyalar.length, bekle.mock.calls.length * 10_000]).toEqual([3, 60_000])
      expect(ozet.uyari).toBe(
        'Bu yedek, tamamlanmamış bir içe aktarmanın kayıtlarını da taşıyor (3 irsaliye, 2 ödeme); dosyalar eksik olabilir. İçe aktarma bitince Yönetim → Yedek ve hatırlatmalar sayfasından "Şimdi yedek gönder"e basın.',
      )
      expect(yedekEpostasi({ gun: '2026-12-26', dilim: '12:00' }, ozet, dosyalar, ['a@x.test'], true).metin.split('\n').slice(0, 4)).toEqual([
        expect.stringMatching(/^Avrupa Tahsilat Sistemi yedeği\. Alındığı an: /),
        '',
        `DİKKAT: ${ozet.uyari}`,
        '',
      ])
    }, 60_000)

    it('hesap hiç bitmediyse uyarı ne yapılacağını söyler; yüklenmemiş önizleme ve bayi listesi beklenmez', async () => {
      const bekle = vi.fn(async () => {})
      await parti('irsaliye', 'preview')
      await parti('bayiler', 'committed', 'clock_timestamp()')
      expect((await yedekHazirla(admin, ADIM, bekle)).ozet.uyari).toBeNull()
      expect(bekle).not.toHaveBeenCalled()
      await parti('irsaliye', 'committed', 'clock_timestamp()')
      expect((await yedekHazirla(admin, ADIM, bekle)).ozet.uyari).toMatch(/^Son içe aktarmadan sonraki borç hesabı bitmemişti; .* Pano'da "Yeniden Hesapla"ya, sonra Yönetim → /)
    }, 60_000)
  })

  it('sığmayan ekler: ileti yalnız özetle gider ve dosyaların nereden indirileceğini söyler', () => {
    const ozet = { firma: 1, irsaliye: 2, taksit: 3, odeme: 4, son_irsaliye_tarihi: null, son_irsaliye_yukleme: null, son_odeme_tarihi: '2026-09-18', kalan_vadeli: 150, kalan_pesin: 50, alindi: '2026-12-26T09:00:30Z', uyari: null }
    const e = (boyut: number) => yedekEpostasi({ gun: '2026-12-26', dilim: null }, ozet, [{ ad: 'a.xlsx', icerik: Buffer.alloc(boyut) }], ['a@x.test'], true)
    expect(e(EK_SINIRI).ekler).toHaveLength(1)
    expect(e(EK_SINIRI + 1).ekler).toBeUndefined()
    expect(e(EK_SINIRI + 1).metin).toContain('sığmayacak kadar büyük; Yönetici uygulamadan indirebilir')
    expect(e(1).konu).toBe('Tahsilat yedeği 26.12.2026 12:00 (elle alındı)')
    const metin = e(1).metin.replace(/\s/g, ' ')
    expect(metin).toContain('Henüz irsaliye dosyası yüklenmemiş. Son ödeme tarihi: 18.09.2026 Toplam kalan borç: 2,00 € (Konsinye 1,50 €, Peşin 0,50 €)')
    expect(metin).toContain('- a.xlsx (1 KB): gelen ödemeler')
  })

  it('e-postaya sığmayan ve sunucuya da yazılamayan yedek için ileti gitmez: "uygulamadan indirebilir" yanlış olurdu', async () => {
    vi.resetModules()
    vi.doMock('@/lib/yedek/topla', async (asil) => {
      const m = await asil<typeof import('@/lib/yedek/topla')>()
      const yedekHazirla: typeof m.yedekHazirla = async (...a) => {
        const y = await m.yedekHazirla(...a)
        return { ...y, dosyalar: y.dosyalar.map((d, i) => (i === 2 ? { ...d, icerik: Buffer.alloc(EK_SINIRI) } : d)) }
      }
      return { ...m, yedekHazirla }
    })
    try {
      const { yedekAl: al } = await import('@/lib/yedek/calistir')
      await alicilar('a@x.test')
      depo.hata = 'depo kapalı'
      expect(await al(admin, ISTEK)).toMatchObject({ durum: 'hata', aliciSayisi: 0, dosyalar: [] })
      expect(posta.iletiler).toHaveLength(0)
      depo.hata = null
      expect(await al(admin, ISTEK)).toMatchObject({ durum: 'gonderildi', aliciSayisi: 1, hata: null })
      expect(posta.iletiler).toHaveLength(1)
      expect([posta.iletiler[0].ileti.attachments, posta.iletiler[0].ileti.text.includes('uygulamadan indirebilir')]).toEqual([undefined, true])
    } finally {
      vi.doUnmock('@/lib/yedek/topla')
      vi.resetModules()
    }
  }, 60_000)

  it('veritabanı yedeği başlatamazsa "yapılacak iş yok" sayılmaz: nedeni ve koduyla hata verir', async () => {
    const bozuk = { ...admin, rpc: async () => ({ data: null, error: { message: 'işlev yok', code: 'PGRST202' } }) } as unknown as SupabaseClient
    await expect(yedekAl(bozuk, ISTEK)).rejects.toThrow('rpc_yedek_al: işlev yok (PGRST202)')
  })

  it('belgelerde yazan sınırlar: 60 gün saklama, 18 MB ek', () => {
    expect([SAKLAMA_GUN, EK_SINIRI]).toEqual([60, 18 * 1024 * 1024])
  })

  it('60 günden eski dosyalar silinir, yedeğin kaydı kalır; süren yedeğe ve yenilere dokunulmaz', async () => {
    const simdi = new Date('2026-12-26T09:00:00Z')
    const ekle = (gunOnce: number, dakika: number, durum = 'gonderildi') =>
      pool.query(`insert into public.yedekler (gun, dilim, durum, baslatan, created_at, dosyalar) values ($1::date, '12:00', $2, 'sistem', $3, $4)`, [
        new Date(simdi.getTime() - gunOnce * 86_400_000).toISOString().slice(0, 10),
        durum,
        new Date(simdi.getTime() - gunOnce * 86_400_000 + dakika * 60_000).toISOString(),
        JSON.stringify([{ ad: 'a.xlsx', yol: `g${gunOnce}/a.xlsx`, boyut: 1 }]),
      ])
    await ekle(SAKLAMA_GUN, -1)
    await ekle(SAKLAMA_GUN - 1, 0)
    await ekle(SAKLAMA_GUN + 5, 0, 'calisiyor')
    for (const g of [SAKLAMA_GUN, SAKLAMA_GUN - 1, SAKLAMA_GUN + 5]) depo.dosyalar.set(`g${g}/a.xlsx`, Buffer.from('x'))

    expect(await eskiDosyalariSil(admin, simdi)).toBe(1)
    expect([...depo.dosyalar.keys()]).toEqual([`g${SAKLAMA_GUN - 1}/a.xlsx`, `g${SAKLAMA_GUN + 5}/a.xlsx`])
    expect((await pool.query('select dosyalar_silindi is not null as s, jsonb_array_length(dosyalar) as n from public.yedekler order by gun')).rows).toEqual([
      { s: false, n: 1 },
      { s: true, n: 1 },
      { s: false, n: 1 },
    ])
    expect(await eskiDosyalariSil(admin, simdi)).toBe(0)
  })

  it('birikmiş temizlik bir seferde en çok 20 yedek siler, en eskiden başlar', async () => {
    await pool.query(`insert into public.yedekler (gun, dilim, durum, baslatan, created_at, dosyalar)
      select '2026-01-01'::date + g, '12:00', 'gonderildi', 'sistem', '2026-01-01'::timestamptz + g * interval '1 day', '[]' from generate_series(21, 0, -1) g`)
    const simdi = new Date('2026-12-26T09:00:00Z')
    expect(await eskiDosyalariSil(admin, simdi)).toBe(20)
    expect((await pool.query('select gun::text as gun from public.yedekler where dosyalar_silindi is null order by gun')).rows.map((r) => r.gun)).toEqual(['2026-01-21', '2026-01-22'])
    expect(await eskiDosyalariSil(admin, simdi)).toBe(2)
  })

  it('eski dosyalar her yedekten sonra silinir; silinemese de alınan yedek başarılıdır', async () => {
    await pool.query(`insert into public.yedekler (gun, dilim, durum, baslatan, created_at, dosyalar) values ('2026-01-01', '12:00', 'gonderildi', 'sistem', '2026-01-01', '[{"ad": "a", "yol": "eski/a", "boyut": 1}]')`)
    depo.dosyalar.set('eski/a', Buffer.from('x'))
    const silme = vi.spyOn(admin.storage.from('yedekler'), 'remove').mockResolvedValueOnce({ data: null, error: { message: 'silinemedi' } } as never)
    expect(await yedekAl(admin, ISTEK)).toMatchObject({ durum: 'saklandi', hata: null })
    expect([silme.mock.calls.length, depo.dosyalar.has('eski/a')]).toEqual([1, true])
    await yedekAl(admin, { ...ISTEK, dilim: '18:30' })
    expect(depo.dosyalar.has('eski/a')).toBe(false)
  }, 60_000)

  it('üretilen tam veri dosyası açılır ve kayıt sayısını taşır', async () => {
    const s = (await yedekAl(admin, ISTEK))!
    const kitap = read(depo.dosyalar.get(s.dosyalar[2].yol)!)
    expect(utils.sheet_to_json(kitap.Sheets[kitap.SheetNames.find((x) => /payments/i.test(x))!], { header: 1 }).length).toBeGreaterThanOrEqual(1200)
  }, 60_000)

  describe('hatırlatma e-postası', () => {
    const DILIM: Dilim = { gun: '2026-12-26', saat: '12:00', zaman: Date.parse('2026-12-26T09:00:00Z') }
    const AYAR = { hatirlatma_eposta: true, uyari_rolleri: ['tahsilat_yoneticisi', 'yonetici'] }
    const an = (dk: number) => new Date(DILIM.zaman + dk * 60_000)
    const yukleme = (iso: string, tur = 'irsaliye', durum = 'committed') =>
      pool.query(`insert into public.import_batches (kind, filename, status, committed_at) values ($1, 'a.xlsx', $2, $3)`, [tur, durum, iso])
    const isaret = async () => (await satir()).hatirlatma
    const hatirlatmaHatasi = async () => (await satir()).hatirlatma_hatasi
    beforeEach(() => pool.query(`insert into public.yedekler (gun, dilim, durum, baslatan) values ('2026-12-26', '12:00', 'saklandi', 'sistem')`))

    it('uyarı alan rollerin etkin hesaplarına bir kez gider', async () => {
      await yukleme('2026-12-25T15:45:00Z')
      expect(await hatirlat(admin, AYAR, DILIM, an(1))).toBe('gonderildi')
      expect(await hatirlat(admin, AYAR, DILIM, an(6))).toBe('gerekmedi')
      expect(posta.iletiler).toHaveLength(1)
      const { ileti } = posta.iletiler[0]
      expect([ileti.to, ileti.subject]).toEqual([['t@t.local', 'y@t.local'], 'İrsaliye dosyasını yükleme zamanı (26.12.2026 12:00)'])
      expect(ileti.text).toContain('Son yükleme: 25.12.2026 18:45.')
      expect([ileti.attachments, /https?:/.test(ileti.text)]).toEqual([undefined, false])
    })

    it('aynı anda gelen iki çağrıdan yalnız biri gönderir', async () => {
      expect((await Promise.all([hatirlat(admin, AYAR, DILIM, an(1)), hatirlat(admin, AYAR, DILIM, an(1))])).sort()).toEqual(['gerekmedi', 'gonderildi'])
      expect(posta.iletiler).toHaveLength(1)
    })

    it('gerekmediğinde gitmez: kapalı, rol yok, geç kaldı, dosya yüklendi, hizmet kurulmamış', async () => {
      expect(await hatirlat(admin, { ...AYAR, hatirlatma_eposta: false }, DILIM, an(1))).toBe('gerekmedi')
      expect(await hatirlat(admin, { ...AYAR, uyari_rolleri: [] }, DILIM, an(1))).toBe('gerekmedi')
      expect(await hatirlat(admin, AYAR, DILIM, an(61))).toBe('gerekmedi')
      vi.stubEnv('YEDEK_GONDEREN', '')
      expect(await hatirlat(admin, AYAR, DILIM, an(1))).toBe('gerekmedi')
      vi.stubEnv('YEDEK_GONDEREN', 'Yedek <yedek@x.test>')
      await yukleme('2026-12-26T09:00:00Z')
      expect(await hatirlat(admin, AYAR, DILIM, an(1))).toBe('gerekmedi')
      expect([posta.iletiler.length, await isaret()]).toEqual([0, null])
    })

    it('ödeme dosyası ya da onaylanmamış irsaliye yüklemesi hatırlatmayı kaldırmaz', async () => {
      await yukleme('2026-12-26T09:00:30Z', 'odemeler')
      await pool.query(`insert into public.import_batches (kind, filename, status) values ('irsaliye', 'a.xlsx', 'preview')`)
      expect(await hatirlat(admin, AYAR, DILIM, an(1))).toBe('gonderildi')
      expect(posta.iletiler[0].ileti.text).toContain('Henüz hiç irsaliye dosyası yüklenmemiş.')
    })

    it('en son yüklemeye bakar: önceki yüklemeler dosyanın bugün yüklendiğini gizlemez', async () => {
      await yukleme('2026-12-24T15:00:00Z')
      await yukleme('2026-12-26T09:00:30Z')
      await yukleme('2026-12-25T15:00:00Z')
      expect(await hatirlat(admin, AYAR, DILIM, an(1))).toBe('gerekmedi')
      expect(posta.iletiler).toHaveLength(0)
    })

    it('yalnız kendi diliminin satırını işaretler', async () => {
      await pool.query(`insert into public.yedekler (gun, dilim, durum, baslatan) values ('2026-12-26', '18:30', 'saklandi', 'sistem'), ('2026-12-25', '12:00', 'saklandi', 'sistem')`)
      expect(await hatirlat(admin, AYAR, DILIM, an(1))).toBe('gonderildi')
      expect((await pool.query(`select gun::text as gun, dilim from public.yedekler where hatirlatma is not null`)).rows).toEqual([{ gun: '2026-12-26', dilim: '12:00' }])
    })

    it('uyarı alan rolde etkin hesap yoksa ileti istenmez', async () => {
      expect(await hatirlat(admin, { ...AYAR, uyari_rolleri: ['olmayan_rol'] }, DILIM, an(1))).toBe('gerekmedi')
      expect(posta.iletiler).toHaveLength(0)
    })

    it('okuma hatası "gerek yok" sayılmaz', async () => {
      const bozuk = (tablo: string) => {
        const zincir: object = new Proxy({}, { get: (_h, ad) => (ad === 'then' ? (r: (v: unknown) => void) => r({ data: null, error: { message: 'bağlantı koptu' } }) : () => zincir) })
        return { ...admin, from: (t: string) => (t === tablo ? zincir : admin.from(t)) } as unknown as SupabaseClient
      }
      await expect(hatirlat(bozuk('import_batches'), AYAR, DILIM, an(1))).rejects.toThrow('import_batches: bağlantı koptu')
      await expect(hatirlat(bozuk('yedekler'), AYAR, DILIM, an(1))).rejects.toThrow('yedekler: bağlantı koptu')
      // Alıcılar okunamadıysa işaret geri alınır: sonraki çağrı yeniden dener
      expect(await hatirlat(bozuk('profiles'), AYAR, DILIM, an(1))).toBe('hata')
      expect([posta.iletiler.length, await isaret(), await hatirlatmaHatasi()]).toEqual([0, null, 'Hesaplar okunamadı.'])
    })

    it('gönderilemezse nedeni dilimin kaydında durur ve sonraki çağrı yeniden dener; gidince silinir', async () => {
      const denetim = async () => (await pool.query(`select actor_email, entity_type, new_value from public.audit_log where action = 'HATIRLATMA_HATASI'`)).rows
      posta.durum = 500
      expect(await hatirlat(admin, AYAR, DILIM, an(1))).toBe('hata')
      expect([await isaret(), await hatirlatmaHatasi()]).toEqual([null, 'E-posta hizmeti yanıt vermedi (500).'])
      expect(await hatirlat(admin, AYAR, DILIM, an(6))).toBe('hata')
      // Beş dakikada bir yeni satır düşmez; nedeni denetim kaydında yazmaz (o listeyi tahsilat yöneticisi de görür)
      expect(await denetim()).toEqual([{ actor_email: 'sistem', entity_type: 'yedek', new_value: { gun: DILIM.gun, dilim: DILIM.saat } }])
      posta.durum = 200
      expect(await hatirlat(admin, AYAR, DILIM, an(11))).toBe('gonderildi')
      expect([await isaret() === null, await hatirlatmaHatasi()]).toEqual([false, null])
      expect(await denetim()).toHaveLength(1)
    })
  })
})
