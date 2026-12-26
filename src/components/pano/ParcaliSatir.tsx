import { Fragment } from 'react'
import { satirParcalari } from '@/lib/pano/vadeKartlari'

/**
 * " · " ile ayrılmış kısa satır — rakamın altındaki Konsinye / Peşin kırılımı gibi
 * ("bugün dahil · Konsinye 1.234,00 € · Peşin 56,00 €"). Dar kartta satır yalnız parçalar
 * ARASINDA kırılır: ad tutarından, tutar € işaretinden ayrılmaz. Karta sığmayacak kadar uzun
 * bir parça yine kendi içinde sarar (taşmaz). Yazının kendisi değişmez; tek parçalı yazı
 * olduğu gibi çizilir. Pano kartlarında (StatCard) ve firma kartındaki vade şeridinde kullanılır.
 */
export default function ParcaliSatir({ metin }: { metin: string }) {
  const parcalar = satirParcalari(metin)
  if (parcalar.length <= 1) return <>{metin}</>
  return (
    <>
      {parcalar.map((parca, i) => (
        // sıra hiç değişmez (yazının parçaları): sıra numarası anahtar olarak yeterlidir
        <Fragment key={i}>
          {i > 0 && ' '}
          <span className="inline-block">{parca}</span>
        </Fragment>
      ))}
    </>
  )
}
