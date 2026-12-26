'use client'

import { useMemo, useState } from 'react'
import { Input } from '@/components/ui/Field'
import { firmaAra, type AranabilirFirma } from '@/lib/firmaArama'

const EN_COK_ONERI = 8

/**
 * Listedeki bir ada firma seçtirir: önce adaylar (düğme olarak), arama yazılınca bütün firmalar
 * içinden sonuçlar. Arama kuralı üst çubuktaki firma aramasıyla aynıdır.
 */
export default function FirmaSecici({
  etiket,
  adaylar,
  firmalar,
  onSec,
}: {
  /** ekran okuyucu için: hangi ada firma seçiliyor */
  etiket: string
  /** arama boşken gösterilen firmaların kimlikleri, sıralı */
  adaylar: readonly string[]
  firmalar: readonly AranabilirFirma[]
  onSec: (firmId: string) => void
}) {
  const [ara, setAra] = useState('')
  const kimlikle = useMemo(() => new Map(firmalar.map((f) => [f.id, f])), [firmalar])
  const aranan = ara.trim() !== ''
  const oneriler = aranan
    ? firmaAra(firmalar as AranabilirFirma[], ara, EN_COK_ONERI)
    : adaylar.slice(0, EN_COK_ONERI).flatMap((id) => kimlikle.get(id) ?? [])
  const gizli = aranan ? 0 : adaylar.length - oneriler.length

  return (
    <div>
      <Input
        boyut="xs"
        type="search"
        value={ara}
        onChange={(e) => setAra(e.target.value)}
        placeholder="Firma ara (kod ya da ad)"
        aria-label={`${etiket}: firma ara`}
        className="sm:max-w-xs"
      />
      {oneriler.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {oneriler.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => onSec(f.id)}
                className="flex w-full items-baseline gap-2 rounded-lg px-2 py-1 text-left text-xs ring-1 ring-slate-200 ring-inset hover:bg-blue-50 hover:ring-blue-300 focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                <span className="shrink-0 font-semibold text-blue-700">{f.kod}</span>
                <span className="min-w-0 truncate text-slate-700" title={f.ad}>
                  {f.ad}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {gizli > 0 && <p className="mt-1 text-xs text-slate-500">{gizli} firma daha uyuyor; arayarak daraltın.</p>}
      {aranan && oneriler.length === 0 && <p className="mt-1 text-xs text-slate-500">Aramaya uyan firma yok.</p>}
    </div>
  )
}
