import { NextResponse } from 'next/server'
import { apiSession } from '@/lib/auth'
import { chunkedWrite } from '@/lib/db'
import { DOSYA_BUTCE_MS, SureAsimi, YAVAS_DOSYA_MESAJI, sureliCalistir } from '@/lib/guvenlik/kuralSuresi'
import { createAdminSupabase } from '@/lib/supabase/admin'
import { diffIrsaliye } from '@/lib/import/diff'
import { parseIrsaliyeXls } from '@/lib/import/irsaliyeParser'
import { gecerliKodlar, kategorileriYukle, kuralImzasi, kurallariYukle } from '@/lib/kategoriler'

export const runtime = 'nodejs'
export const maxDuration = 60

const MAX_FILE_BYTES = 15 * 1024 * 1024

export async function POST(request: Request) {
  const session = await apiSession(['yonetici', 'tahsilat_yoneticisi'])
  if (!session) return NextResponse.json({ error: 'Bu işlem için yetkiniz yok.' }, { status: 403 })

  const form = await request.formData().catch(() => null)
  const file = form?.get('file')
  if (!(file instanceof File)) {
    return NextResponse.json({ error: 'Dosya bulunamadı. Lütfen .xls dosyasını seçin.' }, { status: 400 })
  }
  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json({ error: 'Dosya 15 MB sınırını aşıyor.' }, { status: 400 })
  }

  // Satış kategorisi panelden yönetilen kurallarla belirlenir (0007)
  const admin = createAdminSupabase()
  const [kategoriler, kurallar] = await Promise.all([kategorileriYukle(admin), kurallariYukle(admin)])

  let parsed
  try {
    // Süre sınırı: kayıtlı bir düzenli ifade bu dosyadaki bir değerde çok yavaş
    // çalışırsa iş kesilir (sunucu örneği kilitlenmez — bkz. guvenlik/kuralSuresi.ts)
    const icerik = await file.arrayBuffer()
    const kodlar = gecerliKodlar(kategoriler)
    parsed = sureliCalistir(() => parseIrsaliyeXls(icerik, kurallar, kodlar), DOSYA_BUTCE_MS)
  } catch (e) {
    if (e instanceof SureAsimi) return NextResponse.json({ error: YAVAS_DOSYA_MESAJI }, { status: 400 })
    return NextResponse.json(
      { error: 'Dosya okunamadı. Geçerli bir Excel (.xls/.xlsx) olduğundan emin olun. Detay: ' + (e instanceof Error ? e.message : String(e)) },
      { status: 400 },
    )
  }
  if (parsed.records.length === 0) {
    return NextResponse.json({ error: parsed.warnings.join(' ') || 'Dosyada irsaliye satırı bulunamadı.' }, { status: 400 })
  }

  const { rows, existingByFisNo } = await diffIrsaliye(admin, parsed.records)

  const { data: batch, error: batchError } = await admin
    .from('import_batches')
    .insert({ kind: 'irsaliye', filename: file.name.slice(0, 200), uploaded_by: session.email, status: 'preview' })
    .select('id')
    .single()
  if (batchError || !batch) {
    return NextResponse.json({ error: 'Önizleme kaydedilemedi: ' + batchError?.message }, { status: 500 })
  }

  const stagedRows = [
    ...rows.map((r) => ({
      batch_id: batch.id,
      row_index: r.rowIndex,
      natural_key: r.naturalKey,
      payload: r.payload,
      diff_status: r.status,
      changed_fields: r.changedFields,
    })),
    ...parsed.invalids.map((r) => ({
      batch_id: batch.id,
      row_index: r.rowIndex,
      natural_key: r.preview,
      payload: { error: r.error },
      diff_status: 'invalid' as const,
      changed_fields: [],
      error: r.error,
    })),
  ]
  try {
    await chunkedWrite(stagedRows, (chunk) => admin.from('import_rows').insert(chunk))
  } catch (e) {
    return NextResponse.json({ error: 'Önizleme satırları kaydedilemedi: ' + (e instanceof Error ? e.message : String(e)) }, { status: 500 })
  }

  const counts: Record<string, number> = {}
  for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1
  if (parsed.invalids.length > 0) counts.invalid = parsed.invalids.length

  const samples = {
    updated: rows.filter((r) => r.status === 'updated').slice(0, 20).map((r) => ({ key: r.naturalKey, fields: r.changedFields })),
    needs_review: rows.filter((r) => r.status === 'needs_review').slice(0, 20).map((r) => r.naturalKey),
    invalid: parsed.invalids.slice(0, 20),
  }

  // Kurallar değiştiği için tipi değişecek mevcut irsaliyeler (elle sınıflandırılmışlar hariç)
  const tipDegisecek = parsed.records.filter((r) => {
    const ex = existingByFisNo.get(r.fisNo)
    return !!ex && ex.sale_type_override === null && ex.sale_type_auto !== r.saleTypeAuto
  }).length
  if (tipDegisecek > 0) counts.tip_degisecek = tipDegisecek

  // Kural imzası: uygulama anında kurallar değişmişse önizleme bayat sayılır
  await admin.from('import_batches').update({ stats: { ...counts, kural_imzasi: kuralImzasi(kurallar, kategoriler) } }).eq('id', batch.id)

  return NextResponse.json({
    batchId: batch.id,
    counts,
    total: rows.length + parsed.invalids.length,
    warnings: parsed.warnings,
    samples,
  })
}
