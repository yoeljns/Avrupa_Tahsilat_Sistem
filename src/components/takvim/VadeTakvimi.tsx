'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ESKI_SUTUN_ANAHTARLARI,
  SUTUN_ANAHTARI,
  acilisGorunumu,
  sutunTercihi,
  type BorcTarafi,
  type BorclarAcilisi,
  type SutunTuru,
} from '@/lib/borclar/adres'
import { trDate, trMonth } from '@/lib/format'
import { acilAciklama, borclarOdemesizKosulu, type AcilAyar } from '@/lib/pano/acilTakip'
import {
  BOS_SUZGEC,
  SIRALAMA_ETIKETLERI,
  ayAraligi,
  firmalariSirala,
  firmalariSuz,
  gunEkle,
  gunSutunlari,
  haftaSutunlari,
  siralamaSecenekleri,
  sorumluListesi,
  type Siralama,
  type Sutun,
  type SutunHucresi,
  type Suzgec,
  type TakvimFirmaSatiri,
} from '@/lib/takvim'
import { useBorcAyrintisi } from './BorcAyrintisi'
import { DURUM_ETIKET, DURUM_NOKTA } from './durum'
import TakvimMobil from './TakvimMobil'
import TakvimTablosu, { type GecikmisTiklamasi, type Gorunum } from './TakvimTablosu'

interface Props {
  firmalar: TakvimFirmaSatiri[]
  /** 'YYYY-MM' */
  ay: string
  /** Türkiye saatine göre bugün (ISO) */
  bugun: string
  /** adres çubuğundaki süzgeç: null = iki taraf / bütün kategoriler */
  taraf: BorcTarafi | null
  kategori: string | null
  /** süzgecin okunur adı ("Konsinye tarafı", "Konsinye Peşin"); süzgeç yoksa boş */
  kapsamAdi: string
  /** Sorumlu süzgeci yalnız tüm firmaları gören rollerde anlamlı */
  sorumluSuzgeci: boolean
  /** "Ödemesiz" kutusunun eşikleri (Pano ile aynı); null = 0013 göçü yok: kutu ve iki yeni sıralama görünmez */
  acilAyar: AcilAyar | null
  /** Pano'dan gelen ilk sıra ve süzgeç; yoksa null */
  acilis: BorclarAcilisi | null
}

const GORUNUMLER: readonly Gorunum[] = ['sade', 'excel']

// Tercihler bu tarayıcıda hatırlanır; depolama kapalıysa (gizli pencere vb.) varsayılan kullanılır.
function ham(anahtar: string): string | null {
  try {
    return window.localStorage.getItem(anahtar)
  } catch {
    return null
  }
}
function yaz(anahtar: string, deger: string) {
  try {
    window.localStorage.setItem(anahtar, deger)
  } catch {
    /* depolama yok — tercih yalnız bu oturumda geçerli */
  }
}
function sil(anahtar: string) {
  try {
    window.localStorage.removeItem(anahtar)
  } catch {
    /* depolama yok */
  }
}

function Secici<T extends string>({
  etiket,
  deger,
  secenekler,
  onSec,
}: {
  etiket: string
  deger: T
  secenekler: ReadonlyArray<readonly [T, string]>
  onSec: (v: T) => void
}) {
  return (
    <div className="inline-flex rounded-lg bg-slate-200/70 p-0.5" role="group" aria-label={etiket}>
      {secenekler.map(([v, l]) => (
        <button
          key={v}
          type="button"
          aria-pressed={deger === v}
          onClick={() => onSec(v)}
          className={
            'rounded-md px-3 py-1 text-xs font-semibold transition-colors ' +
            (deger === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900')
          }
        >
          {l}
        </button>
      ))}
    </div>
  )
}

export default function VadeTakvimi({ firmalar, ay, bugun, taraf, kategori, kapsamAdi, sorumluSuzgeci, acilAyar, acilis }: Props) {
  // Varsayılan: Sade görünüm, haftalık sütunlar
  const [gorunum, setGorunum] = useState<Gorunum>('sade')
  const [sutunTuru, setSutunTuru] = useState<SutunTuru>('hafta')
  // `acilis` yalnız İLK değerdir: sonrası kullanıcının seçimi (ay değişince de korunur). Parametreler
  // adreste DURUR: firmaya girip "Geri" diyen ya da sayfayı yenileyen, listeyi bağlantının açtığı haliyle
  // bulur (elle yapılan seçim saklanmaz; ay ve süzgeç düğmeleri parametreleri adresten düşürür). Adresi
  // buradan temizlemeyin: history.replaceState çatıda bekleyen gezinmeyi atar ve tablo kurulurken
  // tıklanmış bir menü bağlantısı kaybolur (bkz. README, "Acil takip").
  const [suzgec, setSuzgec] = useState<Suzgec>(() => acilisGorunumu(acilis, acilAyar !== null).suzgec)
  const [siralama, setSiralama] = useState<Siralama>(() => acilisGorunumu(acilis, acilAyar !== null).siralama)
  const ayrintiAc = useBorcAyrintisi()

  // Kayıtlı tercihler ilk çizimden SONRA okunur (sunucu çıktısıyla uyumsuzluk olmasın).
  // Eski sürüm sütun tercihini taraf başına saklardı; elle yapılmış seçim tek anahtara taşınır.
  useEffect(() => {
    const g = ham('takvim.gorunum')
    if (g !== null && (GORUNUMLER as readonly string[]).includes(g)) setGorunum(g as Gorunum)
    const [eskiVadeli, eskiPesin] = ESKI_SUTUN_ANAHTARLARI
    const tercih = sutunTercihi({ yeni: ham(SUTUN_ANAHTARI), vadeli: ham(eskiVadeli), pesin: ham(eskiPesin) })
    if (tercih.deger) setSutunTuru(tercih.deger)
    if (tercih.deger && tercih.tasindi) yaz(SUTUN_ANAHTARI, tercih.deger)
    for (const a of ESKI_SUTUN_ANAHTARLARI) sil(a)
  }, [])

  const gorunumSec = (g: Gorunum) => {
    setGorunum(g)
    yaz('takvim.gorunum', g)
  }
  const sutunSec = (s: SutunTuru) => {
    setSutunTuru(s)
    yaz(SUTUN_ANAHTARI, s)
  }

  const { bas, son } = ayAraligi(ay)
  const sutunlar = useMemo(
    () => (sutunTuru === 'hafta' ? haftaSutunlari(bas, son, bugun) : gunSutunlari(firmalar.flatMap((f) => Object.keys(f.gunler)), bugun)),
    [sutunTuru, bas, son, bugun, firmalar],
  )
  const odemesizMi = useMemo(() => (acilAyar ? borclarOdemesizKosulu(bugun, acilAyar) : undefined), [acilAyar, bugun])
  const satirlar = useMemo(() => firmalariSirala(firmalariSuz(firmalar, suzgec, odemesizMi), siralama), [firmalar, suzgec, odemesizMi, siralama])
  const sorumlular = useMemo(() => sorumluListesi(firmalar), [firmalar])
  const suzgecVar = suzgec.arama !== '' || suzgec.sorumlu !== '' || suzgec.yalnizGecikmis || suzgec.bitenleriGizle || suzgec.odemesiz
  const kategoriler = useMemo(() => (kategori ? [kategori] : null), [kategori])

  // Hafta / gün hücresi → o aralığın kalemleri
  const hucreAc = useCallback(
    (f: TakvimFirmaSatiri, s: Sutun, h: SutunHucresi) => {
      const tarih = s.bas === s.son ? trDate(s.bas) : `${s.baslik} ${s.bas.slice(0, 4)}`
      ayrintiAc?.({
        tur: 'hucre',
        baslik: `${f.kod} · ${tarih}`,
        aciklama: [f.ad, kapsamAdi, DURUM_ETIKET[h.durum]].filter(Boolean).join(' · '),
        taraf,
        kategoriler,
        firma: { id: f.firm_id, kod: f.kod, ad: f.ad },
        vadeBas: s.bas,
        vadeSon: s.son,
        beklenen: { borc: h.borc, odeme: h.odeme, kalan: h.kalan },
      })
    },
    [ayrintiAc, kapsamAdi, taraf, kategoriler],
  )

  // "Gecikmiş" rakamı → gecikme dökümü. Alt toplamda tablodaki süzgeç (arama, sorumlu…)
  // dökümde de geçerlidir: döküm yalnız tabloda görünen firmaları sayar.
  const gecikmisAc = useCallback(
    (t: GecikmisTiklamasi) => {
      const aralik =
        t.parca === 'once' ? { bas: null, son: gunEkle(bas, -1) } : t.parca === 'sonra' ? { bas: gunEkle(son, 1), son: null } : { bas: null, son: null }
      const parca = t.parca === 'once' ? `vadesi ${trMonth(ay)} öncesi` : t.parca === 'sonra' ? `vadesi ${trMonth(ay)} sonrası` : ''
      const suzgecli = !t.firma && satirlar.length !== firmalar.length
      ayrintiAc?.({
        tur: 'gecikme',
        baslik: t.firma ? `${t.firma.kod} · gecikmiş borç` : 'Gecikmiş borç',
        aciklama: [t.firma?.ad, kapsamAdi, parca, suzgecli ? `tablodaki ${satirlar.length} firma` : ''].filter(Boolean).join(' · '),
        taraf,
        kategoriler,
        firma: t.firma ? { id: t.firma.firm_id, kod: t.firma.kod, ad: t.firma.ad } : null,
        vadeBas: aralik.bas,
        vadeSon: aralik.son,
        beklenen: t.tutar,
        gorunen: suzgecli ? satirlar.map((f) => f.firm_id) : null,
      })
    },
    [ayrintiAc, ay, bas, son, kapsamAdi, taraf, kategoriler, satirlar, firmalar.length],
  )

  if (firmalar.length === 0) {
    return <p className="rounded-2xl bg-white p-6 text-sm text-slate-500 shadow-sm">Bu görünümde borç hareketi yok.</p>
  }

  return (
    <div>
      {/* Araç çubuğu */}
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <input
          type="search"
          value={suzgec.arama}
          onChange={(e) => setSuzgec({ ...suzgec, arama: e.target.value })}
          placeholder="Firma ara (kod ya da ad)"
          aria-label="Firma ara"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100 focus:outline-none sm:w-60"
        />
        {sorumluSuzgeci && sorumlular.length > 1 && (
          <select
            value={suzgec.sorumlu}
            onChange={(e) => setSuzgec({ ...suzgec, sorumlu: e.target.value })}
            aria-label="Sorumlu"
            className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700"
          >
            <option value="">Tüm sorumlular</option>
            {sorumlular.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-1 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={suzgec.yalnizGecikmis}
            onChange={(e) => setSuzgec({ ...suzgec, yalnizGecikmis: e.target.checked })}
            className="h-4 w-4 accent-red-600"
          />
          Yalnız gecikmiş
        </label>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-1 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={suzgec.bitenleriGizle}
            onChange={(e) => setSuzgec({ ...suzgec, bitenleriGizle: e.target.checked })}
            className="h-4 w-4 accent-blue-600"
          />
          Borcu bitenleri gizle
        </label>
        {acilAyar && (
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-1 text-sm text-slate-700" title={acilAciklama('odemesiz', acilAyar)}>
            <input
              type="checkbox"
              checked={suzgec.odemesiz}
              onChange={(e) => setSuzgec({ ...suzgec, odemesiz: e.target.checked })}
              className="h-4 w-4 accent-red-600"
            />
            Ödemesiz ({acilAyar.odemesizGun} gün)
          </label>
        )}
        <select
          value={siralama}
          onChange={(e) => setSiralama(e.target.value as Siralama)}
          aria-label="Sıralama"
          className="max-w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-700"
        >
          {siralamaSecenekleri(acilAyar !== null).map((k) => (
            <option key={k} value={k}>
              Sırala: {SIRALAMA_ETIKETLERI[k]}
            </option>
          ))}
        </select>
        <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
          <Secici
            etiket="Görünüm"
            deger={gorunum}
            secenekler={[
              ['sade', 'Sade'],
              ['excel', 'Excel düzeni'],
            ]}
            onSec={gorunumSec}
          />
          <Secici
            etiket="Sütunlar"
            deger={sutunTuru}
            secenekler={[
              ['gun', 'Gün'],
              ['hafta', 'Hafta'],
            ]}
            onSec={sutunSec}
          />
          <button
            type="button"
            onClick={() => window.print()}
            className="hidden rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 md:inline-block"
          >
            Yazdır
          </button>
        </div>
      </div>

      {/* Lejant + sayaç */}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 print:hidden">
        {(['gecikti', 'yakin', 'odendi', 'ileri'] as const).map((d) => (
          <span key={d} className="inline-flex items-center gap-1.5">
            <span className={'inline-block h-2.5 w-2.5 rounded-sm ' + DURUM_NOKTA[d]} />
            {DURUM_ETIKET[d]}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-1 w-5 overflow-hidden rounded-full bg-black/10">
            <span className="block h-full w-2/5 bg-emerald-500" />
          </span>
          kısmi ödeme
        </span>
        <span>
          <span className="text-amber-500">†</span> vade tarihi girilmedi
        </span>
        <span className="sm:ml-auto">
          {satirlar.length === firmalar.length ? `${firmalar.length} firma` : `${satirlar.length} / ${firmalar.length} firma`}
          {gorunum === 'sade' && ' · tutarlar tam avro'} · kalemler için hücreye, döküm için gecikmiş rakamına tıklayın
        </span>
      </div>

      {satirlar.length === 0 ? (
        <div className="mt-3 rounded-2xl bg-white p-6 text-sm text-slate-500 shadow-sm">
          Süzgeçlere uyan firma yok.{' '}
          {suzgecVar && (
            <button type="button" onClick={() => setSuzgec(BOS_SUZGEC)} className="font-medium text-blue-700 hover:underline">
              Süzgeçleri temizle
            </button>
          )}
        </div>
      ) : (
        <>
          {sutunTuru === 'gun' && sutunlar.length === 0 && (
            <p className="mt-3 text-sm text-slate-500">Bu ayda vade günü yok — önceki/sonraki aylar ve toplamlar gösteriliyor.</p>
          )}
          <div className="mt-3 hidden md:block print:block">
            <TakvimTablosu satirlar={satirlar} sutunlar={sutunlar} gorunum={gorunum} bugun={bugun} ayBas={bas} onHucre={hucreAc} onGecikmis={gecikmisAc} />
          </div>
          <div className="mt-3 md:hidden print:hidden">
            <TakvimMobil satirlar={satirlar} sutunlar={sutunlar} bugun={bugun} onHucre={hucreAc} onGecikmis={gecikmisAc} />
          </div>
        </>
      )}
    </div>
  )
}
