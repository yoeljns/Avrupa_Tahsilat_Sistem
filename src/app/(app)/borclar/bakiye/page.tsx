import BakiyeSayfasi from '@/components/bakiye/BakiyeSayfasi'
import BorclarSekmeleri from '@/components/bakiye/BorclarSekmeleri'

export const dynamic = 'force-dynamic'

export default function BorclarBakiyePage() {
  return (
    <>
      <BorclarSekmeleri aktif="bakiye" />
      <div className="mt-4">
        <BakiyeSayfasi />
      </div>
    </>
  )
}
