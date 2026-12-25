'use client'

import { useState } from 'react'
import { tamYol } from '@/lib/adres'
import { SIFRE_EN_AZ, SIFRE_KURALLARI, sifreDenetle } from '@/lib/guvenlik/sifreKurali'

/**
 * Şifre değiştirme formu (Hesap sayfası ve zorunlu şifre değişimi).
 * `zorunlu`: geçici şifreyle girilmiş — başarıdan sonra uygulamaya geçilir.
 * Kurallar burada yalnız anında uyarı içindir; asıl denetim sunucudadır.
 */
export default function SifreFormu({ email, zorunlu = false }: { email: string; zorunlu?: boolean }) {
  const [mevcut, setMevcut] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (password !== password2) {
      setMessage({ ok: false, text: 'Yeni şifreler birbirini tutmuyor.' })
      return
    }
    const kuralHatasi = sifreDenetle(password, { email })
    if (kuralHatasi) {
      setMessage({ ok: false, text: kuralHatasi })
      return
    }
    if (password === mevcut) {
      setMessage({ ok: false, text: 'Yeni şifre mevcut şifreyle aynı olamaz.' })
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      const res = await fetch(tamYol('/api/auth/password'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: mevcut, password }),
      })
      const body = (await res.json().catch(() => null)) as { error?: string; uyari?: string; yenidenGiris?: boolean } | null
      if (!res.ok) {
        setMessage({ ok: false, text: body?.error ?? 'Şifre değiştirilemedi.' })
        return
      }
      if (body?.yenidenGiris) {
        // Bu oturum da kapatıldı: yeni şifreyle giriş istenir
        window.location.assign(tamYol('/login'))
        return
      }
      if (zorunlu) {
        window.location.assign(tamYol('/'))
        return
      }
      setMessage({ ok: !body?.uyari, text: body?.uyari ?? 'Şifreniz güncellendi. Başka cihazlardaki oturumlarınız kapatıldı.' })
      setMevcut('')
      setPassword('')
      setPassword2('')
    } catch {
      setMessage({ ok: false, text: 'Sunucuya ulaşılamadı.' })
    } finally {
      setBusy(false)
    }
  }

  const girdi = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none'

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {/* Şifre yöneticileri hangi hesabın şifresinin değiştiğini bu alandan anlar */}
      <input type="text" name="username" autoComplete="username" value={email} readOnly hidden />
      <div>
        <label htmlFor="mevcut-sifre" className="block text-sm font-medium text-slate-700">
          {zorunlu ? 'Geçici şifreniz' : 'Mevcut şifre'}
        </label>
        <input
          id="mevcut-sifre"
          type="password"
          required
          maxLength={200}
          autoComplete="current-password"
          value={mevcut}
          onChange={(e) => setMevcut(e.target.value)}
          className={girdi}
        />
      </div>
      <div>
        <label htmlFor="yeni-sifre" className="block text-sm font-medium text-slate-700">
          Yeni şifre
        </label>
        <input
          id="yeni-sifre"
          type="password"
          required
          minLength={SIFRE_EN_AZ}
          maxLength={72}
          autoComplete="new-password"
          aria-describedby="sifre-kurallari"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className={girdi}
        />
      </div>
      <div>
        <label htmlFor="yeni-sifre-2" className="block text-sm font-medium text-slate-700">
          Yeni şifre (tekrar)
        </label>
        <input
          id="yeni-sifre-2"
          type="password"
          required
          minLength={SIFRE_EN_AZ}
          maxLength={72}
          autoComplete="new-password"
          value={password2}
          onChange={(e) => setPassword2(e.target.value)}
          className={girdi}
        />
      </div>
      <ul id="sifre-kurallari" className="list-disc space-y-0.5 pl-5 text-xs text-slate-500">
        {SIFRE_KURALLARI.map((k) => (
          <li key={k}>{k}</li>
        ))}
      </ul>
      {message && (
        <p role={message.ok ? 'status' : 'alert'} className={'rounded-lg px-3 py-2 text-sm ' + (message.ok ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700')}>
          {message.text}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
      >
        {busy ? 'Kaydediliyor…' : zorunlu ? 'Şifreyi Belirle ve Devam Et' : 'Şifreyi Değiştir'}
      </button>
    </form>
  )
}
