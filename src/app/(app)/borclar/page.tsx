import BorclarSekmeleri from '@/components/bakiye/BorclarSekmeleri'
import TakvimSayfasi from '@/components/takvim/TakvimSayfasi'
import type { Arama } from '@/lib/borclar/adres'

export const dynamic = 'force-dynamic'

// Borçlar: Konsinye ve Peşin tarafı tek tabloda. Süzgeç adres çubuğundadır:
// /borclar?ay=2026-06&taraf=VADELI&kategori=KONSINYE
export default async function BorclarPage({ searchParams }: { searchParams: Promise<Arama> }) {
  return (
    <>
      <BorclarSekmeleri aktif="takvim" />
      <div className="mt-4">
        <TakvimSayfasi arama={await searchParams} />
      </div>
    </>
  )
}
