'use client'

import { useState } from 'react'
import { tamYol } from '@/lib/adres'

/**
 * Giriş formu. `uyari='oturum'`: kullanıcı geçersiz bir oturumla (süresi dolmuş,
 * hesabı pasifleştirilmiş ya da oturumu kapatılmış) buraya yollandı — açıklama
 * gösterilir. Tarayıcıda kalan eski oturum çerezini bu sayfanın yanıtı siler
 * (bkz. middleware 3b); form kendiliğinden hiçbir istek göndermez.
 * `uyari='cikis'`: çıkış yapıldı, ancak diğer cihazlardaki oturumların HEMEN kapandığı
 * doğrulanamadı (bkz. api/auth/logout).
 */
export default function GirisFormu({ uyari }: { uyari: 'oturum' | 'cikis' | null }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Giriş olağandan uzun sürerse (ör. şifre az önce değişmişse sunucu, eski şifreyle açılmış
  // olabilecek oturumları ayıklamak için birkaç saniye bekler) kullanıcı bilgilendirilir.
  const [uzun, setUzun] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setUzun(false)
    const zamanlayici = window.setTimeout(() => setUzun(true), 3000)
    try {
      const res = await fetch(tamYol('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const body = (await res.json().catch(() => null)) as { error?: string; sifreDegismeli?: boolean } | null
      if (!res.ok) {
        setError(body?.error ?? 'Giriş yapılamadı.')
        setBusy(false)
        return
      }
      // Tam sayfa geçişi: önceki oturumdan bellekte kalan hiçbir sayfa verisi taşınmaz
      window.location.assign(tamYol(body?.sifreDegismeli ? '/sifre-degistir' : '/'))
    } catch {
      setError('Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.')
      setBusy(false)
    } finally {
      window.clearTimeout(zamanlayici)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-8 shadow-lg">
        <h1 className="text-xl font-bold text-slate-900">Avrupa Tahsilat Sistemi</h1>
        <p className="mt-1 text-sm text-slate-500">Devam etmek için giriş yapın</p>

        {uyari === 'cikis' && (
          <p role="status" className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Bu cihazdaki oturumunuz kapatıldı. Ancak diğer cihazlardaki oturumlarınızın hemen kapandığı doğrulanamadı; kapanmaları bir saate kadar
            sürebilir. Başka bir cihazda açık oturumunuz varsa yeniden giriş yapıp bir kez daha çıkış yapın ya da yöneticinize haber verin.
          </p>
        )}
        {uyari === 'oturum' && (
          <p role="status" className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Oturumunuz sona erdi ya da hesabınız etkin değil. Yeniden giriş yapın; giremiyorsanız yöneticinize başvurun.
          </p>
        )}

        <form onSubmit={onSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-slate-700">
              E-posta
            </label>
            <input
              id="email"
              type="email"
              required
              maxLength={200}
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              placeholder="ornek@avrupagroup.com"
            />
          </div>
          <div>
            <label htmlFor="password" className="block text-sm font-medium text-slate-700">
              Şifre
            </label>
            <input
              id="password"
              type="password"
              required
              maxLength={200}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {busy ? 'Giriş yapılıyor…' : 'Giriş Yap'}
          </button>
          {busy && uzun && (
            <p role="status" className="text-center text-xs text-slate-500">
              Giriş doğrulanıyor; bu birkaç saniye sürebilir. Lütfen bekleyin.
            </p>
          )}
        </form>
      </div>
    </main>
  )
}
