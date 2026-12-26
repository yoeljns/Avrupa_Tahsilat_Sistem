import type { ReactNode } from 'react'
import ParcaliSatir from '@/components/pano/ParcaliSatir'

interface StatCardProps {
  title: string
  /** rakam — düz yazı ya da tıklanabilir bir öğe (Pano'da gecikme dökümünü açan düğme) */
  value: ReactNode
  /**
   * rakamın altındaki satır. " · " ile ayrılmış parçalar ("bugün dahil · Konsinye … · Peşin …")
   * dar kartta bölünmez: satır yalnız parçalar arasında kırılır (ParcaliSatir).
   */
  sub?: string
  tone?: 'default' | 'red' | 'green' | 'amber'
}

const TONES: Record<NonNullable<StatCardProps['tone']>, string> = {
  default: 'text-slate-900',
  red: 'text-red-600',
  green: 'text-emerald-600',
  amber: 'text-amber-600',
}

export default function StatCard({ title, value, sub, tone = 'default' }: StatCardProps) {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{title}</p>
      <p className={`mt-2 text-2xl font-bold tabular-nums ${TONES[tone]}`}>{value}</p>
      {sub && (
        <p className="mt-1 text-xs text-slate-500">
          <ParcaliSatir metin={sub} />
        </p>
      )}
    </div>
  )
}
