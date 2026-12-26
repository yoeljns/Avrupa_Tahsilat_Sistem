import { Archive } from 'lucide-react'
import Badge from '@/components/ui/Badge'
import Card, { CardTitle } from '@/components/ui/Card'
import IndirDugmesi from '@/components/ui/IndirDugmesi'
import { trDate, trDateTime } from '@/lib/format'
import { boyutYazisi, dosyaKisaAdi, yedekRozeti, type YedekKaydi } from '@/lib/yedek/yonetim'

// "Son yedekler": her yedeğin sonucu ve sunucudaki dosyaları (yalnız yönetici; indirme ucu ayrıca denetler).

/** Listenin açık başlayan bölümü; gerisi "Daha eski yedekler"in altındadır */
const ILK = 10

function Satir({ y, simdi, saklamaGun }: { y: YedekKaydi; simdi: number; saklamaGun: number }) {
  const rozet = yedekRozeti(y, simdi)
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
      <div className="w-full min-w-0 sm:w-56">
        <p className="font-medium text-slate-900 tabular-nums">{y.dilim ? `${trDate(y.gun)} ${y.dilim}` : trDateTime(y.basladi)}</p>
        <p className="text-xs break-all text-slate-500">{y.dilim ? 'kendiliğinden' : `elle: ${y.baslatan}`}</p>
      </div>
      <div className="min-w-0 flex-1">
        <Badge tone={rozet.ton}>{rozet.ad}</Badge>
        <span className="ml-2 text-xs text-slate-500">
          {y.alici_sayisi > 0 && `${y.alici_sayisi} alıcı · `}
          {y.bitti && `bitti ${trDateTime(y.bitti).slice(-5)}`}
          {y.deneme > 1 && ` · ${y.deneme}. deneme`}
        </span>
        {y.hata && <p className="mt-1 text-xs break-words text-red-700">{y.hata}</p>}
        {y.uyari && <p className="mt-1 text-xs break-words text-amber-800">{y.uyari}</p>}
        {y.hatirlatma_hatasi && <p className="mt-1 text-xs break-words text-red-700">Hatırlatma e-postası gönderilemedi. {y.hatirlatma_hatasi}</p>}
      </div>
      <div className="flex flex-wrap gap-2">
        {y.silindi ? (
          <span className="text-xs text-slate-400">Dosyalar silindi ({saklamaGun} gün doldu)</span>
        ) : (
          y.dosyalar.map((d) => (
            <IndirDugmesi key={d.ad} url={`/api/admin/yedek/dosya?id=${y.id}&ad=${encodeURIComponent(d.ad)}`} yedekAd={d.ad} title={`${d.ad} (${boyutYazisi(d.boyut)})`}>
              {dosyaKisaAdi(d.ad)}
            </IndirDugmesi>
          ))
        )}
      </div>
    </li>
  )
}

export default function SonYedekler({ yedekler, simdi, saklamaGun }: { yedekler: YedekKaydi[]; simdi: number; saklamaGun: number }) {
  const liste = (dizi: YedekKaydi[]) => (
    <ul className="divide-y divide-slate-100">
      {dizi.map((y) => (
        <Satir key={y.id} y={y} simdi={simdi} saklamaGun={saklamaGun} />
      ))}
    </ul>
  )
  return (
    <Card padded={false}>
      <div className="border-b border-slate-100 px-5 py-4">
        <CardTitle icon={<Archive className="h-4 w-4" />} sub={`Dosyalar sunucuda ${saklamaGun} gün durur; e-posta ulaşmasa da buradan indirilir.`}>
          Son yedekler
        </CardTitle>
      </div>
      {yedekler.length === 0 && <p className="px-5 py-8 text-center text-sm text-slate-500">Henüz yedek alınmadı.</p>}
      {liste(yedekler.slice(0, ILK))}
      {yedekler.length > ILK && (
        <details className="border-t border-slate-100">
          <summary className="cursor-pointer px-5 py-3 text-sm font-medium text-blue-700">Daha eski yedekler ({yedekler.length - ILK})</summary>
          {liste(yedekler.slice(ILK))}
        </details>
      )}
    </Card>
  )
}
