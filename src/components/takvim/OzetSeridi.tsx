import type { ReactNode } from 'react'

export interface OzetOgesi {
  /** kutunun başlığı; şerit içinde eşsizdir */
  baslik: string
  /** rakam — düz yazı ya da tıklanabilir bir düğme (gecikme dökümü) */
  deger: ReactNode
  alt?: ReactNode
  /** ikinci alt satır: Konsinye / Peşin kırılımı */
  kirilim?: ReactNode
  ton?: 'normal' | 'kirmizi' | 'amber' | 'yesil'
}

const TON: Record<NonNullable<OzetOgesi['ton']>, string> = {
  normal: 'text-slate-900',
  kirmizi: 'text-red-600',
  amber: 'text-amber-600',
  yesil: 'text-emerald-600',
}

/**
 * Sayfanın üstündeki kısa özet: kapsamı başlığında yazılı küçük kutular.
 * `sik` verilirse daha küçük yazıyla çizilir (yaşlandırma dilimleri).
 */
export default function OzetSeridi({ ogeler, sik = false, etiket }: { ogeler: OzetOgesi[]; sik?: boolean; etiket?: string }) {
  return (
    <div className={sik ? 'mt-3' : 'mt-4'}>
      {etiket && <p className="mb-1.5 text-xs font-medium text-slate-500">{etiket}</p>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {ogeler.map((o) => (
          <div key={o.baslik} className={'rounded-xl bg-white px-4 shadow-sm ring-1 ring-slate-200/70 ' + (sik ? 'py-2' : 'py-3')}>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{o.baslik}</p>
            <p className={'whitespace-nowrap font-bold tabular-nums ' + (sik ? 'mt-0.5 text-sm sm:text-base ' : 'mt-1 text-base sm:text-lg ') + TON[o.ton ?? 'normal']}>
              {o.deger}
            </p>
            {o.alt && <p className="text-xs text-slate-500">{o.alt}</p>}
            {o.kirilim && <p className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] leading-snug text-slate-500">{o.kirilim}</p>}
          </div>
        ))}
      </div>
    </div>
  )
}
