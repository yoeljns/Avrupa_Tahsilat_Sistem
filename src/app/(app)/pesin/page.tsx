import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { eskiAdresHedefi, type Arama } from '@/lib/borclar/adres'

export const dynamic = 'force-dynamic'

// ESKİ ADRES: Peşin sayfası Borçlar'a taşındı. Yer imleri çalışmaya devam eder:
// /pesin?ay=2026-06 → /borclar?taraf=PESIN&ay=2026-06 (bütün sorgu parametreleri korunur).
export default async function PesinPage({ searchParams }: { searchParams: Promise<Arama> }) {
  await requireUser()
  redirect(eskiAdresHedefi('/pesin', await searchParams))
}
