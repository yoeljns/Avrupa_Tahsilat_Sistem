'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { ChevronDown, ChevronRight } from 'lucide-react'
import KategoriRozeti from '@/components/KategoriRozeti'
import Modal from '@/components/ui/Modal'
import { tamYol } from '@/lib/adres'
import { TARAF_ADI, type BorcTarafi } from '@/lib/borclar/adres'
import {
  ayinVadeAraligi,
  gecikmeDokumuKur,
  gecikmeGunu,
  gecikmeMetni,
  istekHatasiIletisi,
  kalemDurumu,
  kapsamSorgusu,
  tarafKirilimi,
  yanitOku,
  type DokumAyi,
  type DokumKapsami,
  type GecikmeVerisi,
  type KalemVerisi,
} from '@/lib/borclar/gecikmeDokumu'
import { eur, trDate, trMonth } from '@/lib/format'
import type { KategoriMeta } from '@/lib/kategoriMeta'
import { gunFarki } from '@/lib/takvim'
import { TIKLANIR_RAKAM } from './durum'

// BORÇ AYRINTISI — Borçlar sayfasındaki iki ayrıntının TEK bileşeni:
//   * hücre   : bir firmanın bir haftadaki / gündeki taksit kalemleri
//   * gecikme : gecikmiş borcun vade ayına göre dökümü; ay açılınca (tek firmada)
//               kalemler, (bütün firmalarda) o ayın firmaları ve onların kalemleri
// Veri istek üzerine gelir (/api/borclar/gecikme, /api/borclar/kalemler — yalnız okur,
// RLS altında). Sayfanın "bugün"ü istekle birlikte gider: rakam ile döküm aynı güne bakar.
// Geniş ekranda pencere, dar ekranda ekranı kaplayan alt panel; yazdırmada gizlidir.

export interface AyrintiFirmasi {
  id: string
  kod: string
  ad: string
}

interface Ortak {
  baslik: string
  /** başlığın altındaki kapsam satırı ("Konsinye tarafı · Haziran 2026 öncesi" gibi) */
  aciklama?: string
  /** null = iki taraf */
  taraf: BorcTarafi | null
  /** null = bütün kategoriler */
  kategoriler: string[] | null
}

export type AyrintiIstegi =
  | (Ortak & {
      tur: 'hucre'
      firma: AyrintiFirmasi
      vadeBas: string
      vadeSon: string
      /** tıklanan hücrenin tablodaki toplamları (kuruş) */
      beklenen: { borc: number; odeme: number; kalan: number }
    })
  | (Ortak & {
      tur: 'gecikme'
      /** null = bütün firmalar */
      firma: AyrintiFirmasi | null
      vadeBas: string | null
      vadeSon: string | null
      /** tıklanan gecikmiş rakamı (kuruş) */
      beklenen: number
      /** tabloda görünen firmalar (arama / sorumlu süzgeci); null = hepsi */
      gorunen?: string[] | null
    })

// ---------------------------------------------------------------------------
// Bağlam: sayfadaki her "gecikmiş" rakamı ve her hücre aynı pencereyi açar
// ---------------------------------------------------------------------------
const Baglam = createContext<{ ac: (i: AyrintiIstegi) => void } | null>(null)

export function BorcAyrintisiSaglayici({ bugun, meta, children }: { bugun: string; meta?: readonly KategoriMeta[]; children: ReactNode }) {
  const [istek, setIstek] = useState<AyrintiIstegi | null>(null)
  const ac = useCallback((i: AyrintiIstegi) => setIstek(i), [])
  const kapat = useCallback(() => setIstek(null), [])
  const deger = useMemo(() => ({ ac }), [ac])
  return (
    <Baglam.Provider value={deger}>
      {children}
      {istek && <BorcAyrintisi istek={istek} bugun={bugun} meta={meta} onKapat={kapat} />}
    </Baglam.Provider>
  )
}

/** Ayrıntı penceresini açan işlev; sağlayıcının dışında null. */
export function useBorcAyrintisi(): ((i: AyrintiIstegi) => void) | null {
  return useContext(Baglam)?.ac ?? null
}

/**
 * Tıklanabilir "gecikmiş" rakamı — sunucu bileşenlerinin (özet şeridi, süzgeç düğmeleri)
 * içinde de kullanılır. Sağlayıcı yoksa düz yazı olarak görünür. `ipucu`: fare üstüne gelince
 * çıkan yazının başına eklenir (ör. "tamamı Konsinye").
 */
export function GecikmisDugmesi({ istek, children, className = '', ipucu }: { istek: AyrintiIstegi; children: ReactNode; className?: string; ipucu?: string }) {
  const ac = useBorcAyrintisi()
  if (!ac) return <span className={className}>{children}</span>
  return (
    <button type="button" onClick={() => ac(istek)} title={(ipucu ? `${ipucu} · ` : '') + 'Dökümü aç: ay ay, kalem kalem'} className={TIKLANIR_RAKAM + ' ' + className}>
      {children}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Veri: istek üzerine, iptal edilebilir
// ---------------------------------------------------------------------------
type Durum<T> = { asama: 'yukleniyor' } | { asama: 'hata'; ileti: string } | { asama: 'tamam'; veri: T }

function useVeri<T>(yol: string): [Durum<T>, () => void] {
  const [durum, setDurum] = useState<Durum<T>>({ asama: 'yukleniyor' })
  const [deneme, setDeneme] = useState(0)
  useEffect(() => {
    const iptal = new AbortController()
    setDurum({ asama: 'yukleniyor' })
    // Sunucunun hata iletisi aynen gösterilir; sunucuya ulaşılamadıysa uygulamanın ortak
    // iletisi (tarayıcının kendi İngilizce hata metni değil) — ayrım gecikmeDokumu.ts içinde.
    fetch(tamYol(yol), { signal: iptal.signal, headers: { Accept: 'application/json' } })
      .then((r) => yanitOku<T>(r))
      .then((veri) => setDurum({ asama: 'tamam', veri }))
      .catch((e: unknown) => {
        if (iptal.signal.aborted) return
        setDurum({ asama: 'hata', ileti: istekHatasiIletisi(e) })
      })
    return () => iptal.abort()
  }, [yol, deneme])
  return [durum, () => setDeneme((n) => n + 1)]
}

function Bekleme({ satir = 3 }: { satir?: number }) {
  return (
    <div className="space-y-2 py-1" role="status" aria-label="Yükleniyor">
      {Array.from({ length: satir }, (_, i) => (
        <div key={i} className="h-8 animate-pulse rounded-lg bg-slate-100" />
      ))}
    </div>
  )
}

function Hata({ ileti, onYenile }: { ileti: string; onYenile: () => void }) {
  return (
    <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      {ileti}{' '}
      <button type="button" onClick={onYenile} className="font-semibold underline hover:text-red-950">
        Yeniden dene
      </button>
    </div>
  )
}

/**
 * Tıklanan rakam ile açılan dökümün toplamı tutmuyorsa (veri arada güncellenmiş) uyarı.
 * Rakam bir tablo hücresi, bir özet kutusu ya da Pano'daki "Vadesi Geçmiş" kartı olabilir:
 * ileti hepsi için doğru olsun diye "tabloda" demez.
 */
function Uyusmazlik({ beklenen, gelen }: { beklenen: number; gelen: number }) {
  if (beklenen === gelen) return null
  return (
    <p role="status" className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
      Tıklanan rakam <strong className="tabular-nums">{eur(beklenen)}</strong>, güncel döküm{' '}
      <strong className="tabular-nums">{eur(gelen)}</strong>. Veriler sayfa açıldıktan sonra güncellenmiş; sayfayı yenileyin.
    </p>
  )
}

// ---------------------------------------------------------------------------
// Kalem listesi: geniş ekranda tablo, dar ekranda kartlar
// ---------------------------------------------------------------------------
const TH = 'px-2 py-1.5 text-[11px] font-semibold tracking-wide whitespace-nowrap text-slate-500 uppercase'
const TD = 'px-2 py-1.5 whitespace-nowrap tabular-nums'

function KalemListesi({ veri, bugun, meta }: { veri: KalemVerisi; bugun: string; meta?: readonly KategoriMeta[] }) {
  if (veri.kalemler.length === 0) {
    return <p className="py-2 text-sm text-slate-500">Bu aralıkta kalem yok.</p>
  }
  const t = veri.toplam
  return (
    <div>
      {/* Geniş ekran */}
      <div className="hidden overflow-x-auto sm:block">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left">
              <th className={TH}>Fiş no</th>
              <th className={TH}>İrsaliye</th>
              <th className={TH}>Vade</th>
              <th className={TH}>Kategori</th>
              <th className={TH + ' text-right'}>Borç</th>
              <th className={TH + ' text-right'}>Ödenen</th>
              <th className={TH + ' text-right'}>Kalan</th>
              <th className={TH + ' text-right'}>Gecikme</th>
            </tr>
          </thead>
          <tbody>
            {veri.kalemler.map((k) => {
              const durum = kalemDurumu(k, bugun)
              const gun = gecikmeGunu(k, bugun)
              return (
                <tr key={`${k.invoice_id}:${k.seq}`} className="border-b border-slate-100 last:border-b-0">
                  <td className={TD + ' font-medium text-slate-800'}>{k.fis_no}</td>
                  <td className={TD + ' text-slate-600'}>{trDate(k.irsaliye_tarihi)}</td>
                  <td className={TD + ' text-slate-800'}>
                    {trDate(k.vade)}
                    {k.tarihsiz && (
                      <span className="ml-0.5 text-amber-500" title="Vade tarihi girilmedi (irsaliye tarihi kullanıldı)">
                        †
                      </span>
                    )}
                  </td>
                  <td className={TD}>
                    <KategoriRozeti kod={k.kategori} meta={meta} kisa />
                  </td>
                  <td className={TD + ' text-right text-slate-700'}>{eur(k.borc)}</td>
                  <td className={TD + ' text-right text-emerald-700'}>{k.odeme !== 0 ? eur(k.odeme) : <span className="text-slate-300">–</span>}</td>
                  <td className={TD + ' text-right font-semibold ' + (durum === 'gecikti' ? 'text-red-700' : durum === 'odendi' ? 'text-emerald-700' : 'text-slate-900')}>
                    {durum === 'odendi' ? '✓ ödendi' : eur(k.kalan)}
                  </td>
                  <td className={TD + ' text-right ' + (gun > 0 ? 'font-medium text-red-600' : 'text-slate-300')}>{gecikmeMetni(gun) || '–'}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-slate-200 font-semibold">
              <td className={TD + ' text-slate-700'} colSpan={4}>
                Toplam <span className="font-normal text-slate-500">· {t.adet} kalem</span>
              </td>
              <td className={TD + ' text-right'}>{eur(t.borc)}</td>
              <td className={TD + ' text-right text-emerald-700'}>{eur(t.odeme)}</td>
              <td className={TD + ' text-right'}>{eur(t.kalan)}</td>
              <td className={TD} />
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Dar ekran */}
      <ul className="divide-y divide-slate-100 sm:hidden">
        {veri.kalemler.map((k) => {
          const durum = kalemDurumu(k, bugun)
          const gun = gecikmeGunu(k, bugun)
          return (
            <li key={`${k.invoice_id}:${k.seq}`} className="py-2 text-sm">
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate font-medium text-slate-800">{k.fis_no}</span>
                <span className={'shrink-0 font-semibold tabular-nums ' + (durum === 'gecikti' ? 'text-red-700' : durum === 'odendi' ? 'text-emerald-700' : 'text-slate-900')}>
                  {durum === 'odendi' ? '✓ ödendi' : eur(k.kalan)}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                <span>
                  Vade {trDate(k.vade)}
                  {k.tarihsiz && <span className="text-amber-500"> †</span>}
                </span>
                {gun > 0 && <span className="font-medium text-red-600">{gecikmeMetni(gun, 'uzun')}</span>}
                <KategoriRozeti kod={k.kategori} meta={meta} kisa />
              </div>
              <div className="mt-0.5 text-xs tabular-nums text-slate-500">
                İrsaliye {trDate(k.irsaliye_tarihi)} · Borç {eur(k.borc)}
                {k.odeme !== 0 && <> · Ödenen {eur(k.odeme)}</>}
              </div>
            </li>
          )
        })}
        <li className="flex items-baseline justify-between gap-2 py-2 text-sm font-semibold">
          <span className="text-slate-700">
            Toplam <span className="font-normal text-slate-500">· {t.adet} kalem</span>
          </span>
          <span className="tabular-nums">{eur(t.kalan)}</span>
        </li>
      </ul>

      {veri.kesildi && (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          İlk {veri.sinir} kalem gösteriliyor; toplamlar bütün kalemleri kapsar. Tamamı firma kartındadır.
        </p>
      )}
    </div>
  )
}

function Kalemler({
  kapsam,
  yalnizGecikmis,
  bugun,
  meta,
  beklenenKalan,
}: {
  kapsam: DokumKapsami
  yalnizGecikmis: boolean
  bugun: string
  meta?: readonly KategoriMeta[]
  /** verilirse toplam kalan bununla karşılaştırılır */
  beklenenKalan?: number
}) {
  const [durum, yenile] = useVeri<KalemVerisi>(`/api/borclar/kalemler?${kapsamSorgusu(kapsam, { yalnizGecikmis })}`)
  if (durum.asama === 'yukleniyor') return <Bekleme />
  if (durum.asama === 'hata') return <Hata ileti={durum.ileti} onYenile={yenile} />
  return (
    <>
      {beklenenKalan !== undefined && <Uyusmazlik beklenen={beklenenKalan} gelen={durum.veri.toplam.kalan} />}
      <KalemListesi veri={durum.veri} bugun={bugun} meta={meta} />
    </>
  )
}

// ---------------------------------------------------------------------------
// Hücre: bir firmanın bir vade aralığındaki kalemleri
// ---------------------------------------------------------------------------
function HucreGovdesi({ istek, bugun, meta }: { istek: Extract<AyrintiIstegi, { tur: 'hucre' }>; bugun: string; meta?: readonly KategoriMeta[] }) {
  const kapsam: DokumKapsami = {
    bugun,
    taraf: istek.taraf,
    kategoriler: istek.kategoriler,
    firmId: istek.firma.id,
    vadeBas: istek.vadeBas,
    vadeSon: istek.vadeSon,
  }
  const b = istek.beklenen
  return (
    <div>
      <dl className="mb-4 grid grid-cols-3 gap-2 text-sm">
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          <dt className="text-[11px] font-medium tracking-wide text-slate-500 uppercase">Borç</dt>
          <dd className="font-semibold tabular-nums text-slate-900">{eur(b.borc)}</dd>
        </div>
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          <dt className="text-[11px] font-medium tracking-wide text-slate-500 uppercase">Ödenen</dt>
          <dd className="font-semibold tabular-nums text-emerald-700">{eur(b.odeme)}</dd>
        </div>
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          <dt className="text-[11px] font-medium tracking-wide text-slate-500 uppercase">Kalan</dt>
          <dd className={'font-semibold tabular-nums ' + (b.kalan > 0 ? 'text-slate-900' : 'text-emerald-700')}>{b.kalan > 0 ? eur(b.kalan) : '✓ ödendi'}</dd>
        </div>
      </dl>
      <Kalemler kapsam={kapsam} yalnizGecikmis={false} bugun={bugun} meta={meta} beklenenKalan={b.kalan} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Gecikme dökümü: ay → (firma →) kalem
// ---------------------------------------------------------------------------
/**
 * Ay ve toplam satırındaki Konsinye / Peşin yazısı. Döküm iki tarafa birlikte bakıyorsa her
 * satırda yazar: iki tutar ya da "tamamı Peşin" gibi tek tarafın adı. Döküm zaten tek tarafa
 * bakıyorsa (`taraf` dolu) yazılmaz: taraf pencerenin başlığındadır. Kural: tarafKirilimi().
 */
function TarafKirilimi({ taraf, vadeli, pesin }: { taraf: BorcTarafi | null; vadeli: number; pesin: number }) {
  const kirilim = tarafKirilimi(taraf, { vadeli, pesin })
  if (!kirilim) return null
  return (
    <span className="text-[11px] font-normal text-slate-500">
      {kirilim.tur === 'tek' ? (
        kirilim.metin
      ) : (
        <>
          {TARAF_ADI.VADELI} <span className="tabular-nums">{eur(kirilim.vadeli)}</span> · {TARAF_ADI.PESIN} <span className="tabular-nums">{eur(kirilim.pesin)}</span>
        </>
      )}
    </span>
  )
}

function enEskiMetni(enEski: string, bugun: string): string {
  const gecikme = gecikmeMetni(gunFarki(enEski, bugun))
  return `en eski vade ${trDate(enEski)}` + (gecikme ? ` · ${gecikme}` : '')
}

function AySatiri({
  ay,
  acik,
  onDegistir,
  bugun,
  taraf,
  tekFirma,
  children,
}: {
  ay: DokumAyi
  acik: boolean
  onDegistir: () => void
  bugun: string
  /** dökümün tarafı; null = iki taraf birlikte */
  taraf: BorcTarafi | null
  tekFirma: boolean
  children: ReactNode
}) {
  const Ok = acik ? ChevronDown : ChevronRight
  return (
    <li className="rounded-xl ring-1 ring-slate-200">
      <button
        type="button"
        onClick={onDegistir}
        aria-expanded={acik}
        className={'flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left hover:bg-slate-50 ' + (acik ? 'rounded-t-xl bg-slate-50' : 'rounded-xl')}
      >
        <Ok className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        <span className="min-w-[7.5rem] text-sm font-semibold text-slate-900">{trMonth(ay.ay)}</span>
        <span className="text-sm font-bold tabular-nums text-red-700">{eur(ay.tutar)}</span>
        <span className="text-xs text-slate-500">
          {!tekFirma && <>{ay.firmalar.length} firma · </>}
          {ay.adet} taksit · {enEskiMetni(ay.enEski, bugun)}
        </span>
        <span className="sm:ml-auto">
          <TarafKirilimi taraf={taraf} vadeli={ay.vadeli} pesin={ay.pesin} />
        </span>
      </button>
      {children}
    </li>
  )
}

function GecikmeGovdesi({ istek, bugun, meta }: { istek: Extract<AyrintiIstegi, { tur: 'gecikme' }>; bugun: string; meta?: readonly KategoriMeta[] }) {
  const kapsam: DokumKapsami = useMemo(
    () => ({
      bugun,
      taraf: istek.taraf,
      kategoriler: istek.kategoriler,
      firmId: istek.firma?.id ?? null,
      vadeBas: istek.vadeBas,
      vadeSon: istek.vadeSon,
    }),
    [bugun, istek],
  )
  const [durum, yenile] = useVeri<GecikmeVerisi>(`/api/borclar/gecikme?${kapsamSorgusu(kapsam)}`)
  const dokum = useMemo(
    () => (durum.asama === 'tamam' ? gecikmeDokumuKur(durum.veri, istek.gorunen ? new Set(istek.gorunen) : null) : null),
    [durum, istek.gorunen],
  )
  // Açılan bölümler kapatılınca gizlenir ama bellekte kalır: yeniden açınca veri yeniden istenmez.
  const [acik, setAcik] = useState<ReadonlySet<string>>(new Set())
  const [acilmis, setAcilmis] = useState<ReadonlySet<string>>(new Set())
  const degistir = useCallback((anahtar: string) => {
    setAcik((eski) => {
      const yeni = new Set(eski)
      if (yeni.has(anahtar)) yeni.delete(anahtar)
      else yeni.add(anahtar)
      return yeni
    })
    setAcilmis((eski) => (eski.has(anahtar) ? eski : new Set(eski).add(anahtar)))
  }, [])

  // Tek ay varsa kendiliğinden açılır
  const tekAy = dokum && dokum.aylar.length === 1 ? dokum.aylar[0].ay : null
  useEffect(() => {
    if (!tekAy) return
    setAcik((eski) => (eski.has(tekAy) ? eski : new Set(eski).add(tekAy)))
    setAcilmis((eski) => (eski.has(tekAy) ? eski : new Set(eski).add(tekAy)))
  }, [tekAy])

  if (durum.asama === 'yukleniyor') return <Bekleme satir={4} />
  if (durum.asama === 'hata' || !dokum) return <Hata ileti={durum.asama === 'hata' ? durum.ileti : 'Veri alınamadı.'} onYenile={yenile} />

  const tekFirma = istek.firma !== null
  if (dokum.aylar.length === 0) {
    return (
      <>
        <Uyusmazlik beklenen={istek.beklenen} gelen={0} />
        <p className="text-sm text-slate-500">Bu kapsamda gecikmiş borç yok.</p>
      </>
    )
  }

  return (
    <div>
      <Uyusmazlik beklenen={istek.beklenen} gelen={dokum.tutar} />
      <ul className="space-y-2">
        {dokum.aylar.map((ay) => {
          const ayAcik = acik.has(ay.ay)
          const aralik = ayinVadeAraligi(ay.ay, kapsam)
          return (
            <AySatiri key={ay.ay} ay={ay} acik={ayAcik} onDegistir={() => degistir(ay.ay)} bugun={bugun} taraf={istek.taraf} tekFirma={tekFirma}>
              {acilmis.has(ay.ay) && (
                <div hidden={!ayAcik} className="border-t border-slate-200 px-3 py-2">
                  {tekFirma ? (
                    <Kalemler
                      kapsam={{ ...kapsam, firmId: istek.firma!.id, vadeBas: aralik.bas, vadeSon: aralik.son }}
                      yalnizGecikmis
                      bugun={bugun}
                      meta={meta}
                      beklenenKalan={ay.tutar}
                    />
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {ay.firmalar.map((f) => {
                        const anahtar = `${ay.ay}|${f.firm_id}`
                        const firmaAcik = acik.has(anahtar)
                        const Ok = firmaAcik ? ChevronDown : ChevronRight
                        return (
                          <li key={f.firm_id}>
                            <button
                              type="button"
                              onClick={() => degistir(anahtar)}
                              aria-expanded={firmaAcik}
                              className="flex w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg px-1 py-2 text-left text-sm hover:bg-slate-50"
                            >
                              <Ok className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                              <span className="shrink-0 font-semibold text-blue-700">{f.kod}</span>
                              <span className="min-w-0 flex-1 truncate text-slate-700" title={f.ad}>
                                {f.ad}
                              </span>
                              <span className="shrink-0 font-semibold tabular-nums text-red-700">{eur(f.tutar)}</span>
                              <span className="w-full pl-6 text-xs text-slate-500 sm:w-auto sm:pl-0">
                                {f.adet} taksit · {enEskiMetni(f.enEski, bugun)}
                              </span>
                            </button>
                            {acilmis.has(anahtar) && (
                              <div hidden={!firmaAcik} className="mb-2 ml-2 rounded-lg bg-slate-50/70 px-3 py-2 sm:ml-6">
                                <Kalemler
                                  kapsam={{ ...kapsam, firmId: f.firm_id, vadeBas: aralik.bas, vadeSon: aralik.son }}
                                  yalnizGecikmis
                                  bugun={bugun}
                                  meta={meta}
                                  beklenenKalan={f.tutar}
                                />
                                <Link href={`/firmalar/${f.firm_id}#taksitler`} className="mt-2 inline-block text-xs font-medium text-blue-700 hover:underline">
                                  Firma kartında gör →
                                </Link>
                              </div>
                            )}
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              )}
            </AySatiri>
          )
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-xl bg-red-50 px-3 py-2.5 text-sm">
        <span className="font-semibold text-red-900">
          Toplam gecikmiş{' '}
          <span className="font-normal text-red-800/80">
            · {!tekFirma && <>{dokum.firmaSayisi} firma · </>}
            {dokum.adet} taksit
            {dokum.enEski && <> · {enEskiMetni(dokum.enEski, bugun)}</>}
          </span>
        </span>
        <span className="flex flex-wrap items-baseline gap-x-3 sm:ml-auto">
          <TarafKirilimi taraf={istek.taraf} vadeli={dokum.vadeli} pesin={dokum.pesin} />
          <strong className="text-base font-bold tabular-nums text-red-700">{eur(dokum.tutar)}</strong>
        </span>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Pencere
// ---------------------------------------------------------------------------
function BorcAyrintisi({ istek, bugun, meta, onKapat }: { istek: AyrintiIstegi; bugun: string; meta?: readonly KategoriMeta[]; onKapat: () => void }) {
  // Her istek temiz bir gövdeyle başlar: pencere açıkken başka bir rakamın dökümü istenirse
  // gövde yeniden kurulur (açık bölümler, yüklenmiş listeler ve hata iletisi öncekinden kalmaz).
  const anahtar = useMemo(() => JSON.stringify(istek), [istek])
  return (
    <Modal
      acik
      onKapat={onKapat}
      genislik="xl"
      darEkrandaTam
      baslik={istek.baslik}
      aciklama={
        <>
          {istek.aciklama && <>{istek.aciklama} · </>}
          {trDate(bugun)} itibarıyla
        </>
      }
      altBilgi={
        <>
          {istek.firma && (
            <Link
              href={`/firmalar/${istek.firma.id}#taksitler`}
              className="mr-auto rounded-lg px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50 hover:underline"
            >
              Firma kartında gör →
            </Link>
          )}
          <button
            type="button"
            onClick={onKapat}
            data-autofocus
            className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Kapat
          </button>
        </>
      }
    >
      {istek.tur === 'hucre' ? (
        <HucreGovdesi key={anahtar} istek={istek} bugun={bugun} meta={meta} />
      ) : (
        <GecikmeGovdesi key={anahtar} istek={istek} bugun={bugun} meta={meta} />
      )}
    </Modal>
  )
}
