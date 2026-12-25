import Link from 'next/link'
import { TARAFLAR, TARAF_ADI, borclarAdresi, type BorcTarafi } from '@/lib/borclar/adres'
import { kategoriBul, tarafAdlari, type KategoriMeta } from '@/lib/kategoriMeta'
import { renkOf } from '@/lib/renkler'
import { eurKisa } from '@/lib/takvim'
import { GecikmisDugmesi } from './BorcAyrintisi'

interface Props {
  ay: string
  /** taraftan ve süzgeçten bağımsız kategori × taraf toplamları (rpc_takvim → kategoriler_tum) */
  kategoriler: Array<{ kod: string; taraf: BorcTarafi; kalan: number; gecikmis: number }>
  seciliTaraf: BorcTarafi | null
  seciliKategori: string | null
  etiket: (kod: string) => string
  /** Yönetim panelindeki kategori ayarları (renk, sıra, "sayfada süzgeç") */
  meta?: readonly KategoriMeta[]
}

interface Cip {
  anahtar: string
  ad: string
  ipucu?: string
  href: string
  aktif: boolean
  kalan: number
  gecikmis: number
  /** gecikme dökümünün kapsamı */
  taraf: BorcTarafi | null
  kategori: string | null
  nokta?: string
}

/**
 * Borçlar sayfasının süzgeç düğmeleri: Tümü · Konsinye tarafı · Peşin tarafı · tek tek
 * kategoriler. Seçim adres çubuğunda durur (taraf / kategori). Her düğmedeki "gecikmiş"
 * rakamı ayrıca tıklanır: o kapsamın gecikme dökümünü açar. Kategorilerden yalnız panelde
 * "süzgeç düğmesi" açık olanlar gösterilir.
 */
export default function KategoriSuzgeci({ ay, kategoriler, seciliTaraf, seciliKategori, etiket, meta }: Props) {
  const topla = (liste: typeof kategoriler) => liste.reduce((t, k) => ({ kalan: t.kalan + k.kalan, gecikmis: t.gecikmis + k.gecikmis }), { kalan: 0, gecikmis: 0 })

  // Kategori başına (iki tarafta da satırı olabilir) tek düğme
  const kodlar = Array.from(new Set(kategoriler.map((k) => k.kod)))
    .filter((kod) => kod === seciliKategori || (kategoriBul(meta, kod)?.sayfada_suzgec ?? true))
    .sort((a, b) => (kategoriBul(meta, a)?.sira ?? 999) - (kategoriBul(meta, b)?.sira ?? 999) || a.localeCompare(b))
  const taraflar = TARAFLAR.filter((t) => t === seciliTaraf || kategoriler.some((k) => k.taraf === t))
  // Tek taraf ve tek kategori varsa süzecek bir şey yok
  if (taraflar.length < 2 && kodlar.length < 2 && !seciliTaraf && !seciliKategori) return null

  const tumu: Cip = {
    anahtar: 'tumu',
    ad: 'Tümü',
    href: borclarAdresi({ ay }),
    aktif: !seciliTaraf && !seciliKategori,
    ...topla(kategoriler),
    taraf: null,
    kategori: null,
  }
  const tarafCipleri: Cip[] =
    taraflar.length < 2 && !seciliTaraf
      ? []
      : taraflar.map((t) => ({
          anahtar: `taraf:${t}`,
          ad: `${TARAF_ADI[t]} tarafı`,
          ipucu: tarafAdlari(meta, t) || undefined,
          href: borclarAdresi({ ay, taraf: t }),
          // Eski yer imlerinde taraf ile kategori birlikte gelebilir: o zaman kategori düğmesi seçili görünür
          aktif: seciliTaraf === t && !seciliKategori,
          ...topla(kategoriler.filter((k) => k.taraf === t)),
          taraf: t,
          kategori: null,
        }))
  const kategoriCipleri: Cip[] = kodlar.map((kod) => ({
    anahtar: `kategori:${kod}`,
    ad: etiket(kod),
    href: borclarAdresi({ ay, kategori: kod }),
    aktif: seciliKategori === kod,
    ...topla(kategoriler.filter((k) => k.kod === kod)),
    taraf: null,
    kategori: kod,
    nokta: renkOf(kategoriBul(meta, kod)?.renk).nokta,
  }))

  const ciz = (c: Cip) => (
    <span
      key={c.anahtar}
      className={
        'inline-flex items-center rounded-full border text-sm font-medium transition-colors ' +
        (c.aktif ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400')
      }
    >
      <Link
        href={c.href}
        title={c.ipucu}
        aria-current={c.aktif ? 'true' : undefined}
        className={'inline-flex items-center gap-1.5 rounded-full py-1 pl-3 ' + (c.gecikmis > 0 ? 'pr-1.5' : 'pr-3') + (c.aktif ? '' : ' hover:bg-slate-50')}
      >
        {c.nokta && <span className={'h-2 w-2 rounded-full ' + (c.aktif ? 'bg-white' : c.nokta)} aria-hidden="true" />}
        {c.ad}
        <span className={'text-xs tabular-nums ' + (c.aktif ? 'text-blue-100' : 'text-slate-400')}>{eurKisa(c.kalan)}</span>
      </Link>
      {c.gecikmis > 0 && (
        <GecikmisDugmesi
          istek={{
            tur: 'gecikme',
            baslik: 'Gecikmiş borç',
            aciklama: c.ad === 'Tümü' ? 'Tüm borçlar' : c.ad,
            taraf: c.taraf,
            kategoriler: c.kategori ? [c.kategori] : null,
            firma: null,
            vadeBas: null,
            vadeSon: null,
            beklenen: c.gecikmis,
          }}
          className={'rounded-full py-1 pr-3 pl-1 text-xs tabular-nums ' + (c.aktif ? 'text-red-100 hover:text-white' : 'text-red-600 hover:text-red-800')}
        >
          {eurKisa(c.gecikmis)} gecikmiş
        </GecikmisDugmesi>
      )}
    </span>
  )

  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 print:hidden" aria-label="Borç süzgeci: taraf ve satış kategorisi">
      {ciz(tumu)}
      {tarafCipleri.map(ciz)}
      {kategoriCipleri.length > 0 && tarafCipleri.length > 0 && <span className="mx-0.5 h-5 w-px bg-slate-300" aria-hidden="true" />}
      {kategoriCipleri.map(ciz)}
    </div>
  )
}
