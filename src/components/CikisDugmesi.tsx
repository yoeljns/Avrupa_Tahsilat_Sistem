'use client'

import { useState } from 'react'
import { cikisYap } from '@/lib/cikis'

/** Düz "Çıkış yap" bağlantısı (uygulama menüsünün olmadığı sayfalar için). */
export default function CikisDugmesi() {
  const [mesgul, setMesgul] = useState(false)
  async function cik() {
    setMesgul(true)
    await cikisYap()
  }
  return (
    <button type="button" onClick={cik} disabled={mesgul} className="text-sm font-medium text-slate-500 hover:text-slate-800 disabled:opacity-50">
      {mesgul ? 'Çıkış yapılıyor…' : 'Çıkış yap'}
    </button>
  )
}
