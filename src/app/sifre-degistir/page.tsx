import { redirect } from 'next/navigation'
import CikisDugmesi from '@/components/CikisDugmesi'
import SifreFormu from '@/components/SifreFormu'
import { oturumDurumu } from '@/lib/auth'

export const dynamic = 'force-dynamic'

// ZORUNLU ŞİFRE DEĞİŞİMİ: yöneticinin verdiği geçici şifreyle giren kullanıcı,
// kendi şifresini belirleyene kadar uygulamanın hiçbir sayfasını ve ucunu
// kullanamaz (requireUser buraya yollar; apiSession reddeder).
export default async function SifreDegistirPage() {
  const o = await oturumDurumu()
  if (o.durum === 'hata') throw new Error('Oturum doğrulanamadı: veritabanına ulaşılamadı. Lütfen yeniden deneyin.')
  if (o.durum === 'yok') redirect('/login')
  if (!o.profil.mustChangePassword) redirect('/')

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-lg">
        <h1 className="text-xl font-bold text-slate-900">Yeni şifrenizi belirleyin</h1>
        <p className="mt-2 text-sm text-slate-600">
          <span className="font-medium text-slate-800">{o.profil.email}</span> hesabına yöneticinizin verdiği <strong>geçici şifreyle</strong> girdiniz.
          Devam etmeden önce yalnız sizin bildiğiniz bir şifre belirleyin.
        </p>
        <div className="mt-6">
          <SifreFormu email={o.profil.email} zorunlu />
        </div>
        <div className="mt-6 border-t border-slate-100 pt-4">
          <CikisDugmesi />
        </div>
      </div>
    </main>
  )
}
