import Tabs from '@/components/ui/Tabs'

/** Borçlar sayfasının iki görünümü: aylık vade takvimi ve bütün ayların bakiye tablosu. */
export default function BorclarSekmeleri({ aktif }: { aktif: 'takvim' | 'bakiye' }) {
  return (
    <div className="print:hidden">
      <Tabs
        items={[
          { href: '/borclar', label: 'Takvim', aktif: aktif === 'takvim' },
          { href: '/borclar/bakiye', label: 'Bakiye tablosu', aktif: aktif === 'bakiye' },
        ]}
      />
    </div>
  )
}
