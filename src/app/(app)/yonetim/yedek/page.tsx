import Link from 'next/link'
import { redirect } from 'next/navigation'
import { BellRing, CircleCheck, TriangleAlert } from 'lucide-react'
import MigrationNeeded, { gocEksikMi } from '@/components/MigrationNeeded'
import SonYedekler from '@/components/yonetim/SonYedekler'
import YedekAyarlari from '@/components/yonetim/YedekAyarlari'
import PageHeader from '@/components/ui/PageHeader'
import { requireRole } from '@/lib/auth'
import { cronSecret, epostaAnahtari, epostaGonderen } from '@/lib/env'
import { ortamDurumu } from '@/lib/ortamDogrula'
import { gunlukIsler, yedekYonetimi } from '@/lib/queries'
import { createServerSupabase } from '@/lib/supabase/server'
import { SAKLAMA_GUN } from '@/lib/yedek/depo'
import { eksikler, type YedekYonetimi } from '@/lib/yedek/yonetim'

export const dynamic = 'force-dynamic'

export default async function YedekPage() {
  await requireRole(['yonetici'])
  const supabase = await createServerSupabase()

  let veri: YedekYonetimi | null
  let sonYukleme: { at: string; kim: string | null } | null
  let yazmaKapali: boolean
  try {
    const [yonetim, isler, ortam] = await Promise.all([yedekYonetimi(supabase), gunlukIsler(supabase), ortamDurumu()])
    veri = yonetim
    sonYukleme = isler?.son_irsaliye ?? null
    yazmaKapali = ortam.yazma === 'kilitli'
  } catch (e) {
    if (gocEksikMi('Yönetim → Yedek ve hatırlatmalar', e)) return <MigrationNeeded />
    throw e
  }
  // Rol bu istek sırasında değiştiyse veritabanı ayarı vermez
  if (!veri) redirect('/')

  const { ayar, yedekler, kisiler, alan_adlari } = veri
  const gonderen = epostaGonderen()
  const kurulu = epostaAnahtari() !== null && gonderen !== null
  // Anahtarlar yalnız canlı yayında tanımlıdır: önizleme "eksik" deseydi yanıltırdı
  const eksik = yazmaKapali ? null : eksikler({ zamanlayici: cronSecret() !== null, epostaAnahtari: epostaAnahtari() !== null, gonderen }, ayar.alicilar.length)

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<BellRing className="h-5 w-5" />}
        title="Yedek ve hatırlatmalar"
        description="Sistem her gün seçtiğiniz saatlerde yedek alıp e-postayla gönderir ve irsaliye dosyasını yükleme zamanını hatırlatır."
      />
      {eksik === null ? (
        <p role="status" className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          E-posta ve zamanlayıcı anahtarları yalnız canlı uygulamada tanımlıdır; eksik olup olmadıkları önizlemede görünmez. Canlı uygulamada bu sayfanın üstünde yazar.
        </p>
      ) : eksik.length > 0 ? (
        <div role="status" className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-semibold">
            <TriangleAlert className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            Yedeğin kendiliğinden gitmesi için eksikler var
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-6">
            {eksik.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs">
            Büyük harfli adlar Vercel&apos;deki proje ayarlarına girilir;{' '}
            <Link href="/yardim#yedek" className="font-semibold underline">
              nasıl yapıldığı Yardım&apos;da yazar
            </Link>
            .
          </p>
        </div>
      ) : (
        <p role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span className="min-w-0 break-words">
            Hazır: yedekler {gonderen} adresinden {ayar.alicilar.length} alıcıya gider.
          </span>
        </p>
      )}
      <YedekAyarlari key={ayar.updated_at} ayar={ayar} kisiler={kisiler} alanAdlari={alan_adlari} sonYukleme={sonYukleme} epostaKurulu={kurulu || yazmaKapali} yazmaKapali={yazmaKapali} />
      <SonYedekler yedekler={yedekler} simdi={Date.now()} saklamaGun={SAKLAMA_GUN} />
    </div>
  )
}
