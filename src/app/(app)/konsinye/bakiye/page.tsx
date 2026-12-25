import { redirect } from 'next/navigation'
import { requireUser } from '@/lib/auth'
import { eskiAdresHedefi, type Arama } from '@/lib/borclar/adres'

export const dynamic = 'force-dynamic'

// ESKİ ADRES: Bakiye tablosu Borçlar'ın sekmesi oldu (/borclar/bakiye).
export default async function KonsinyeBakiyePage({ searchParams }: { searchParams: Promise<Arama> }) {
  await requireUser()
  redirect(eskiAdresHedefi('/konsinye/bakiye', await searchParams))
}
