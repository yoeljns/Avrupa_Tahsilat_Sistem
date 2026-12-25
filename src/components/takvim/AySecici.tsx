'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { borclarAdresi, type BorcTarafi } from '@/lib/borclar/adres'
import { addMonths, trMonth } from '@/lib/format'
import { eurKisa } from '@/lib/takvim'

interface Props {
  ay: string
  buAy: string
  aylar: Array<{ ay: string; kalan: number }>
  taraf: BorcTarafi | null
  kategori: string | null
}

/** ←/→, verisi olan aylar listesi (kalanlarıyla) ve "Bu ay". Taraf ve kategori süzgeci korunur. */
export default function AySecici({ ay, buAy, aylar, taraf, kategori }: Props) {
  const router = useRouter()
  const href = (a: string) => borclarAdresi({ ay: a, taraf, kategori })
  const kalanOf = new Map(aylar.map((a) => [a.ay, a.kalan]))
  const secenekler = Array.from(new Set([...aylar.map((a) => a.ay), ay, buAy])).sort()

  return (
    // Dar ekranda yalnız ay listesi daralır (min-w-0); oklar ve "Bu ay" küçülmez.
    <nav className="flex min-w-0 max-w-full items-center gap-1 rounded-lg border border-slate-300 bg-white p-1 text-sm print:hidden" aria-label="Ay seçimi">
      <Link href={href(addMonths(ay, -1))} prefetch className="shrink-0 rounded px-2 py-1 hover:bg-slate-100" aria-label="Önceki ay">
        ←
      </Link>
      <select
        value={ay}
        onChange={(e) => router.push(href(e.target.value))}
        className="min-w-0 max-w-[15rem] cursor-pointer rounded bg-transparent px-1 py-1 font-medium text-slate-900 focus:outline-none"
        aria-label="Ay"
      >
        {secenekler.map((a) => {
          const k = kalanOf.get(a) ?? 0
          return (
            <option key={a} value={a}>
              {trMonth(a)}
              {k > 0 ? ` — ${eurKisa(k)} kalan` : ''}
            </option>
          )
        })}
      </select>
      <Link href={href(addMonths(ay, 1))} prefetch className="shrink-0 rounded px-2 py-1 hover:bg-slate-100" aria-label="Sonraki ay">
        →
      </Link>
      {ay !== buAy && (
        <Link href={href(buAy)} className="ml-1 shrink-0 whitespace-nowrap rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-200">
          Bu ay
        </Link>
      )}
    </nav>
  )
}
