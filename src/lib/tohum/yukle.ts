import type { SupabaseClient } from '@supabase/supabase-js'
import { chunkedWrite, writeAudit } from '@/lib/db'
import { parseBayilerXlsx } from '@/lib/import/bayilerParser'
import { bayiFirmaSatiri, sekleGoreGrupla } from '@/lib/import/bayiYaz'
import { commitIrsaliyeBatch } from '@/lib/import/commitIrsaliye'
import { commitOdemelerBatch, fetchExistingPayments, odemeChangedFields } from '@/lib/import/commitOdemeler'
import { diffIrsaliye } from '@/lib/import/diff'
import { parseIrsaliyeXls } from '@/lib/import/irsaliyeParser'
import { parseOdemelerXlsx } from '@/lib/import/odemelerParser'
import { auditInvoiceChange, loadInvoiceForOps, overrideDegeri, refreshInstallmentSides, regenerateInstallments } from '@/lib/invoiceOps'
import { gecerliKodlar, kategorileriYukle, kuralImzasi, kurallariYukle } from '@/lib/kategoriler'
import { tarafHaritasi } from '@/lib/kategoriMeta'
import { tohumKitaplari } from './kitap'
import { tohumUret } from './uret'

/**
 * yukle.ts — Uydurma veriyi veritabanına yazar. Yalnız TEST veritabanında çağrılır;
 * hangi veritabanına bağlı olunduğunu ÇAĞIRAN doğrular (bkz. api/admin/tohum).
 *
 * Veri, gerçek içe aktarma hattından geçer: aynı ayrıştırıcılar, aynı önizleme
 * kayıtları, aynı "uygula" işlevleri, aynı hesap. Yalnız ekler ve günceller, hiçbir
 * kaydı silmez; yeniden çalıştırılınca kayıtlar çoğalmaz.
 */

export interface TohumSonucu {
  firma: number
  irsaliye: { yeni: number; guncellenen: number; degismeyen: number }
  odeme: { yeni: number; guncellenen: number; degismeyen: number }
  iptal: number
  iadeOnayi: number
  sorumluAtanan: number
  taksit: number
}

export interface TohumYukleSecenekleri {
  /** Verinin "bugün"ü (YYYY-AA-GG) */
  bugun: string
  /** İşlemi başlatan kullanıcı (denetim kaydı için) */
  actorId: string | null
  actorEmail: string
}

const DOSYA = { irsaliye: 'uydurma-irsaliyeler.xlsx', odeme: 'uydurma-odemeler.xlsx' }

async function onizlemeAc(admin: SupabaseClient, kind: 'irsaliye' | 'odemeler', filename: string, actorEmail: string): Promise<string> {
  const { data, error } = await admin.from('import_batches').insert({ kind, filename, uploaded_by: actorEmail, status: 'preview' }).select('id').single()
  if (error || !data) throw new Error('İçe aktarma kaydı açılamadı: ' + (error?.message ?? 'bilinmeyen hata'))
  return (data as { id: string }).id
}

export async function tohumYukle(admin: SupabaseClient, sec: TohumYukleSecenekleri): Promise<TohumSonucu> {
  const veri = tohumUret({ bugun: sec.bugun })
  const kitaplar = tohumKitaplari(veri)
  const simdi = new Date().toISOString()

  // ---- 1) Firmalar (bayi listesi) ----
  const bayiler = parseBayilerXlsx(kitaplar.bayiler)
  if (bayiler.invalids.length > 0) throw new Error('Uydurma bayi listesi okunamadı: ' + bayiler.invalids[0].error)
  for (const grup of sekleGoreGrupla(bayiler.records.map((r) => bayiFirmaSatiri(r, simdi)))) {
    await chunkedWrite(grup, (chunk) => admin.from('firms').upsert(chunk, { onConflict: 'code_norm' }))
  }

  // ---- 2) İrsaliyeler: ayrıştır → önizleme → uygula ----
  const [kategoriler, kurallar] = await Promise.all([kategorileriYukle(admin), kurallariYukle(admin)])
  const irsaliyeler = parseIrsaliyeXls(kitaplar.irsaliyeler, kurallar, gecerliKodlar(kategoriler))
  if (irsaliyeler.invalids.length > 0) throw new Error('Uydurma irsaliye dökümü okunamadı: ' + irsaliyeler.invalids[0].error)
  const { rows: irsaliyeSatirlari } = await diffIrsaliye(admin, irsaliyeler.records)
  const irsaliyeBatch = await onizlemeAc(admin, 'irsaliye', DOSYA.irsaliye, sec.actorEmail)
  await chunkedWrite(
    irsaliyeSatirlari.map((r) => ({
      batch_id: irsaliyeBatch,
      row_index: r.rowIndex,
      natural_key: r.naturalKey,
      payload: r.payload,
      diff_status: r.status,
      changed_fields: r.changedFields,
    })),
    (chunk) => admin.from('import_rows').insert(chunk),
  )
  await admin.from('import_batches').update({ stats: { kural_imzasi: kuralImzasi(kurallar, kategoriler) } }).eq('id', irsaliyeBatch)
  const irsaliyeSonucu = await commitIrsaliyeBatch(admin, irsaliyeBatch, sec.actorEmail)

  // ---- 3) Birkaç iptal ve bir iade onayı (ekrandaki işlemlerle aynı alanlar, aynı denetim kaydı) ----
  const harita = tarafHaritasi(kategoriler)
  const irsaliyeBul = async (fisNo: string) => {
    const { data } = await admin.from('invoices').select('id').eq('fis_no', fisNo).maybeSingle()
    const id = (data as { id: string } | null)?.id
    return id ? loadInvoiceForOps(admin, id) : null
  }

  let iptal = 0
  for (const { fisNo, sebep } of veri.iptaller) {
    const inv = await irsaliyeBul(fisNo)
    if (!inv || inv.cancelled_at !== null) continue
    const { error } = await admin
      .from('invoices')
      .update({ cancelled_at: simdi, cancelled_by: sec.actorEmail, cancel_reason: sebep, updated_at: simdi })
      .eq('id', inv.id)
    if (error) throw new Error(`${fisNo} iptal edilemedi: ${error.message}`)
    await auditInvoiceChange(admin, sec.actorEmail, inv, [{ action: 'IPTAL', field: 'iptal', oldValue: false, newValue: true, reason: sebep }])
    iptal++
  }

  let iadeOnayi = 0
  for (const fisNo of veri.iadeOnaylari) {
    const inv = await irsaliyeBul(fisNo)
    if (!inv || inv.sale_type_override !== null) continue
    const secilen = inv.sale_type_auto
    const yeni = overrideDegeri(inv, secilen)
    const { error } = await admin.from('invoices').update({ sale_type_override: yeni, needs_review: false, updated_at: simdi }).eq('id', inv.id)
    if (error) throw new Error(`${fisNo} iadesi onaylanamadı: ${error.message}`)
    inv.sale_type_override = yeni
    await refreshInstallmentSides(admin, inv, harita)
    await regenerateInstallments(admin, inv, { tarafHaritasi: harita })
    await auditInvoiceChange(admin, sec.actorEmail, inv, [
      { action: 'TIP_DEGISIKLIGI', field: 'satis_tipi', oldValue: null, newValue: secilen, reason: 'İade borca eklendi (kategori açıkça seçildi)' },
    ])
    iadeOnayi++
  }

  // ---- 4) Sorumlular: firmaların ilk yarısı, etkin pazarlamacılara sırayla ----
  //      Yalnız sorumlusu OLMAYAN firmalara atanır; var olan atama değişmez.
  let sorumluAtanan = 0
  const { data: pazRaw } = await admin.from('profiles').select('email').eq('role', 'pazarlamaci').eq('is_active', true).order('email')
  const pazarlamacilar = ((pazRaw as Array<{ email: string }> | null) ?? []).map((p) => (p.email ?? '').trim().toLowerCase()).filter(Boolean)
  if (pazarlamacilar.length > 0) {
    const { data: firmaRaw } = await admin.from('firms').select('id, code_norm, pazarlamaci_email').in('code_norm', veri.sorumluAtanacak).order('code_norm')
    const atanacak = ((firmaRaw as Array<{ id: string; code_norm: string; pazarlamaci_email: string | null }> | null) ?? []).filter(
      (f) => !(f.pazarlamaci_email ?? '').trim(),
    )
    const gruplar = new Map<string, string[]>()
    for (const f of atanacak) {
      // Sıra firma kodundaki numaradan gelir: hangi firmanın kime gideceği her çalıştırmada aynıdır
      const sira = parseInt(f.code_norm.replace(/\D/g, ''), 10) || 0
      const email = pazarlamacilar[sira % pazarlamacilar.length]
      const liste = gruplar.get(email)
      if (liste) liste.push(f.id)
      else gruplar.set(email, [f.id])
    }
    for (const [email, firmIds] of gruplar) {
      const { data, error } = await admin.rpc('rpc_sorumlu_ata', { p_firm_ids: firmIds, p_email: email, p_actor_id: sec.actorId, p_actor_email: sec.actorEmail })
      if (error) throw new Error('Sorumlu atanamadı: ' + error.message)
      sorumluAtanan += typeof data === 'number' ? data : 0
    }
  }

  // ---- 5) Ödemeler: ayrıştır → önizleme → uygula (sonunda bütün hesap yeniden yapılır) ----
  const odemeler = parseOdemelerXlsx(kitaplar.odemeler)
  if (odemeler.invalids.length > 0) throw new Error('Uydurma ödeme kitabı okunamadı: ' + odemeler.invalids[0].error)
  const mevcut = await fetchExistingPayments(
    admin,
    odemeler.records.map((r) => r.islemKodu),
  )
  const odemeBatch = await onizlemeAc(admin, 'odemeler', DOSYA.odeme, sec.actorEmail)
  await chunkedWrite(
    odemeler.records.map((rec) => {
      const ex = mevcut.get(rec.islemKodu)
      const degisen = ex ? odemeChangedFields(rec, ex) : []
      return {
        batch_id: odemeBatch,
        row_index: rec.rowIndex,
        natural_key: rec.islemKodu,
        payload: rec,
        diff_status: !ex ? 'new' : degisen.length > 0 ? 'updated' : 'unchanged',
        changed_fields: degisen,
      }
    }),
    (chunk) => admin.from('import_rows').insert(chunk),
  )
  const odemeSonucu = await commitOdemelerBatch(admin, odemeBatch, sec.actorEmail)

  const sonuc: TohumSonucu = {
    firma: veri.ozet.firma,
    irsaliye: { yeni: irsaliyeSonucu.inserted, guncellenen: irsaliyeSonucu.updated, degismeyen: irsaliyeSonucu.unchanged },
    odeme: { yeni: odemeSonucu.inserted, guncellenen: odemeSonucu.updated, degismeyen: odemeSonucu.unchanged },
    iptal,
    iadeOnayi,
    sorumluAtanan,
    taksit: irsaliyeSonucu.installmentsRebuilt,
  }

  await writeAudit(admin, [
    {
      actorEmail: sec.actorEmail,
      entityType: 'sistem',
      entityId: 'uydurma_veri',
      action: 'UYDURMA_VERI_YUKLEME',
      newValue: { ...sonuc, bugun: sec.bugun },
      reason: 'Test veritabanına uydurma veri yüklendi',
    },
  ])

  return sonuc
}
