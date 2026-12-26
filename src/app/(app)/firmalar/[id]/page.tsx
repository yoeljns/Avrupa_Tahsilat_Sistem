import { Fragment } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import InvoiceActions from '@/components/InvoiceActions'
import KategoriRozeti from '@/components/KategoriRozeti'
import MigrationNeeded, { gocEksikMi } from '@/components/MigrationNeeded'
import BolumeKaydir from '@/components/firmalar/BolumeKaydir'
import ParcaliSatir from '@/components/pano/ParcaliSatir'
import { isStaffRole, requireUser } from '@/lib/auth'
import { firmaGecikmeKirilimi, firmaVadeOzeti, taksitDurumu, type TaksitDurumTuru, type TarafVadeOzeti } from '@/lib/firma/vadeOzeti'
import { eur, todayISO, trDate, trMonth } from '@/lib/format'
import { SINIFSIZ_KOD, kategoriBul, kategoriEtiketi, tarafAdlari } from '@/lib/kategoriMeta'
import { firmaDetay, type FirmaDetay, type FirmaDetayTahsis, type FirmaDetayTaksit } from '@/lib/queries'
import { createServerSupabase } from '@/lib/supabase/server'
import { gunAdi } from '@/lib/takvim'

export const dynamic = 'force-dynamic'

/** Vade takvimindeki "Durum" rozetinin rengi (yazısı ve sınırları: lib/firma/vadeOzeti.ts → taksitDurumu) */
const DURUM_SINIFI: Record<TaksitDurumTuru, string> = {
  odendi: 'bg-emerald-50 text-emerald-700',
  gecikti: 'bg-red-50 text-red-700 font-semibold',
  bugun: 'bg-amber-50 text-amber-800 font-semibold',
  yakin: 'bg-amber-50 text-amber-800',
  ileri: 'bg-slate-100 text-slate-600',
}

/** Bakiye kartının alt satırı: o tarafın vadesi geçmiş kalanı ve kalanı olan ilk vadesi (bugüne göre) */
function TarafVadeSatiri({ ozet }: { ozet: TarafVadeOzeti }) {
  return (
    <p className="mt-1 text-xs text-slate-500">
      Vadesi geçmiş: <span className="tabular-nums text-red-600">{eur(ozet.gecikmis)}</span>
      {ozet.ilkVade && <> · İlk vade: {trDate(ozet.ilkVade)}</>}
    </p>
  )
}

/** Vade listesini kısa yazar: aynı yıldaki tarihler '05.03 · 05.04 · 05.05.2026' */
function vadeListesi(taksitler: FirmaDetayTaksit[]): string {
  if (taksitler.length === 0) return ''
  const tarihler = taksitler.map((t) => t.due_date).sort()
  const yillar = new Set(tarihler.map((d) => d.slice(0, 4)))
  if (yillar.size === 1 && tarihler.length > 1) {
    const kisa = tarihler.map((d) => `${d.slice(8, 10)}.${d.slice(5, 7)}`)
    return kisa.join(' · ') + '.' + tarihler[0].slice(0, 4)
  }
  return tarihler.map((d) => trDate(d)).join(' · ')
}

export default async function FirmaDetayPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ tum?: string }>
}) {
  const { id } = await params
  const tumTaksitler = (await searchParams).tum === '1'
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const session = await requireUser()
  const staff = isStaffRole(session.role)
  const supabase = await createServerSupabase()

  // TEK ağ turu: firma + irsaliyeler + taksitler + ödemeler + tahsisler + bakiye
  let veri: FirmaDetay | null
  try {
    veri = await firmaDetay(supabase, id)
  } catch (e) {
    if (gocEksikMi('Firma kartı', e)) return <MigrationNeeded />
    throw e
  }
  if (!veri) notFound()

  const { firma: firm, irsaliyeler: invoices, taksitler: installments, odemeler: payments, tahsisler: allocations } = veri
  const bal = veri.bakiye
  const kategoriler = veri.kategoriler
  /** Kategorisi "hesaba katılmaz" olan (sınıflandırılmamış hariç) irsaliye */
  const hesapDisiMi = (kod: string) => kod !== SINIFSIZ_KOD && kategoriBul(kategoriler, kod)?.taraf === null

  const instByInvoice = new Map<string, FirmaDetayTaksit[]>()
  for (const t of installments) {
    const arr = instByInvoice.get(t.invoice_id)
    if (arr) arr.push(t)
    else instByInvoice.set(t.invoice_id, [t])
  }
  const invoiceById = new Map(invoices.map((i) => [i.id, i]))
  const allocByPayment = new Map<string, FirmaDetayTahsis[]>()
  for (const a of allocations) {
    const arr = allocByPayment.get(a.payment_id)
    if (arr) arr.push(a)
    else allocByPayment.set(a.payment_id, [a])
  }

  // Vadesi geçmiş ve ilk vade BUGÜNE göre canlı hesaplanır (son hesap anına göre değil; kayıtlı
  // bakiye alanları kullanılmaz). Taraf taraf ve iki taraf birlikte: Konsinye ve Peşin kartları
  // kendi tarafını, kartların altındaki şerit toplamı ve kırılımını gösterir (Firmalar listesi
  // ve Pano ile aynı kural: kalan > 0 ve vade < bugün).
  const today = todayISO()
  const vade = firmaVadeOzeti(installments, today)
  const gecikmeKirilimi = firmaGecikmeKirilimi(vade, eur)

  // Vade takvimi: tahsise giren (kalanı hesaplanmış) taksitler, aya göre gruplu
  const vadeGruplari: Array<{ ay: string; kalan: number; taksitler: FirmaDetayTaksit[] }> = []
  const buAy = today.slice(0, 7)
  for (const t of installments
    .filter((x) => x.remaining_eur_cents !== null)
    .sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : a.seq - b.seq))) {
    const ay = t.due_date.slice(0, 7)
    let g = vadeGruplari[vadeGruplari.length - 1]
    if (!g || g.ay !== ay) vadeGruplari.push((g = { ay, kalan: 0, taksitler: [] }))
    g.taksitler.push(t)
    g.kalan += t.remaining_eur_cents ?? 0
  }
  // Tamamen ödenmiş GEÇMİŞ aylar varsayılan olarak tek satıra katlanır (okunaklılık)
  const katlanan = (g: { ay: string; kalan: number }) => !tumTaksitler && g.kalan <= 0 && g.ay < buAy
  const katlananSayisi = vadeGruplari.filter(katlanan).length

  // Açık borcun kategori kırılımı (iki ve daha fazla kategoride borç varsa gösterilir)
  const kategoriKirilimi = new Map<string, number>()
  for (const t of installments) {
    const kalan = t.remaining_eur_cents ?? 0
    const inv = invoiceById.get(t.invoice_id)
    if (kalan > 0 && inv) kategoriKirilimi.set(inv.sale_type, (kategoriKirilimi.get(inv.sale_type) ?? 0) + kalan)
  }
  const kirilim = Array.from(kategoriKirilimi.entries()).sort(
    (a, b) => (kategoriBul(kategoriler, a[0])?.sira ?? 999) - (kategoriBul(kategoriler, b[0])?.sira ?? 999),
  )

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">
            {firm.code_norm} — {firm.name}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {[firm.city, firm.segment && `Segment ${firm.segment}`, firm.phone, firm.pazarlamaci_email]
              .filter(Boolean)
              .join(' · ') || 'Detay bilgisi yok'}
          </p>
        </div>
        <Link href="/firmalar" className="text-sm text-blue-700 hover:underline">
          ← Firma listesi
        </Link>
      </div>

      {/* Bakiye kartları */}
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500" title={tarafAdlari(kategoriler, 'VADELI')}>
            Konsinye Açık Borç
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums">{eur(bal?.vadeli_open_eur_cents ?? 0)}</p>
          <TarafVadeSatiri ozet={vade.VADELI} />
        </div>
        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500" title={tarafAdlari(kategoriler, 'PESIN')}>
            Peşin Açık Borç
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums">{eur(bal?.pesin_open_eur_cents ?? 0)}</p>
          {/* Peşin tarafının satırı yalnız o tarafta kalanı olan taksit varken */}
          {vade.PESIN.acikTaksit > 0 && <TarafVadeSatiri ozet={vade.PESIN} />}
        </div>
        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Toplam Ödeme</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-emerald-600">{eur(bal?.total_paid_eur_cents ?? 0)}</p>
          <p className="mt-1 text-xs text-slate-500">Tahsise giren ödemeler (eşleşen KDV 1/5 dahil)</p>
        </div>
        <div className="rounded-2xl bg-white p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Alacak</p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-emerald-600">{eur(bal?.credit_eur_cents ?? 0)}</p>
          <p className="mt-1 text-xs text-slate-500">Fazla ödeme — bir sonraki borçtan düşülür</p>
        </div>
      </div>

      {/* İki taraf birlikte: vadesi geçmiş toplamı, Konsinye / Peşin kırılımı ve ilk vade.
          Firmalar listesindeki "Vadesi geçmiş" ve "İlk vade" sütunlarıyla aynı rakamlardır. */}
      {vade.tum.acikTaksit > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 rounded-2xl bg-white px-5 py-3 text-sm shadow-sm">
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-xs font-medium tracking-wide text-slate-500 uppercase">Vadesi geçmiş</span>
            <span className={'tabular-nums font-semibold ' + (vade.tum.gecikmis > 0 ? 'text-red-600' : 'text-slate-800')}>{eur(vade.tum.gecikmis)}</span>
            {gecikmeKirilimi && (
              <span className="text-xs tabular-nums text-slate-500">
                <ParcaliSatir metin={gecikmeKirilimi} />
              </span>
            )}
          </span>
          <span className="inline-flex items-center gap-x-2">
            <span className="text-xs font-medium tracking-wide text-slate-500 uppercase">İlk vade</span>
            <span className="tabular-nums font-semibold text-slate-800">{trDate(vade.tum.ilkVade)}</span>
          </span>
        </div>
      )}

      {kirilim.length >= 2 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-white px-5 py-3 text-sm shadow-sm">
          <span className="text-xs font-medium tracking-wide text-slate-500 uppercase">Açık borç kategorileri</span>
          {kirilim.map(([kod, tutar]) => (
            <span key={kod} className="inline-flex items-center gap-1.5">
              <KategoriRozeti kod={kod} meta={kategoriler} />
              <span className="tabular-nums font-semibold text-slate-800">{eur(tutar)}</span>
            </span>
          ))}
        </div>
      )}

      {/* İrsaliyeler */}
      <section className="mt-8">
        <h2 className="font-semibold text-slate-900">İrsaliyeler ({invoices.length})</h2>
        <div className="mt-2 overflow-x-auto rounded-2xl bg-white shadow-sm">
          <table className="w-full min-w-max text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2">Fiş No</th>
                <th className="px-3 py-2">Tarih</th>
                <th className="px-3 py-2">Tip</th>
                <th className="px-3 py-2">Vade / Plan</th>
                <th className="px-3 py-2 text-right">Tutar €</th>
                <th className="px-3 py-2 text-right">Kalan €</th>
                <th className="px-3 py-2">Durum</th>
                {staff && <th className="px-3 py-2 text-right">İşlem</th>}
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => {
                const insts = (instByInvoice.get(inv.id) ?? []).slice().sort((a, b) => a.seq - b.seq)
                const remaining = insts.reduce((s, t) => s + (t.remaining_eur_cents ?? 0), 0)
                const elle = insts.some((t) => t.source === 'manual')
                const tarihsiz = insts.some((t) => t.no_date_flag)
                const etkinPlan = inv.plan_override_note ?? inv.odeme_plani_raw
                return (
                  <tr
                    key={inv.id}
                    className={'border-b border-slate-100 align-top ' + (inv.is_cancelled ? 'opacity-50' : hesapDisiMi(inv.sale_type) ? 'bg-slate-50/70 text-slate-500' : '')}
                  >
                    <td className="px-3 py-2 font-medium">{inv.fis_no}</td>
                    <td className="px-3 py-2">{trDate(inv.invoice_date)}</td>
                    <td className="px-3 py-2">
                      <KategoriRozeti kod={inv.sale_type} meta={kategoriler} />
                      {inv.sale_type_override && (
                        <span className="ml-1 rounded bg-blue-100 px-1 text-xs text-blue-700" title={`İçe aktarılan: ${kategoriEtiketi(kategoriler, inv.sale_type_auto)}`}>
                          düzenlendi
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2" title={inv.plan_parse_note ?? undefined}>
                      {/* Gerçek vade tarihleri (taksitlerden) — düzenleme anında burada görünür */}
                      {insts.length > 0 ? (
                        <span className={'tabular-nums ' + (tarihsiz ? 'text-amber-600' : 'text-slate-800')}>{vadeListesi(insts)}</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                      <div className="mt-0.5 text-xs text-slate-500">
                        {elle ? (
                          <span className="rounded bg-blue-100 px-1 text-blue-700" title={`Dosyadaki plan: ${inv.odeme_plani_raw || '—'}`}>
                            elle girilen taksitler
                          </span>
                        ) : inv.plan_override_note !== null ? (
                          <>
                            Plan: {etkinPlan || '—'}{' '}
                            <span className="rounded bg-blue-100 px-1 text-blue-700" title={`Dosyadaki plan: ${inv.odeme_plani_raw || '—'}`}>
                              düzenlendi
                            </span>
                          </>
                        ) : tarihsiz ? (
                          <span className="text-amber-600">tarih girilmedi — irsaliye tarihi kullanıldı</span>
                        ) : etkinPlan ? (
                          <>Plan: {etkinPlan}</>
                        ) : insts.length > 0 && insts.every((t) => t.source === 'default_invoice_date') ? (
                          // Yalnız vade gerçekten irsaliye tarihinden geldiyse; plandan kurulmuş taksitlerde yanlış olurdu
                          <>Plan yok — vade irsaliye tarihi</>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {eur(inv.amount_eur_cents)}
                      {inv.amount_eur_cents_override !== null && (
                        <span className="ml-1 rounded bg-blue-100 px-1 text-xs text-blue-700">düzenlendi</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{inv.is_allocatable ? eur(remaining) : '—'}</td>
                    <td className="px-3 py-2 text-xs">
                      {inv.is_cancelled && <span className="rounded bg-red-100 px-1.5 py-0.5 text-red-700" title={inv.cancel_reason ?? ''}>İptal</span>}
                      {inv.is_31_12 && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-600" title="31 Aralık tarihli irsaliyeler sistemde dikkate alınmaz">31/12</span>}
                      {inv.is_iade && (
                        <span
                          className="rounded bg-violet-100 px-1.5 py-0.5 text-violet-700"
                          title={inv.is_allocatable ? 'İade irsaliyesi — yönetici kararıyla borca dahil' : 'İade irsaliyesi — borca eklenmez'}
                        >
                          İade{inv.is_allocatable ? ' (borçta)' : ''}
                        </span>
                      )}
                      {(inv.excluded_override ?? inv.is_excluded_firm) && !inv.is_31_12 && !inv.is_cancelled && (
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-600">Takip dışı</span>
                      )}
                      {inv.sale_type === SINIFSIZ_KOD && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-700">Sınıflandırma bekliyor</span>}
                      {hesapDisiMi(inv.sale_type) && (
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-600" title="Bu kategori borç hesabına girmez; bilgi olarak listelenir">
                          Hesaba katılmaz
                        </span>
                      )}
                      {inv.raw_changed_after_override && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-700" title="Düzenleme sonrası içe aktarılan veri değişti — kontrol edin">Çakışma</span>
                      )}
                    </td>
                    {staff && (
                      <td className="px-3 py-2 text-right">
                        <InvoiceActions
                          invoice={{
                            id: inv.id,
                            fisNo: inv.fis_no,
                            saleType: inv.sale_type,
                            suggested: inv.suggested_sale_type,
                            amountEurCents: inv.amount_eur_cents,
                            isCancelled: inv.is_cancelled,
                            odemePlaniRaw: inv.odeme_plani_raw,
                            planOverride: inv.plan_override_note,
                            iadeBorcDisi: inv.is_iade && inv.sale_type_override === null,
                            installments: insts.map((t) => ({ dueDate: t.due_date, amountCents: t.amount_eur_cents, source: t.source })),
                          }}
                          kategoriler={kategoriler}
                        />
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Vade takvimi: tahsise giren tüm taksitler aya göre; durum bugüne göre.
          scroll-mt-20: #taksitler bağlantısı bölümü üstteki sabit çubuğun (3,5rem) altında bırakmaz
          (BolumeKaydir ve Yardım bölümleriyle aynı pay). */}
      <section className="mt-8 scroll-mt-20" id="taksitler">
        <BolumeKaydir id="taksitler" />
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold text-slate-900">Vade Takvimi</h2>
          <p className="text-xs text-slate-500">
            Tahsise giren taksitler aya göre · ödenenler soluk · durum bugüne göre
            {katlananSayisi > 0 && (
              <>
                {' · '}
                <Link href={`/firmalar/${id}?tum=1#taksitler`} className="font-medium text-blue-700 hover:underline">
                  ödenmiş {katlananSayisi} ayı da göster
                </Link>
              </>
            )}
            {tumTaksitler && (
              <>
                {' · '}
                <Link href={`/firmalar/${id}#taksitler`} className="font-medium text-blue-700 hover:underline">
                  ödenmiş geçmiş ayları katla
                </Link>
              </>
            )}
          </p>
        </div>
        {vadeGruplari.length === 0 ? (
          <p className="mt-2 rounded-2xl bg-white p-5 text-sm text-slate-500 shadow-sm">Tahsise giren taksit yok.</p>
        ) : (
          <div className="mt-2 overflow-x-auto rounded-2xl bg-white shadow-sm">
            <table className="w-full min-w-max text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">Vade</th>
                  <th className="px-3 py-2">Fiş No</th>
                  <th className="px-3 py-2">Tip</th>
                  <th className="px-3 py-2 text-right">Taksit €</th>
                  <th className="px-3 py-2 text-right">Ödenen €</th>
                  <th className="px-3 py-2 text-right">Kalan €</th>
                  <th className="px-3 py-2">Durum</th>
                </tr>
              </thead>
              <tbody>
                {vadeGruplari.map((g) => (
                  <Fragment key={g.ay}>
                    <tr className="border-b border-slate-100 bg-slate-50/70">
                      <td colSpan={7} className="px-3 py-1.5 text-xs font-semibold text-slate-600">
                        {trMonth(g.ay)}
                        <span className="ml-2 font-normal text-slate-400">
                          {g.kalan > 0 ? <>kalan <span className="tabular-nums">{eur(g.kalan)}</span></> : 'tamamı ödendi'}
                          {katlanan(g) && ` · ${g.taksitler.length} taksit`}
                        </span>
                      </td>
                    </tr>
                    {!katlanan(g) && g.taksitler.map((t) => {
                      const inv = invoiceById.get(t.invoice_id)
                      const kalan = t.remaining_eur_cents ?? 0
                      const odenen = t.amount_eur_cents - kalan
                      const durum = taksitDurumu(t, today)
                      return (
                        <tr key={t.id} className={'border-b border-slate-100 ' + (kalan <= 0 ? 'text-slate-400' : '')}>
                          <td className={'px-3 py-2 whitespace-nowrap ' + (durum.tur === 'gecikti' ? 'font-semibold text-red-600' : '')}>
                            <span className="text-xs text-slate-400">{gunAdi(t.due_date)}</span> {trDate(t.due_date)}
                            {t.no_date_flag && (
                              <span className="ml-1 text-amber-500" title="Vade tarihi girilmedi — irsaliye tarihi kullanıldı">
                                †
                              </span>
                            )}
                            {t.source === 'manual' && (
                              <span className="ml-1 text-xs text-blue-600" title="Elle girilen taksit">
                                ✎
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">{inv?.fis_no}</td>
                          <td className="px-3 py-2">
                            {inv ? <KategoriRozeti kod={inv.sale_type} meta={kategoriler} kisa /> : t.side === 'PESIN' ? 'Peşin' : 'Konsinye'}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{eur(t.amount_eur_cents)}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{odenen > 0 ? eur(odenen) : '–'}</td>
                          <td className="px-3 py-2 text-right tabular-nums font-medium">{kalan > 0 ? eur(kalan) : '–'}</td>
                          <td className="px-3 py-2">
                            <span className={'rounded-md px-1.5 py-0.5 text-xs whitespace-nowrap ' + DURUM_SINIFI[durum.tur]}>{durum.metin}</span>
                          </td>
                        </tr>
                      )
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Ödemeler ve eşleştirmeler */}
      <section className="mt-8">
        <h2 className="font-semibold text-slate-900">Ödemeler ({payments.length})</h2>
        <div className="mt-2 overflow-x-auto rounded-2xl bg-white shadow-sm">
          <table className="w-full min-w-max text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2">İşlem Kodu</th>
                <th className="px-3 py-2">Tarih</th>
                <th className="px-3 py-2">Sayfa</th>
                <th className="px-3 py-2 text-right">EUR</th>
                <th className="px-3 py-2 text-right">TL</th>
                <th className="px-3 py-2">Eşleşen İrsaliyeler</th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => {
                const allocs = allocByPayment.get(p.id) ?? []
                const allocated = allocs.reduce((s, a) => s + a.amount_eur_cents, 0)
                // Hesapta kullanılan tutar: elle girilen EUR, yoksa dosyadaki DÖVİZ EURO
                const etkin = p.doviz_eur_cents_override ?? p.doviz_eur_cents
                const eurYok = p.allocatable && (etkin === null || etkin <= 0)
                const unmatched = p.allocatable && etkin && etkin > 0 ? etkin - allocated : 0
                const kdvEslesti = allocs.length > 0
                return (
                  <tr key={p.id} className={'border-b border-slate-100 ' + (!p.allocatable ? 'opacity-60' : '')}>
                    <td className="px-3 py-2 font-medium">
                      {p.islem_kodu}
                      {p.is_alc && <span className="ml-1 rounded bg-slate-200 px-1 text-xs text-slate-600" title="Eski sistemin alacak kaydı — tahsise girmez">ALC</span>}
                      {eurYok &&
                        (staff ? (
                          <Link
                            href="/inceleme?sekme=odeme"
                            className="ml-1 rounded bg-red-100 px-1 text-xs text-red-700 hover:underline"
                            title="DÖVİZ EURO boş — ödeme hesaba girmedi. İnceleme → Ödeme Tutarı'ndan EUR girin."
                          >
                            EUR yok
                          </Link>
                        ) : (
                          <span className="ml-1 rounded bg-red-100 px-1 text-xs text-red-700" title="DÖVİZ EURO boş — ödeme hesaba girmedi">
                            EUR yok
                          </span>
                        ))}
                      {p.is_kdv && !eurYok && (
                        <span
                          className={'ml-1 rounded px-1 text-xs ' + (kdvEslesti ? 'bg-violet-100 text-violet-700' : 'bg-amber-100 text-amber-700')}
                          title={
                            kdvEslesti
                              ? 'KDV 1/5 ödemesi — referansındaki irsaliyeden düşüldü'
                              : 'KDV 1/5 ödemesi — irsaliye referansı çözülemedi, tahsise girmedi'
                          }
                        >
                          {kdvEslesti ? 'KDV 1/5' : 'KDV — eşleşmedi'}
                        </span>
                      )}
                      {!p.is_alc && !p.is_kdv && !p.allocatable && (
                        <span className="ml-1 rounded bg-amber-100 px-1 text-xs text-amber-700">Tamamlanmamış</span>
                      )}
                    </td>
                    <td className="px-3 py-2">{p.islem_tarihi ? trDate(p.islem_tarihi.slice(0, 10)) : '—'}</td>
                    <td className="px-3 py-2">{p.sheet_side === 'PESIN' ? 'Peşin' : 'Vadeli'}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {eur(etkin)}
                      {p.doviz_eur_cents_override != null && (
                        <span
                          className="ml-1 rounded bg-blue-50 px-1 text-xs text-blue-700"
                          title={'Elle girildi · dosyada: ' + (p.doviz_eur_cents !== null ? eur(p.doviz_eur_cents) : 'boş')}
                        >
                          elle
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-500">
                      {p.gelen_tl !== null ? Number(p.gelen_tl).toLocaleString('tr-TR', { minimumFractionDigits: 2 }) : '—'}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      {allocs.map((a) => {
                        const inv = invoiceById.get(a.invoice_id)
                        return (
                          <span key={a.installment_id} className="mr-2 whitespace-nowrap">
                            {inv?.fis_no}: <span className="tabular-nums">{eur(a.amount_eur_cents)}</span>
                          </span>
                        )
                      })}
                      {unmatched > 0 && (
                        <span className="whitespace-nowrap rounded bg-emerald-50 px-1 text-emerald-700">
                          Alacak: <span className="tabular-nums">{eur(unmatched)}</span>
                        </span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-slate-400">
          Eşleştirme kuralı: KDV 1/5 ödemeleri referansındaki (son 4 hane) irsaliyeden tamamıyla düşülür; diğer tüm
          ödemeler tek havuzda toplanır, önce peşin borçlar (en eski önce), sonra en yakın vadeli konsinye taksitleri
          kapatılır. ALC kayıtları, referansı çözülemeyen KDV ödemeleri ve EUR tutarı olmayan ödemeler tahsise girmez (EUR
          tutarı İnceleme → Ödeme Tutarı’ndan girilebilir). Her düzenlemeden sonra bu firma anında yeniden hesaplanır.
        </p>
      </section>
    </div>
  )
}
