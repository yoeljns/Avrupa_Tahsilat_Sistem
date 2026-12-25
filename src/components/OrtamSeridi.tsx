import { seritMetni } from '@/lib/ortam'
import { ortamDurumu } from '@/lib/ortamDogrula'

const TONLAR = {
  uyari: 'border-amber-300 bg-amber-100 text-amber-950',
  bilgi: 'border-sky-300 bg-sky-100 text-sky-950',
  hata: 'border-red-300 bg-red-100 text-red-950',
} as const

/**
 * Ekranın en üstündeki ortam şeridi (sunucu bileşeni). Üretim yayınında ve sıradan
 * yerel çalışmada hiçbir şey çizmez; önizlemede "canlı veri, yazma kapalı", test
 * veritabanında "TEST VERİSİ" yazar. Yazdırmada görünmez.
 */
export default async function OrtamSeridi() {
  const serit = seritMetni(await ortamDurumu())
  if (!serit) return null
  return (
    <div role="status" className={`border-b px-4 py-1.5 text-center text-sm print:hidden ${TONLAR[serit.ton]}`}>
      <strong className="font-semibold tracking-wide">{serit.baslik}</strong>
      <span className="mx-2" aria-hidden="true">
        ·
      </span>
      <span>{serit.aciklama}</span>
    </div>
  )
}
