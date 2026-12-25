import type { Pool } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { KULLANICI, SOCKET, kullaniciOlarak, testVeritabaniKur } from '@/lib/__tests__/testVeritabani'
import { addDaysISO } from '@/lib/engine/dates'
import { createPgShim } from '@/lib/import/__tests__/pgShim'
import { TOHUM_AD_ONEKI, tohumFirmaKodu, tohumUret } from '../uret'
import { tohumYukle, type TohumSonucu } from '../yukle'

// Uydurma veri → gerçek içe aktarma hattı → hesap (yerel Postgres, bütün göçler):
//   PG_TEST_SOCKET=/tmp/pgs npx vitest run src/lib/tohum
//
// Gerçek dosya istemez: içe aktarma ve hesap kodunun tamamı uydurma veriyle koşar.

const DB = 'tahsilat_tohum'
const BUGUN = '2026-12-25'
const AKTOR = { actorId: KULLANICI.YONETICI, actorEmail: 'y@t.local' }

describe.skipIf(!SOCKET)('uydurma veri yüklemesi (içe aktarma hattı + hesap)', () => {
  let pool: Pool
  let ilk: TohumSonucu
  const beklenen = tohumUret({ bugun: BUGUN })

  const say = async (sql: string, params: unknown[] = []) => Number((await pool.query(sql, params)).rows[0].n)

  beforeAll(async () => {
    pool = await testVeritabaniKur(DB)
    ilk = await tohumYukle(createPgShim(pool), { bugun: BUGUN, ...AKTOR })
  }, 180_000)

  afterAll(async () => {
    await pool?.end()
  })

  it('firmalar, irsaliyeler ve ödemeler üretildiği sayıda yazılır', async () => {
    expect(ilk.irsaliye).toEqual({ yeni: beklenen.ozet.irsaliye, guncellenen: 0, degismeyen: 0 })
    expect(ilk.odeme).toEqual({ yeni: beklenen.ozet.odeme, guncellenen: 0, degismeyen: 0 })
    expect(await say(`select count(*) n from public.firms`)).toBe(beklenen.ozet.firma)
    expect(await say(`select count(*) n from public.firms where name not like $1`, [`${TOHUM_AD_ONEKI} %`])).toBe(0)
    expect(await say(`select count(*) n from public.invoices`)).toBe(beklenen.ozet.irsaliye)
    expect(await say(`select count(*) n from public.payments`)).toBe(beklenen.ozet.odeme)
    expect(await say(`select count(*) n from public.installments`)).toBeGreaterThan(400)
    // Bayi listesinde olmayan firma irsaliyeden kendiliğinden oluşur
    const { rows } = await pool.query(`select is_auto_created from public.firms where code_norm = $1`, [tohumFirmaKodu(beklenen.ozet.firma)])
    expect(rows[0].is_auto_created).toBe(true)
    expect(await say(`select count(*) n from public.firms where is_auto_created`)).toBe(1)
  })

  it('özel örnekler: iptal, iade (biri borca eklenmiş), devir, inceleme, KDV, alacak, tamamlanmamış', async () => {
    expect(ilk.iptal).toBe(beklenen.ozet.iptal)
    expect(ilk.iadeOnayi).toBe(1)
    expect(await say(`select count(*) n from public.invoices where cancelled_at is not null and cancel_reason is not null`)).toBe(beklenen.ozet.iptal)
    expect(await say(`select count(*) n from public.invoices where public.fold_tr(turu_raw) like '%IADE%'`)).toBe(beklenen.ozet.iade)
    expect(await say(`select count(*) n from public.invoices where public.fold_tr(turu_raw) like '%IADE%' and sale_type_override is not null`)).toBe(1)
    expect(await say(`select count(*) n from public.invoices where is_31_12`)).toBe(beklenen.ozet.devir)
    // inceleme: bilerek konan 5 satır + henüz onaylanmamış 3 iade
    expect(await say(`select count(*) n from public.invoices where needs_review`)).toBe(beklenen.ozet.inceleme + beklenen.ozet.iade - 1)
    expect(await say(`select count(*) n from public.payments where is_kdv`)).toBe(beklenen.ozet.kdv)
    expect(await say(`select count(*) n from public.payments where is_alc`)).toBe(beklenen.ozet.alc)
    expect(await say(`select count(*) n from public.payments where not is_complete`)).toBe(beklenen.ozet.eksik)
    expect(await say(`select count(*) n from public.payments where not allocatable`)).toBe(beklenen.ozet.alc + beklenen.ozet.eksik)
    // Yalnız onaylanan iade borca girer (hesap kapsamındaki taksitler); iptal edilenler hiç girmez
    const kapsamda = (kosul: string) =>
      say(`select count(distinct s.invoice_id) n from public.v_installments_scope s join public.invoices i on i.id = s.invoice_id where ${kosul}`)
    expect(await kapsamda(`public.fold_tr(i.turu_raw) like '%IADE%'`)).toBe(1)
    expect(await kapsamda(`i.cancelled_at is not null`)).toBe(0)
    expect(await kapsamda(`i.is_31_12`)).toBe(0)
    expect(await kapsamda('true')).toBeGreaterThan(290)
  })

  it('hesap yapılmıştır: gecikmiş, ödenmiş, alacaklı ve hiç ödemeyen firmalar vardır', async () => {
    const { rows: kosu } = await pool.query(`select run_id from public.v_current_run`)
    expect(kosu).toHaveLength(1)
    const bakiye = async (kosul: string) =>
      say(`select count(*) n from public.firm_balances b join public.v_current_run c on c.run_id = b.run_id where ${kosul}`)
    expect(await bakiye('true')).toBe(beklenen.ozet.firma)
    expect(await bakiye('b.vadeli_overdue_eur_cents > 0')).toBeGreaterThanOrEqual(15)
    expect(await bakiye('b.credit_eur_cents > 0')).toBeGreaterThanOrEqual(3) // borcundan fazla ödeyenler
    expect(await bakiye('b.total_paid_eur_cents = 0 and b.total_debt_eur_cents > 0')).toBe(3) // hiç ödemeyenler
    expect(await bakiye('b.total_paid_eur_cents > 0')).toBe(beklenen.ozet.firma - 3)
    // Ödemelerin bir kısmı taksitlere dağıtılmıştır; açık ve kapanmış taksitler birlikte bulunur
    expect(await say(`select count(*) n from public.allocations a join public.v_current_run c on c.run_id = a.run_id`)).toBeGreaterThan(150)
    expect(await say(`select count(*) n from public.installments where remaining_eur_cents = 0`)).toBeGreaterThan(100)
    expect(await say(`select count(*) n from public.installments where remaining_eur_cents > 0 and due_date < $1`, [BUGUN])).toBeGreaterThan(50)
    expect(await say(`select count(*) n from public.installments where remaining_eur_cents > 0 and due_date >= $1`, [BUGUN])).toBeGreaterThan(10)
    // KDV ön ödemeleri eşleşen irsaliyeye bağlanır; biri bilerek eşleşmez
    expect(
      await say(`select count(distinct a.payment_id) n from public.allocations a join public.payments p on p.id = a.payment_id
                 join public.v_current_run c on c.run_id = a.run_id where p.is_kdv`),
    ).toBe(beklenen.ozet.kdv - 1)
  })

  it('sorumlular: firmaların yarısı etkin pazarlamacıya bağlanır, yarısı sorumlusuz kalır', async () => {
    expect(ilk.sorumluAtanan).toBe(beklenen.sorumluAtanacak.length)
    expect(await say(`select count(*) n from public.firms where pazarlamaci_email = 'paz@t.local'`)).toBe(beklenen.sorumluAtanacak.length)
    expect(await say(`select count(*) n from public.firms where coalesce(btrim(pazarlamaci_email), '') = ''`)).toBe(beklenen.ozet.firma - beklenen.sorumluAtanacak.length)
    // Pazarlamacı yalnız kendi firmalarını ve onların kayıtlarını görür (RLS)
    const [{ n: firmaGorunen }] = await kullaniciOlarak<{ n: string }>(pool, KULLANICI.PAZ, `select count(*) n from public.firms`)
    expect(Number(firmaGorunen)).toBe(beklenen.sorumluAtanacak.length)
    const [{ n: disarida }] = await kullaniciOlarak<{ n: string }>(
      pool,
      KULLANICI.PAZ,
      `select count(*) n from public.invoices i join public.firms f on f.id = i.firm_id where f.pazarlamaci_email is distinct from 'paz@t.local'`,
    )
    expect(Number(disarida)).toBe(0)
    const [{ n: yoneticiGorunen }] = await kullaniciOlarak<{ n: string }>(pool, KULLANICI.YONETICI, `select count(*) n from public.firms`)
    expect(Number(yoneticiGorunen)).toBe(beklenen.ozet.firma)
  })

  it('her adım denetim kaydına düşer', async () => {
    const eylem = (a: string) => say(`select count(*) n from public.audit_log where action = $1`, [a])
    expect(await eylem('UYDURMA_VERI_YUKLEME')).toBe(1)
    expect(await eylem('IPTAL')).toBe(beklenen.ozet.iptal)
    expect(await eylem('TIP_DEGISIKLIGI')).toBe(1)
    expect(await eylem('SORUMLU_ATAMA')).toBe(beklenen.sorumluAtanacak.length)
    expect(await eylem('ODEME_AKTARIMI')).toBe(1)
    expect(await say(`select count(*) n from public.import_batches where status = 'committed'`)).toBe(2)
  })

  it('yeniden çalıştırılınca hiçbir kayıt çoğalmaz ve değişmez', async () => {
    const once = await pool.query(`select fis_no, invoice_date, amount_eur_cents, cancelled_at is not null as iptal, sale_type_override from public.invoices order by fis_no`)
    const ikinci = await tohumYukle(createPgShim(pool), { bugun: BUGUN, ...AKTOR })
    expect(ikinci.irsaliye).toEqual({ yeni: 0, guncellenen: 0, degismeyen: beklenen.ozet.irsaliye })
    expect(ikinci.odeme).toEqual({ yeni: 0, guncellenen: 0, degismeyen: beklenen.ozet.odeme })
    expect(ikinci.iptal).toBe(0)
    expect(ikinci.iadeOnayi).toBe(0)
    expect(ikinci.sorumluAtanan).toBe(0)
    const sonra = await pool.query(`select fis_no, invoice_date, amount_eur_cents, cancelled_at is not null as iptal, sale_type_override from public.invoices order by fis_no`)
    expect(sonra.rows).toEqual(once.rows)
    expect(await say(`select count(*) n from public.firms`)).toBe(beklenen.ozet.firma)
    expect(await say(`select count(*) n from public.payments`)).toBe(beklenen.ozet.odeme)
  }, 180_000)

  it('başka bir günde çalıştırılınca aynı kayıtların yalnız tarihi kayar', async () => {
    // Geriye doğru 10 gün (aynı yıl): eski yüklemeden kalan tek bir kayıt bile yeni "bugün"den ileride görünürdü
    const baskaGun = addDaysISO(BUGUN, -10)
    const taksitOnce = await say(`select count(*) n from public.installments`)
    const ucuncu = await tohumYukle(createPgShim(pool), { bugun: baskaGun, ...AKTOR })
    expect(ucuncu.irsaliye.yeni).toBe(0)
    expect(ucuncu.odeme).toEqual({ yeni: 0, guncellenen: beklenen.ozet.odeme, degismeyen: 0 })
    expect(await say(`select count(*) n from public.invoices`)).toBe(beklenen.ozet.irsaliye)
    expect(await say(`select count(*) n from public.payments`)).toBe(beklenen.ozet.odeme)
    expect(await say(`select count(*) n from public.firms`)).toBe(beklenen.ozet.firma)
    // devir satırları (önceki yılın 31.12'si) yerinde kalır; diğerleri 10 gün kayar
    expect(ucuncu.irsaliye.guncellenen).toBe(beklenen.ozet.irsaliye - beklenen.ozet.devir)
    expect(ucuncu.irsaliye.degismeyen).toBe(beklenen.ozet.devir)
    expect(await say(`select count(*) n from public.invoices where cancelled_at is not null`)).toBe(beklenen.ozet.iptal)
    // taksit sayısı plan biçimine bağlıdır, takvime değil
    expect(await say(`select count(*) n from public.installments`)).toBe(taksitOnce)
    expect(await say(`select count(*) n from public.payments where islem_tarihi::date > $1`, [baskaGun])).toBe(0)
    expect(await say(`select count(*) n from public.invoices where invoice_date > $1`, [baskaGun])).toBe(0)
  }, 180_000)
})
