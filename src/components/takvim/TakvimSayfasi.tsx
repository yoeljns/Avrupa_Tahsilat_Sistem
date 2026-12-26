import type { ReactNode } from 'react'
import Link from 'next/link'
import MigrationNeeded, { gocEksikMi } from '@/components/MigrationNeeded'
import IndirDugmesi from '@/components/ui/IndirDugmesi'
import { isStaffRole, requireUser } from '@/lib/auth'
import { TARAFLAR, TARAF_ADI, borclarAcilisiOku, borclarSuzgeciOku, type Arama, type BorcTarafi } from '@/lib/borclar/adres'
import { ikiTarafVar, kapsamSozu, kutuKirilimi, type KutuKirilimi } from '@/lib/borclar/ekran'
import { yasAraligi, type YasDilimi } from '@/lib/borclar/gecikmeDokumu'
import { eur, monthOf, todayISO, trMonth } from '@/lib/format'
import { kategoriEtiketi } from '@/lib/kategoriMeta'
import { acilAyarOku } from '@/lib/pano/acilTakip'
import { takvim, type TakvimAyTarafOzeti, type TakvimTarafOzeti, type TakvimVerisi } from '@/lib/queries'
import { createServerSupabase } from '@/lib/supabase/server'
import { ayAraligi } from '@/lib/takvim'
import AySecici from './AySecici'
import { BorcAyrintisiSaglayici, GecikmisDugmesi, type AyrintiIstegi } from './BorcAyrintisi'
import KategoriSuzgeci from './KategoriSuzgeci'
import OzetSeridi, { type OzetOgesi } from './OzetSeridi'
import VadeTakvimi from './VadeTakvimi'

// Kutuların alt satırında tıklanan taraf ("Konsinye 1.234,00 €"): ad ile tutar TEK düğmedir.
// Dar ekranda (md altı) ve dokunmatik ekranda düğme en az 24 px yüksekliğindedir, üstünde ve
// altında 3 px boşluk vardır (alt alta iki taraf arasında 6 px): parmak yanlış tarafın dökümünü
// açmasın. Fareyle kullanılan geniş ekranda (A4 yatay yazdırma da böyledir) tek satır yazı
// kadardır; kutular orada uzamaz.
const TARAF_DUGMESI = 'text-left max-md:my-[3px] max-md:min-h-6 pointer-coarse:my-[3px] pointer-coarse:min-h-6'

// BORÇLAR — Konsinye ve Peşin tarafı TEK tabloda. Süzgeç (taraf, kategori, ay) adres
// çubuğundadır. Veri TEK ağ turunda gelir (rpc_takvim; p_side NULL = iki taraf); görünüm,
// sütun, arama ve sıralama tarayıcıda değişir. Kalemler ve gecikme dökümü istek üzerine
// ayrıca istenir (BorcAyrintisi).
export default async function TakvimSayfasi({ arama }: { arama: Arama }) {
  const session = await requireUser()
  const staff = isStaffRole(session.role)
  const supabase = await createServerSupabase()
  const bugun = todayISO()
  const buAy = monthOf(bugun)
  const suzgec = borclarSuzgeciOku(arama)
  const { taraf, kategori } = suzgec
  const ay = suzgec.ay ?? buAy

  let veri: TakvimVerisi
  try {
    veri = await takvim(supabase, taraf, ay, kategori, bugun)
  } catch (e) {
    // Göç eksik: fonksiyon hiç yok (0006) ya da iki tarafı birlikte veremeyen eski sürümü (0012)
    if (gocEksikMi('Borçlar', e)) return <MigrationNeeded />
    throw e
  }
  // 0012 öncesi fonksiyon taraf verilince yanıt verir ama yeni anahtarları taşımaz
  if (veri.kategoriler_tum === undefined) {
    console.error('Borçlar (göç eksik): rpc_takvim yanıtında kategoriler_tum yok (0012 uygulanmamış)')
    return <MigrationNeeded />
  }

  const o = veri.ozet
  const ao = veri.ay_ozet
  const etiket = (kod: string) => kategoriEtiketi(veri.kategori_meta, kod)
  const ayAdi = trMonth(ay)
  const ayinAraligi = ayAraligi(ay)
  const kategoriler = kategori ? [kategori] : null
  /** süzgecin okunur adı; süzgeç yoksa boş */
  const kapsamAdi = [taraf ? `${TARAF_ADI[taraf]} tarafı` : '', kategori ? etiket(kategori) : ''].filter(Boolean).join(' · ')

  const dokum = (
    beklenen: number,
    ek: { aciklama?: string; taraf?: BorcTarafi; vadeBas?: string | null; vadeSon?: string | null } = {},
  ): AyrintiIstegi => ({
    tur: 'gecikme',
    baslik: 'Gecikmiş borç',
    aciklama: [ek.taraf ? `${TARAF_ADI[ek.taraf]} tarafı` : taraf ? `${TARAF_ADI[taraf]} tarafı` : '', kategori ? etiket(kategori) : '', ek.aciklama ?? '']
      .filter(Boolean)
      .join(' · ') || 'Tüm borçlar',
    taraf: ek.taraf ?? taraf,
    kategoriler,
    firma: null,
    vadeBas: ek.vadeBas ?? null,
    vadeSon: ek.vadeSon ?? null,
    beklenen,
  })

  // Kutuların Konsinye / Peşin alt satırı. Ne zaman yazılacağı ve hangi tutarlarla, sayfadaki
  // bütün kutularda tek kuraldır (kutuKirilimi, lib/borclar/ekran.ts): yalnız görünümde iki
  // tarafın da satırı varken ve kutunun rakamı 0 değilken; yazılıyorsa iki taraf da yazılır.
  const taraflar = o?.taraflar
  const ikiTaraf = ikiTarafVar(taraflar)
  // Her taraf ayrı bir öğedir (OzetSeridi bunları sarılabilir bir satıra dizer): dar ekranda
  // "Peşin …" alt satıra iner, tutarın kendisi bölünmez. Tek parça yazılırsa kart taşar.
  // `tiklanir` verilirse 0'dan büyük taraf o tarafın gecikme dökümünü açar (ad + tutar tek düğme).
  const tarafSatiri = (k: KutuKirilimi | null, tiklanir?: { aciklama?: string; vadeBas?: string | null; vadeSon?: string | null }): ReactNode => {
    if (!k) return undefined
    return TARAFLAR.map((t) => {
      const v = k[t]
      const yazi = (
        <>
          {TARAF_ADI[t]}{' '}
          <span className="whitespace-nowrap tabular-nums">{eur(v)}</span>
        </>
      )
      return tiklanir && v > 0 ? (
        <GecikmisDugmesi key={t} istek={dokum(v, { ...tiklanir, taraf: t })} className={TARAF_DUGMESI}>
          {yazi}
        </GecikmisDugmesi>
      ) : (
        <span key={t}>{yazi}</span>
      )
    })
  }
  /** tüm ayların kutuları (özet ve yaşlandırma): `ozet.taraflar` */
  const kirilim = (
    alan: keyof TakvimTarafOzeti,
    toplam: number,
    tiklanir?: { aciklama?: string; vadeBas?: string | null; vadeSon?: string | null },
  ): ReactNode => tarafSatiri(kutuKirilimi(ikiTaraf, toplam, taraflar, alan), tiklanir)
  /**
   * Seçili ayın iki kutusu: `ay_taraflar` (rpc_takvim'in yeni anahtarı). Anahtarı taşımayan
   * veritabanında satır yazılmaz (kutu önceki haliyle görünür). Düz yazıdır: ayın borcu ve kalanı
   * için döküm yoktur; ayın gecikmişini "… vadesi geçti" satırı açar.
   */
  const ayKirilimi = (alan: keyof TakvimAyTarafOzeti, toplam: number): ReactNode => tarafSatiri(kutuKirilimi(ikiTaraf, toplam, veri.ay_taraflar, alan))

  const gecikmis = o?.gecikmis ?? 0
  const ayGecikmis = ao?.gecikmis ?? 0
  const ogeler: OzetOgesi[] = [
    {
      baslik: `${ayAdi} vadesi gelen`,
      deger: eur(ao?.borc ?? 0),
      alt: `${eur(ao?.odeme ?? 0)} ödendi`,
      kirilim: ayKirilimi('borc', ao?.borc ?? 0),
    },
    {
      baslik: `${ayAdi} kalan`,
      deger: eur(ao?.kalan ?? 0),
      ton: ayGecikmis > 0 ? 'kirmizi' : 'normal',
      alt:
        ayGecikmis > 0 ? (
          <GecikmisDugmesi istek={dokum(ayGecikmis, { aciklama: `vadesi ${ayAdi}`, vadeBas: ayinAraligi.bas, vadeSon: ayinAraligi.son })} className="text-left tabular-nums">
            {eur(ayGecikmis)} vadesi geçti
          </GecikmisDugmesi>
        ) : (
          'vadesi geçen yok'
        ),
      kirilim: ayKirilimi('kalan', ao?.kalan ?? 0),
    },
    {
      baslik: 'Gecikmiş (bugün itibarıyla)',
      deger: gecikmis > 0 ? <GecikmisDugmesi istek={dokum(gecikmis)}>{eur(gecikmis)}</GecikmisDugmesi> : eur(0),
      ton: gecikmis > 0 ? 'kirmizi' : 'normal',
      alt: 'tüm aylar',
      kirilim: kirilim('gecikmis', gecikmis, {}),
    },
    {
      baslik: '7 gün içinde vadesi gelen',
      deger: eur(o?.yakin_7 ?? 0),
      ton: (o?.yakin_7 ?? 0) > 0 ? 'amber' : 'normal',
      alt: 'bugün dahil',
      kirilim: kirilim('yakin_7', o?.yakin_7 ?? 0),
    },
    {
      baslik: 'Toplam kalan',
      deger: eur(o?.toplam_kalan ?? 0),
      alt: `${eur(o?.toplam_odenen ?? 0)} ödendi`,
      kirilim: kirilim('kalan', o?.toplam_kalan ?? 0),
    },
  ]

  // Yaşlandırma: beş dilimin toplamı = toplam kalan. Gecikmiş dilimler dökümü açar.
  const dilim = (baslik: string, alan: YasDilimi, ton: 'amber' | 'kirmizi'): OzetOgesi => {
    const v = o?.[alan] ?? 0
    const aralik = yasAraligi(alan, bugun)
    const tiklama = { aciklama: `${baslik.toLocaleLowerCase('tr')} gecikmiş`, vadeBas: aralik.bas, vadeSon: aralik.son }
    return {
      baslik,
      deger: v > 0 ? <GecikmisDugmesi istek={dokum(v, tiklama)}>{eur(v)}</GecikmisDugmesi> : eur(0),
      ton: v > 0 ? ton : 'normal',
      kirilim: kirilim(alan, v, tiklama),
    }
  }
  const yaslandirma: OzetOgesi[] = [
    { baslik: 'Vadesi gelmemiş', deger: eur(o?.yas_gelmemis ?? 0), kirilim: kirilim('yas_gelmemis', o?.yas_gelmemis ?? 0) },
    dilim('1-30 gün', 'yas_1_30', 'amber'),
    dilim('31-60 gün', 'yas_31_60', 'amber'),
    dilim('61-90 gün', 'yas_61_90', 'amber'),
    dilim('90+ gün', 'yas_90p', 'kirmizi'),
  ]

  return (
    <BorcAyrintisiSaglayici bugun={bugun} meta={veri.kategori_meta}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-lg font-bold text-slate-900">
            Borçlar
            {kapsamAdi && <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-700">yalnız {kapsamAdi}</span>}
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            {/* kapsam sözü süzgeci izler: "Konsinye ve Peşin birlikte" / "yalnız Konsinye tarafı" / "yalnız … kategorisi" */}
            Vade takvimi: her firmanın bu aydaki vadeleri, ödenen ve kalan tutarları — {kapsamSozu(taraf, kategori ? etiket(kategori) : null)}. Renkler bugüne
            göredir. Kalemler için bir haftaya, ay ay döküm için altı çizili gecikmiş rakamına tıklayın.
          </p>
        </div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <IndirDugmesi
            url="/api/export/vadeli-bakiyeler"
            yedekAd={`vadeli_bakiyeler_${bugun}.xlsx`}
            title="Vadeli Bakiyeler tablosu — bütün aylar; renkli, formüllü Excel dosyası"
          >
            Vadeli Bakiyeler
          </IndirDugmesi>
          {staff && (
            <IndirDugmesi
              url="/api/export/borclar"
              yedekAd={`borclar_${bugun}.xlsx`}
              title="Konsinye ve Peşin takvimleri, borç listeleri ve bakiyeler — düz Excel listeleri"
            >
              Borç Raporu
            </IndirDugmesi>
          )}
          <AySecici ay={ay} buAy={buAy} aylar={veri.aylar} taraf={taraf} kategori={kategori} />
        </div>
      </div>

      <OzetSeridi ogeler={ogeler} />
      <OzetSeridi ogeler={yaslandirma} sik etiket="Yaşlandırma — kalan borcun bugüne göre gecikme günü" />

      {(o?.tarihsiz_adet ?? 0) > 0 && (
        <p className="mt-3 text-sm text-amber-700">
          <span className="text-amber-500">†</span> {o!.tarihsiz_adet} taksitte vade tarihi girilmedi; irsaliye tarihi kullanıldı.{' '}
          {staff && (
            <Link href="/inceleme?sekme=tarihsiz" className="font-medium underline hover:text-amber-900">
              Tamamla →
            </Link>
          )}
        </p>
      )}

      <KategoriSuzgeci ay={ay} kategoriler={veri.kategoriler_tum} seciliTaraf={taraf} seciliKategori={kategori} etiket={etiket} meta={veri.kategori_meta} />

      <div className="mt-4">
        <VadeTakvimi
          firmalar={veri.firmalar}
          ay={ay}
          bugun={bugun}
          taraf={taraf}
          kategori={kategori}
          kapsamAdi={kapsamAdi}
          sorumluSuzgeci={staff}
          // Anahtarın YOKLUĞU 0013'ün uygulanmadığını gösterir; null değer "kayıt yok, varsayılanlar" demektir
          acilAyar={veri.acil_ayar === undefined ? null : acilAyarOku(veri.acil_ayar)}
          acilis={borclarAcilisiOku(arama)}
        />
      </div>
    </BorcAyrintisiSaglayici>
  )
}
