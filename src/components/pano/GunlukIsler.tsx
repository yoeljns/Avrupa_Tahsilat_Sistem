import Link from 'next/link'
import { CircleAlert, CircleCheck, CircleDashed, Clock, type LucideIcon } from 'lucide-react'
import { EK_VERI_ALINAMADI } from '@/lib/gocEksik'
import type { GunlukKart } from '@/lib/gunluk/kart'
import { irsaliyeYazisi, sorunYazilari, yanitlayanlarYazisi, yedekYazisi, type Ton, type Yazi } from '@/lib/gunluk/yazilar'

// PANO — "Günlük işler": bugünün dilimlerinde yedek alındı mı, irsaliye dosyası yüklendi mi?
// Yalnız yönetim rolleri görür. Haller src/lib/gunluk/kart.ts, yazılar yazilar.ts içindedir.

const TON: Record<Ton, { ikon: LucideIcon; renk: string; yazi: string }> = {
  iyi: { ikon: CircleCheck, renk: 'text-emerald-600', yazi: 'text-slate-700' },
  bekliyor: { ikon: Clock, renk: 'text-amber-600', yazi: 'font-medium text-amber-900' },
  kotu: { ikon: CircleAlert, renk: 'text-red-600', yazi: 'font-medium text-red-700' },
  notr: { ikon: CircleDashed, renk: 'text-slate-400', yazi: 'text-slate-500' },
}

function Durum({ d }: { d: Yazi }) {
  const t = TON[d.ton]
  return (
    <p className={'flex items-start gap-1.5 ' + t.yazi}>
      <t.ikon className={'mt-0.5 h-4 w-4 shrink-0 ' + t.renk} aria-hidden="true" />
      <span className="min-w-0 break-words">{d.yazi}</span>
    </p>
  )
}

/** Yedek alınamadıysa ya da hatırlatma gönderilemediyse yöneticiye sayfanın başında (sessiz başarısızlık yok) */
export function YedekSorunu({ kart }: { kart: GunlukKart }) {
  const sorunlar = sorunYazilari(kart)
  if (sorunlar.length === 0) return null
  return (
    <div role="alert" className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm break-words text-red-900">
      {sorunlar.map((s) => (
        <p key={s}>{s}</p>
      ))}
      <Link href="/yonetim/yedek" className="font-semibold underline print:hidden">
        Yedek ayarlarına git
      </Link>
    </div>
  )
}

/** `kart` null: veri o an alınamadı (sayfanın gerisi çalışır) */
export default function GunlukIsler({ kart, yonetici }: { kart: GunlukKart | null; yonetici: boolean }) {
  const yanitlar = kart && yanitlayanlarYazisi(kart.yanitlayanlar)
  const bekleyen = kart?.satirlar.some((s) => s.irsaliye.hal === 'bekleniyor')
  return (
    <section aria-labelledby="gunluk-isler" className="mt-4 rounded-2xl bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="gunluk-isler" className="font-semibold text-slate-900">
          Günlük işler
        </h2>
        <p className="flex gap-4 text-sm print:hidden">
          {bekleyen && (
            <Link href="/ice-aktarim" className="font-medium text-blue-700 hover:underline">
              İrsaliye yükle
            </Link>
          )}
          {yonetici && (
            <Link href="/yonetim/yedek" className="font-medium text-blue-700 hover:underline">
              Ayarlar
            </Link>
          )}
        </p>
      </div>
      {!kart ? (
        <p className="mt-2 text-sm text-slate-500">{EK_VERI_ALINAMADI}</p>
      ) : kart.satirlar.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">Bugün için yedek ve irsaliye hatırlatması yok.</p>
      ) : (
        <div className="mt-3 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
          {kart.satirlar.map((s) => (
            <div key={s.ad} className="min-w-0 space-y-1">
              <h3 className="font-medium text-slate-900 first-letter:uppercase">{s.ad}</h3>
              <Durum d={yedekYazisi(s.yedek)} />
              <Durum d={irsaliyeYazisi(s.irsaliye)} />
            </div>
          ))}
        </div>
      )}
      {yanitlar && <p className="mt-3 text-xs break-words text-slate-500">{yanitlar}</p>}
    </section>
  )
}
