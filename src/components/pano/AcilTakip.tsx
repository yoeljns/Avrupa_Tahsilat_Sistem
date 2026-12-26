'use client'

import Link from 'next/link'
import { useState } from 'react'
import { GecikmisDugmesi, type AyrintiIstegi } from '@/components/takvim/BorcAyrintisi'
import { kirilimSatirlari } from '@/lib/borclar/gecikmeDokumu'
import { firmaGecikmeHucresi } from '@/lib/firmaListe'
import { eur, trDate } from '@/lib/format'
import {
  ACIL_BOS_YAZISI,
  ACIL_ETIKET,
  ACIL_GORUNUMLER,
  ACIL_ROZET,
  acilAciklama,
  acilBorclarBaglantisi,
  acilVeriUyarisi,
  enEskiVadeYazisi,
  ortalamaGun,
  satirSayisiYazisi,
  sonOdemeYasi,
  type AcilAyar,
  type AcilDurumu,
  type AcilGorunum,
  type AcilModeli,
  type AcilOlcut,
} from '@/lib/pano/acilTakip'
import type { PanoAcilSatiri } from '@/lib/queries'

// PANO — "Acil takip": hemen ilgilenilmesi gereken firmalar, nedenleriyle (rozet).
// Hangi firma, hangi sırayla, hangi rozetle: hepsi src/lib/pano/acilTakip.ts içinde hesaplanır
// (sunucuda, sayfa çizilirken); burada yalnız çizim ve ölçüt seçimi vardır. Beş görünüm tek
// seferde gelir: düğmeler arası geçiş sunucuya gitmez. Seçim hatırlanmaz (açılışta "Tümü").
//
// Gecikmiş rakamı Borçlar'daki dökümü o firma için açar: iki taraf birlikte, süzgeçsiz; dökümün
// toplamı rakama kuruşu kuruşuna eşittir. Bölüm bu yüzden BorcAyrintisiSaglayici'nın İÇİNDE çizilir.

interface Props {
  /** 'goc' (0013 göçü yok) sayfada çizilir; buraya gelmez */
  durum: Exclude<AcilDurumu, 'goc'>
  model: AcilModeli<PanoAcilSatiri>
  ayar: AcilAyar
  bugun: string
  /** Pano'daki "Veriler güncel olmayabilir" uyarısı çıkıyorsa; `gun` = son ödeme kaydının yaşı */
  veriEski: { gun: number | null } | null
}

const ROZET_RENGI: Record<AcilOlcut, string> = {
  yuksek: 'bg-red-50 text-red-700 ring-red-200',
  yuk: 'bg-amber-50 text-amber-800 ring-amber-200',
  odemesiz: 'bg-slate-100 text-slate-700 ring-slate-300',
  hafta: 'bg-blue-50 text-blue-700 ring-blue-200',
}

const TH = 'border-b border-slate-200 bg-slate-50 px-3 py-2 print:px-2 text-xs font-semibold whitespace-nowrap text-slate-600'
const TD = 'border-b border-slate-100 px-3 py-2 align-top whitespace-nowrap print:px-2'
const ALT_SATIR = 'block text-[11px] leading-4 font-normal text-slate-500'
const YOK = <span className="text-slate-300">–</span>

function Rozetler({ olcutler }: { olcutler: readonly AcilOlcut[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {olcutler.map((o) => (
        <span key={o} className={'rounded-md px-1.5 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset ' + ROZET_RENGI[o]}>
          {ACIL_ROZET[o]}
        </span>
      ))}
    </span>
  )
}

/** Gecikmiş tutar (dökümü açar) + Peşin payı varsa taraf kırılımı; Firmalar tablosundaki kuralın aynısı */
function Gecikmis({ s }: { s: PanoAcilSatiri }) {
  if (s.gecikmis <= 0) return YOK
  const kirilim = firmaGecikmeHucresi({ gecikmis: s.gecikmis_vadeli, gecikmis_tum: s.gecikmis, gecikmis_pesin: s.gecikmis_pesin }, eur)
  const istek: AyrintiIstegi = {
    tur: 'gecikme',
    baslik: `${s.kod} · gecikmiş borç`,
    aciklama: s.ad,
    taraf: null,
    kategoriler: null,
    firma: { id: s.firm_id, kod: s.kod, ad: s.ad },
    vadeBas: null,
    vadeSon: null,
    beklenen: s.gecikmis,
  }
  return (
    <>
      <GecikmisDugmesi istek={istek} ipucu={kirilim.ipucu} className="min-h-6 font-semibold tabular-nums text-red-600">
        {eur(s.gecikmis)}
      </GecikmisDugmesi>
      {kirilimSatirlari(kirilim.alt ?? '').map((satir) => (
        <span key={satir} className={ALT_SATIR + ' tabular-nums'}>
          {satir}
        </span>
      ))}
    </>
  )
}

export default function AcilTakip({ durum, model, ayar, bugun, veriEski }: Props) {
  const [gorunum, setGorunum] = useState<AcilGorunum>('tumu')
  const secili = model.gorunumler[gorunum]
  const satirlar = secili.kimlikler.map((k) => model.satirlar[k])
  const uyari = acilVeriUyarisi(veriEski)
  const sayi = satirSayisiYazisi(secili)

  return (
    <section aria-labelledby="acil-takip" className="mt-4 rounded-2xl bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="acil-takip" className="font-semibold text-slate-900">
          Acil takip
        </h2>
        {uyari && <p className="text-xs font-medium text-amber-700">{uyari}</p>}
      </div>

      {durum !== 'liste' ? (
        <p className="mt-2 text-sm text-slate-500">{ACIL_BOS_YAZISI[durum]}</p>
      ) : (
        <>
          <div role="group" aria-label="Acil takip ölçütü" className="mt-3 flex flex-wrap gap-2 print:hidden">
            {ACIL_GORUNUMLER.map((g) => {
              const aktif = g === gorunum
              return (
                <button
                  key={g}
                  type="button"
                  aria-pressed={aktif}
                  onClick={() => setGorunum(g)}
                  className={
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium transition-colors ' +
                    (aktif ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50')
                  }
                >
                  {ACIL_ETIKET[g]}
                  <span className={'text-xs tabular-nums ' + (aktif ? 'text-blue-100' : 'text-slate-500')}>{model.gorunumler[g].toplam}</span>
                </button>
              )
            })}
          </div>
          {/* Yazdırmada düğmeler görünmez: hangi ölçütün basıldığını bu satır söyler */}
          <p aria-live="polite" className="mt-2 text-xs text-slate-500">
            <span className="hidden font-semibold print:inline">{ACIL_ETIKET[gorunum]}: </span>
            {acilAciklama(gorunum, ayar)}
          </p>

          {satirlar.length === 0 ? (
            <p className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-500">Bu ölçüte giren firma yok.</p>
          ) : (
            <>
              {/* Geniş ekran ve yazdırma: tablo (dar pencerede kendi içinde yana kayar) */}
              <div className="mt-3 hidden overflow-x-auto sm:block print:block print:overflow-visible">
                <table className="w-full border-separate border-spacing-0 text-sm print:text-xs">
                  <thead>
                    <tr>
                      <th scope="col" className={TH + ' text-left'}>
                        Firma
                      </th>
                      <th scope="col" className={TH + ' text-left'}>
                        Sorumlu
                      </th>
                      <th scope="col" className={TH + ' text-right'}>
                        Gecikmiş
                      </th>
                      <th scope="col" className={TH + ' text-right'}>
                        Ortalama gecikme
                      </th>
                      <th scope="col" className={TH + ' text-right'}>
                        Son ödeme
                      </th>
                      <th scope="col" className={TH + ' text-right'}>
                        7 günde vadesi gelen
                      </th>
                      <th scope="col" className={TH + ' text-right'}>
                        Toplam kalan
                      </th>
                      <th scope="col" className={TH + ' text-left'}>
                        Rozetler
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {satirlar.map((s) => {
                      const ortalama = ortalamaGun(s)
                      return (
                        <tr key={s.firm_id} className="break-inside-avoid hover:bg-blue-50/40">
                          {/* Esnek sütun: kalan yerin hepsi; uzun ad "…" ile kısalır, tamamı ipucunda */}
                          <td className={TD + ' w-full max-w-0 min-w-[12rem] print:min-w-[9rem]'} title={s.ad}>
                            <Link href={`/firmalar/${s.firm_id}`} className="group flex items-baseline gap-2">
                              <span className="shrink-0 font-semibold text-blue-700 group-hover:underline">{s.kod}</span>
                              <span className="min-w-0 truncate text-slate-800 group-hover:underline">{s.ad}</span>
                            </Link>
                          </td>
                          <td className={TD + ' text-xs leading-5 font-semibold tracking-wide text-slate-600'}>{s.sorumlu ?? <span className="font-normal text-slate-300">—</span>}</td>
                          <td className={TD + ' text-right'}>
                            <Gecikmis s={s} />
                          </td>
                          <td className={TD + ' text-right tabular-nums text-slate-800'} title={enEskiVadeYazisi(s.en_eski, bugun) || undefined}>
                            {ortalama === null ? YOK : `${ortalama} gün`}
                          </td>
                          <td className={TD + ' text-right tabular-nums text-slate-800'}>
                            {s.son_odeme === null ? (
                              <span className="text-slate-500">ödeme yok</span>
                            ) : (
                              <>
                                {trDate(s.son_odeme)}
                                <span className={ALT_SATIR}>{sonOdemeYasi(s.son_odeme, bugun)}</span>
                              </>
                            )}
                          </td>
                          <td className={TD + ' text-right tabular-nums text-slate-800'}>{s.gun7 > 0 ? eur(s.gun7) : YOK}</td>
                          <td className={TD + ' text-right font-semibold tabular-nums text-slate-900'}>{eur(s.toplam_kalan)}</td>
                          <td className={TD + ' min-w-[13.5rem] xl:min-w-[16rem] print:min-w-[7.5rem]'}>
                            <Rozetler olcutler={model.rozetler[s.firm_id] ?? []} />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Telefon: her firma bir kart, aynı alanlar */}
              <ul className="mt-2 divide-y divide-slate-100 sm:hidden print:hidden">
                {satirlar.map((s) => {
                  const ortalama = ortalamaGun(s)
                  const yas = sonOdemeYasi(s.son_odeme, bugun)
                  return (
                    <li key={s.firm_id} className="py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <Link href={`/firmalar/${s.firm_id}`} className="block min-h-6 font-semibold text-blue-700">
                            {s.kod}
                          </Link>
                          <p className="truncate text-sm text-slate-600">{s.ad}</p>
                          {s.sorumlu && <p className="text-[11px] font-medium text-slate-500">{s.sorumlu}</p>}
                        </div>
                        <div className="shrink-0 text-right text-sm">
                          <Gecikmis s={s} />
                          {s.gecikmis > 0 && <span className={ALT_SATIR}>gecikmiş</span>}
                        </div>
                      </div>
                      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
                        <dt className="text-slate-500">Ortalama gecikme</dt>
                        <dd className="text-right tabular-nums text-slate-800">{ortalama === null ? YOK : `${ortalama} gün`}</dd>
                        <dt className="text-slate-500">Son ödeme</dt>
                        <dd className="text-right tabular-nums text-slate-800">
                          {s.son_odeme === null ? 'ödeme yok' : trDate(s.son_odeme) + (yas ? ` · ${yas}` : '')}
                        </dd>
                        <dt className="text-slate-500">7 günde vadesi gelen</dt>
                        <dd className="text-right tabular-nums text-slate-800">{s.gun7 > 0 ? eur(s.gun7) : YOK}</dd>
                        <dt className="text-slate-500">Toplam kalan</dt>
                        <dd className="text-right font-semibold tabular-nums text-slate-900">{eur(s.toplam_kalan)}</dd>
                      </dl>
                      <div className="mt-2">
                        <Rozetler olcutler={model.rozetler[s.firm_id] ?? []} />
                      </div>
                    </li>
                  )
                })}
              </ul>
            </>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
            <span className="text-xs text-slate-500">{sayi}</span>
            <Link
              href={acilBorclarBaglantisi(gorunum)}
              prefetch={false}
              className="inline-block py-1 font-medium text-blue-700 hover:underline print:hidden"
            >
              Tümünü Borçlar&apos;da gör →
            </Link>
          </div>
        </>
      )}
    </section>
  )
}
