'use client'

import Link from 'next/link'
import { eurTam, sutunHucresi, type Sutun, type SutunHucresi, type TakvimFirmaSatiri } from '@/lib/takvim'
import { DURUM_HUCRE, TIKLANIR_RAKAM } from './durum'
import type { GecikmisTiklamasi } from './TakvimTablosu'

interface Props {
  satirlar: TakvimFirmaSatiri[]
  sutunlar: Sutun[]
  bugun: string
  onHucre: (f: TakvimFirmaSatiri, s: Sutun, h: SutunHucresi) => void
  onGecikmis: (t: GecikmisTiklamasi) => void
}

/** Dar ekran: her firma bir kart; ayın vadeleri renkli çipler. Çip → kalemler, "gecikmiş" → döküm. */
export default function TakvimMobil({ satirlar, sutunlar, bugun, onHucre, onGecikmis }: Props) {
  const toplam = satirlar.reduce((t, f) => ({ kalan: t.kalan + f.toplam_kalan, gecikmis: t.gecikmis + f.gecikmis }), { kalan: 0, gecikmis: 0 })
  return (
    <ul className="space-y-3">
      {satirlar.map((f) => {
        const hucreler = sutunlar.flatMap((s) => {
          const h = sutunHucresi(f.gunler, s, bugun)
          return h ? [{ s, h }] : []
        })
        return (
          <li key={f.firm_id} className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Link href={`/firmalar/${f.firm_id}`} className="font-semibold text-blue-700">
                  {f.kod}
                </Link>
                {f.tarihsiz && <span className="ml-1 text-amber-500">†</span>}
                <p className="truncate text-sm text-slate-600">{f.ad}</p>
                {f.sorumlu && <p className="text-[11px] font-medium text-slate-400">{f.sorumlu}</p>}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-sm font-semibold tabular-nums text-slate-900">{eurTam(f.toplam_kalan)}</p>
                {f.gecikmis > 0 && (
                  <button
                    type="button"
                    onClick={() => onGecikmis({ firma: f, parca: 'tum', tutar: f.gecikmis })}
                    className={'py-0.5 text-xs font-medium tabular-nums text-red-600 ' + TIKLANIR_RAKAM}
                  >
                    {eurTam(f.gecikmis)} gecikmiş
                  </button>
                )}
              </div>
            </div>
            {hucreler.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {hucreler.map(({ s, h }) => (
                  <button
                    key={s.anahtar}
                    type="button"
                    onClick={() => onHucre(f, s, h)}
                    className={'rounded-lg px-2 py-1 text-xs tabular-nums ' + DURUM_HUCRE[h.durum]}
                  >
                    <span className="font-medium">{s.baslik}</span> · {h.durum === 'odendi' ? '✓' : eurTam(h.kalan)}
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-400">Bu ay vade yok</p>
            )}
          </li>
        )
      })}
      <li className="flex items-start justify-between gap-3 rounded-2xl bg-slate-100 p-4 ring-1 ring-slate-200/70">
        <p className="text-sm font-semibold text-slate-900">
          TOPLAM <span className="font-normal text-slate-500">· {satirlar.length} firma</span>
        </p>
        <div className="shrink-0 text-right">
          <p className="text-sm font-semibold tabular-nums text-slate-900">{eurTam(toplam.kalan)}</p>
          {toplam.gecikmis > 0 && (
            <button
              type="button"
              onClick={() => onGecikmis({ firma: null, parca: 'tum', tutar: toplam.gecikmis })}
              className={'py-0.5 text-xs font-medium tabular-nums text-red-600 ' + TIKLANIR_RAKAM}
            >
              {eurTam(toplam.gecikmis)} gecikmiş
            </button>
          )}
        </div>
      </li>
    </ul>
  )
}
