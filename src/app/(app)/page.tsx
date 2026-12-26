import Link from 'next/link'
import { UserX } from 'lucide-react'
import MigrationNeeded, { gocEksikMi } from '@/components/MigrationNeeded'
import AcilTakip from '@/components/pano/AcilTakip'
import GunlukIsler, { YedekSorunu } from '@/components/pano/GunlukIsler'
import RecomputeButton from '@/components/RecomputeButton'
import StatCard from '@/components/StatCard'
import { BorcAyrintisiSaglayici, GecikmisDugmesi, type AyrintiIstegi } from '@/components/takvim/BorcAyrintisi'
import { isAdminRole, isStaffRole, requireUser } from '@/lib/auth'
import { borclarAdresi } from '@/lib/borclar/adres'
import { eur, todayISO, trDate, trDateTime } from '@/lib/format'
import { ekVeri, type EkVeri } from '@/lib/gocEksik'
import { gunlukKart, type GunlukIsler as GunlukVeri } from '@/lib/gunluk/kart'
import { tetikAdi } from '@/lib/kosuEtiketleri'
import { acilAyarOku, acilDurumu, acilModeli } from '@/lib/pano/acilTakip'
import { panoKategoriMeta, panoVadeKartlari } from '@/lib/pano/vadeKartlari'
import { gunlukIsler, panoOzeti, veriTazeligi, type PanoOzeti, type VeriTazeligi } from '@/lib/queries'
import { renkOf } from '@/lib/renkler'
import { sorumlusuzUyarisi } from '@/lib/sorumlu/yazilar'
import { createServerSupabase } from '@/lib/supabase/server'
import { tazelikDurumu } from '@/lib/tazelik'

export const dynamic = 'force-dynamic'

export default async function DashboardPage() {
  const session = await requireUser()
  const staff = isStaffRole(session.role)
  const supabase = await createServerSupabase()
  // "Bugün" (Türkiye günü) sayfada BİR KEZ hesaplanır; özet, tazelik uyarısı ve gecikme dökümü
  // aynı güne bakar. Ayrı ayrı hesaplansaydı gece yarısı çevresinde tıklanan rakam ile dökümü
  // farklı günlere düşerdi.
  const bugun = todayISO()

  // TEK ağ turu: bakiyeler, vade pencereleri (bugüne göre canlı) ve inceleme sayısı.
  // Veri tazeliği aynı anda (paralel) sorulur; alınamazsa yalnız uyarı gösterilmez.
  let ozet: PanoOzeti
  let tazelik: VeriTazeligi | null
  let gunluk: EkVeri<GunlukVeri | null> | null
  try {
    ;[ozet, tazelik, gunluk] = await Promise.all([
      panoOzeti(supabase, bugun),
      veriTazeligi(supabase).catch(() => null),
      staff ? ekVeri('Pano: günlük işler', gunlukIsler(supabase, bugun)) : null,
    ])
  } catch (e) {
    if (gocEksikMi('Pano', e)) return <MigrationNeeded />
    throw e
  }

  if (!ozet.run_id) {
    return (
      <div>
        <h1 className="text-lg font-bold text-slate-900">Pano</h1>
        <div className="mt-6 rounded-2xl bg-white p-8 text-center shadow-sm">
          <p className="text-slate-600">Henüz mutabakat hesaplanmadı.</p>
          {staff ? (
            <>
              <p className="mt-2 text-sm text-slate-500">
                Başlamak için{' '}
                <Link href="/ice-aktarim" className="font-medium text-blue-700 hover:underline">
                  İçe Aktarım
                </Link>{' '}
                sayfasından irsaliye ve ödeme dosyalarını yükleyin.
              </p>
              <p className="mt-6 mb-2 text-sm text-slate-500">Kayıtlar yedekten geri yüklendiyse bakiyeleri hesaplatın:</p>
              <RecomputeButton />
            </>
          ) : (
            <p className="mt-2 text-sm text-slate-500">Veriler yüklendiğinde borç özetiniz burada görünecek.</p>
          )}
        </div>
      </div>
    )
  }

  const b = ozet.bakiye
  const reviewCount = ozet.inceleme?.adet ?? 0
  const reviewSum = ozet.inceleme?.tutar ?? 0
  const sonGuncelleme = (ozet.kosu?.stats?.son_firma_guncelleme as string | undefined) ?? ozet.kosu?.finished_at ?? ozet.kosu?.started_at
  // Kategoriler yönetim panelinden: "Konsinye açık borç" hangi kategorilerin toplamı, panoda ayrı kartı olanlar
  const kategoriler = ozet.kategoriler ?? []
  const adlar = (taraf: 'PESIN' | 'VADELI', varsayilan: string) =>
    kategoriler.length === 0
      ? varsayilan
      : kategoriler
          .filter((k) => k.taraf === taraf && (k.aktif || k.acik > 0))
          .map((k) => k.ad)
          .join(' + ') || varsayilan
  const kartlar = kategoriler.filter((k) => k.panoda_kart)
  const taze = tazelikDurumu(tazelik, bugun)

  // Vade kartları: 0012 göçü uygulanmışsa Konsinye + Peşin birlikte ve altında kırılım; değilse
  // önceki kartlar (yalnız Konsinye, başlığında yazar). Karar saf işlevdedir: lib/pano/vadeKartlari.ts
  const vade = panoVadeKartlari(ozet, eur)
  // "Vadesi Geçmiş" rakamına tıklanınca: Borçlar'daki "Gecikmiş" kutusunun açtığı dökümün aynısı
  // (bütün firmalar, iki taraf, süzgeçsiz). Dökümün toplamı tıklanan rakama eşit olmalıdır.
  const dokumIstegi: AyrintiIstegi = {
    tur: 'gecikme',
    baslik: 'Gecikmiş borç',
    aciklama: 'Tüm borçlar',
    taraf: null,
    kategoriler: null,
    firma: null,
    vadeBas: null,
    vadeSon: null,
    beklenen: vade.gecikmis.tutar,
  }

  // Acil takip: üyelik, sıra ve rozetler burada hesaplanır; tarayıcıya yalnız çizilecek satırlar gider
  const acilAyar = acilAyarOku(ozet.acil?.ayar)
  const acil = acilModeli(ozet.acil?.firmalar ?? [], bugun, acilAyar)
  const acilHali = acilDurumu(ozet.acil, session.role, acil.gorunumler.tumu.toplam > 0)
  // Yalnız yönetim rollerine: veritabanı pazarlamacıya bu sayıyı hiç göndermez (null)
  const sorumlusuz = sorumlusuzUyarisi(ozet.sorumlusuz)
  // Yalnız yönetim rollerine: yedek alındı mı, irsaliye dosyası yüklendi mi? (0015 yoksa görünmez)
  const gunIsleri = gunluk?.veri ? gunlukKart(gunluk.veri, new Date()) : null

  // Sağlayıcı döküm penceresini taşır: GecikmisDugmesi onun ALTINDA değilse düz yazı çizer
  // (tıklanmaz). Kategori rozetleri Pano özetinin kendi listesinden (ikinci veritabanı turu yok).
  return (
    <BorcAyrintisiSaglayici bugun={bugun} meta={panoKategoriMeta(ozet.kategoriler)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-lg font-bold text-slate-900">Pano</h1>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 text-xs text-slate-500">
          {ozet.kosu && (
            <span className="min-w-0">
              Son hesap: {trDateTime(sonGuncelleme)} · tam hesap {trDateTime(ozet.kosu.started_at)} (
              {tetikAdi(ozet.kosu.trigger_kind)}, {ozet.kosu.triggered_by ?? '—'})
            </span>
          )}
          {/* Bütün indirmeler (PDF tahsilat durum raporu, Excel'ler) Raporlar sayfasında */}
          <Link href="/raporlar" className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Raporlar (PDF / Excel)
          </Link>
          {staff && <RecomputeButton />}
        </div>
      </div>

      {gunIsleri && isAdminRole(session.role) && <YedekSorunu kart={gunIsleri} />}

      {/* Veriler eskiyse: rakamlar son yüklenen dosyalara kadar olanı gösterir */}
      {taze?.eski && (
        <div role="status" className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p>
            <strong className="font-semibold">Veriler güncel olmayabilir.</strong>{' '}
            {tazelik?.son_odeme_tarihi ? (
              <>
                Son ödeme kaydı {trDate(tazelik.son_odeme_tarihi)} tarihli ({taze.odemeYasi} gün önce)
              </>
            ) : (
              <>Sistemde ödeme kaydı yok</>
            )}
            {tazelik?.son_irsaliye_tarihi && <>; son irsaliye {trDate(tazelik.son_irsaliye_tarihi)}</>}. Borç ve tahsilat rakamları bu tarihe kadar yüklenen dosyalara göredir.
          </p>
          <p className="mt-1 text-xs text-amber-800">
            {staff ? (
              <>
                Güncel durum için yeni irsaliye ve ödeme dosyalarını yükleyin:{' '}
                <Link href="/ice-aktarim" className="font-semibold underline">
                  İçe Aktarım
                </Link>
              </>
            ) : (
              'Yeni dosyaları tahsilat yöneticisi yükler; yüklenince rakamlar kendiliğinden güncellenir.'
            )}
          </p>
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard title="Konsinye Açık Borç" value={eur(b?.vadeli_acik ?? 0)} sub={adlar('VADELI', 'Konsinye + Konsinye Peşin')} />
        <StatCard title="Peşin Açık Borç" value={eur(b?.pesin_acik ?? 0)} sub={adlar('PESIN', 'Peşin') !== 'Peşin' ? adlar('PESIN', 'Peşin') : undefined} />
        <StatCard
          title={vade.gecikmis.baslik}
          value={
            vade.gecikmis.tiklanir ? (
              <GecikmisDugmesi istek={dokumIstegi}>{eur(vade.gecikmis.tutar)}</GecikmisDugmesi>
            ) : (
              eur(vade.gecikmis.tutar)
            )
          }
          sub={vade.gecikmis.alt}
          tone={vade.gecikmis.ton}
        />
        <StatCard
          title="Alacak Bakiyesi"
          value={eur(b?.alacak ?? 0)}
          sub="Fazla ödemeler — sonraki borçtan düşülür"
          tone="green"
        />
        {/* Takvimle aynı tanım: bugün dahil 7 / 30 gün (0008 öncesi Pano 8 / 31 gün sayıyordu) */}
        <StatCard title={vade.gun7.baslik} value={eur(vade.gun7.tutar)} sub={vade.gun7.alt} tone={vade.gun7.ton} />
        <StatCard title={vade.gun30.baslik} value={eur(vade.gun30.tutar)} sub={vade.gun30.alt} tone={vade.gun30.ton} />
        <StatCard title="Toplam Tahsilat" value={eur(b?.toplam_odenen ?? 0)} sub="Tahsise giren ödemeler (eşleşen KDV 1/5 dahil)" />
        {staff && (
          <Link href="/inceleme" className="block">
            <StatCard
              title="İnceleme Bekleyen İrsaliye"
              value={String(reviewCount)}
              sub={reviewCount > 0 ? `${eur(reviewSum)} — sınıflandırma/plan onayı bekliyor` : 'Bekleyen yok'}
              tone={reviewCount > 0 ? 'amber' : 'default'}
            />
          </Link>
        )}
      </div>

      {sorumlusuz && (
        <p className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-amber-900">
          <UserX className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span>{sorumlusuz}</span>
          <Link href="/yonetim/bayiler?suzgec=bos#sorumlular" className="font-semibold underline print:hidden">
            Sorumlu ata
          </Link>
        </p>
      )}

      {/* 0013 göçü yoksa bölüm yerine yönetim rollerine tek satırlık not; Pano'nun gerisi çalışır */}
      {acilHali !== 'goc' ? (
        <AcilTakip durum={acilHali} model={acil} ayar={acilAyar} bugun={bugun} veriEski={taze?.eski ? { gun: taze.odemeYasi } : null} />
      ) : (
        staff && <p className="mt-4 text-xs text-slate-500">Acil takip için veritabanı güncellemesi gerekli (0013).</p>
      )}

      {(gunIsleri || gunluk?.hata) && <GunlukIsler kart={gunIsleri} yonetici={isAdminRole(session.role)} />}

      {kartlar.length > 0 && (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {kartlar.map((k) => {
            const renk = renkOf(k.renk)
            return (
              <Link
                key={k.kod}
                href={borclarAdresi({ kategori: k.kod })}
                className={'block rounded-2xl border-l-4 bg-white p-5 shadow-sm hover:bg-slate-50 ' + renk.kenar}
              >
                <p className="flex items-center gap-2 text-xs font-medium tracking-wide text-slate-500 uppercase">
                  <span className={'h-2 w-2 rounded-full ' + renk.nokta} aria-hidden="true" />
                  {k.ad} Açık Borç
                </p>
                <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{eur(k.acik)}</p>
                <p className="mt-1 text-xs text-slate-500">
                  {k.gecikmis > 0 ? (
                    <>
                      Vadesi geçmiş: <span className="tabular-nums text-red-600">{eur(k.gecikmis)}</span> ·{' '}
                    </>
                  ) : null}
                  {k.firma} firma
                </p>
              </Link>
            )
          })}
        </div>
      )}

      <Link href="/borclar" className="mt-6 block rounded-2xl bg-white p-5 shadow-sm hover:bg-blue-50/40">
        <h2 className="font-semibold text-slate-900">Borçlar →</h2>
        <p className="mt-1 text-sm text-slate-500">
          Konsinye ve Peşin tek tabloda: her vade için Borç · Ödeme · Kalan, yaşlandırma ve gecikmiş borcun ay ay, kalem kalem dökümü
        </p>
      </Link>
    </BorcAyrintisiSaglayici>
  )
}
