import type { Metadata } from 'next'
import GezinmeBekcisi from '@/components/GezinmeBekcisi'
import OrtamSeridi from '@/components/OrtamSeridi'
import './globals.css'

export const metadata: Metadata = {
  title: 'Avrupa Tahsilat Sistemi',
  description: 'İrsaliye, konsinye ve peşin tahsilat takibi',
}

// Her sayfa İSTEK ANINDA üretilir: İçerik Güvenlik Politikası her yanıta ayrı bir
// nonce verir (src/middleware.ts) ve Next bu nonce'u kendi betiklerine yalnız
// istek anında üretilen sayfalarda ekleyebilir. Derleme sırasında hazırlanmış
// (statik) bir sayfanın betikleri nonce taşımaz ve tarayıcı onları çalıştırmaz.
export const dynamic = 'force-dynamic'

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="tr">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased">
        <GezinmeBekcisi />
        <OrtamSeridi />
        {children}
      </body>
    </html>
  )
}
