import SifreFormu from '@/components/SifreFormu'
import { requireUser } from '@/lib/auth'

export const dynamic = 'force-dynamic'

export default async function HesapPage() {
  const session = await requireUser()
  return (
    <div className="max-w-md">
      <h1 className="text-lg font-bold text-slate-900">Hesap</h1>
      <p className="mt-1 text-sm text-slate-500">
        <span className="font-medium text-slate-700">{session.email}</span> hesabının şifresini buradan değiştirebilirsiniz. Şifre değişince
        başka cihazlardaki oturumlarınız kapanır.
      </p>
      <div className="mt-6 rounded-2xl bg-white p-6 shadow">
        <SifreFormu email={session.email} />
      </div>
    </div>
  )
}
