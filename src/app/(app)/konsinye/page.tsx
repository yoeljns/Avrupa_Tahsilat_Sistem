import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { eskiAdresHedefi, type Arama } from '@/lib/borclar/adres'

export const dynamic = 'force-dynamic'

// ESKİ ADRES: Konsinye sayfası Borçlar'a taşındı. Yer imleri çalışmaya devam eder:
// /konsinye?ay=2026-06 → /borclar?taraf=VADELI&ay=2026-06 (bütün sorgu parametreleri korunur).
export default async function KonsinyePage({ searchParams }: { searchParams: Promise<Arama> }) {
  await requireUser()
  redirect(eskiAdresHedefi('/konsinye', await searchParams))
}
