'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { acilisKorumasi, basiliEnter } from '@/lib/acilisKorumasi'

// Erişilebilir pencere: Escape ile kapanır, odak pencerede kalır (Tab ve Shift+Tab pencerenin
// dışına çıkamaz), açılınca ilk alan odaklanır, kapanınca odak geri döner, arka plan kaymaz.
// Pencereyi açan hareketin devamı (çift tıkın ikincisi, basılı tutulan Enter) pencerede hiçbir
// şey yapmaz: src/lib/acilisKorumasi.ts.
// Pencere, açıldığı yerde değil sayfanın en üst katmanında çizilir (document.body): bir tablo
// satırından açılsa da satırın saydamlığını, yazı boyutunu ve katman sırasını almaz.
// Geniş ekranda (640 px ve üstü) pencere ekranın üstüne hizalıdır: içeriği uzayınca başlığı
// yerinden oynamaz, pencere aşağı doğru büyür. Dar ekranda ortadadır; darEkrandaTam ise ekranı
// kaplayan alt paneldir.

const GENISLIK = { sm: 'max-w-md', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' } as const

interface Props {
  acik: boolean
  onKapat: () => void
  baslik: ReactNode
  aciklama?: ReactNode
  children: ReactNode
  altBilgi?: ReactNode
  genislik?: keyof typeof GENISLIK
  /** işlem sürerken kapatmayı engelle */
  kapatilamaz?: boolean
  /** dar ekranda (640 px altı) ekranı kaplayan alt panel olarak açılır — uzun listeler için */
  darEkrandaTam?: boolean
}

const ODAKLANABILIR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/**
 * Odak sınırı: pencerenin hemen önünde ve hemen arkasında duran, görünmeyen ama odaklanabilen
 * öğe. Tab pencerenin son öğesinden (Shift+Tab ilk öğesinden) çıkınca odak alttaki sayfaya
 * değil buna gelir; o da odağı pencerenin öbür ucuna taşır. Pencerenin içindeki sıra
 * tarayıcının kendi sırasıdır; odağın o an nerede olduğu (ilk öğe, son öğe, pencerenin
 * kendisi, tıklanmış bir satır) sonucu değiştirmez.
 */
const ODAK_SINIRI = 'pointer-events-none absolute top-0 left-0 h-px w-px opacity-0 outline-none'

/** Odağı pencerenin ilk (ya da son) odaklanabilir öğesine taşır; hiçbiri yoksa pencerenin kendisine. */
function ucaOdakla(pencere: HTMLElement, uc: 'ilk' | 'son') {
  const ogeler = Array.from(pencere.querySelectorAll<HTMLElement>(ODAKLANABILIR))
  if (uc === 'son') ogeler.reverse()
  for (const oge of ogeler) {
    oge.focus()
    // gizli bir bölümdeki öğe odağı almaz: sıradaki denenir
    if (document.activeElement === oge) return
  }
  pencere.focus()
}

export default function Modal({ acik, onKapat, baslik, aciklama, children, altBilgi, genislik = 'md', kapatilamaz = false, darEkrandaTam = false }: Props) {
  const baslikId = useId()
  const panel = useRef<HTMLDivElement>(null)
  const [koruma] = useState(acilisKorumasi)
  // Üst bileşen her çizimde yeni işlev verse de etki yeniden çalışmasın (odak sıçramasın)
  const kapat = useRef(onKapat)
  const kilit = useRef(kapatilamaz)
  kapat.current = onKapat
  kilit.current = kapatilamaz

  useEffect(() => {
    if (!acik) return
    koruma.acildi(performance.now())
    const onceki = document.activeElement as HTMLElement | null
    const ilk = panel.current?.querySelector<HTMLElement>('[data-autofocus]') ?? panel.current?.querySelector<HTMLElement>('input, select, textarea')
    ;(ilk ?? panel.current)?.focus()

    const tus = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !kilit.current) {
        e.stopPropagation()
        kapat.current()
        return
      }
      const p = panel.current
      if (e.key !== 'Tab' || !p) return
      // Odak pencerenin içindeyse sıra tarayıcınındır; uçlarda odak sınırları öbür uca sarar.
      if (p.contains(document.activeElement)) return
      // Üst üste iki pencere açıksa klavye üsttekinindir (belgede sonra gelen üstte çizilir)
      const pencereler = document.querySelectorAll('[aria-modal="true"]')
      if (pencereler[pencereler.length - 1] !== p) return
      // Odak pencerenin dışında kalmış (arka plana tıklanmış, odaklı öğe ekrandan kalkmış):
      // Tab alttaki sayfaya değil pencereye gider.
      e.preventDefault()
      ucaOdakla(p, e.shiftKey ? 'son' : 'ilk')
    }
    document.addEventListener('keydown', tus)
    const eskiTasma = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', tus)
      document.body.style.overflow = eskiTasma
      onceki?.focus?.()
    }
  }, [acik, koruma])

  // Sunucuda document yoktur; pencereler zaten yalnız kullanıcının hareketiyle açılır.
  if (!acik || typeof document === 'undefined') return null

  // Yakalama aşamasında (capture) durdurulan olay, penceredeki hiçbir düğmeye ulaşmaz.
  const yut = (e: React.SyntheticEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }
  const sar = (uc: 'ilk' | 'son') => {
    if (panel.current) ucaOdakla(panel.current, uc)
  }

  // Arka plana TEK tık pencereyi kapatır. Çoklu tıklamanın devamı (e.detail 2, 3, …) kapatmaz:
  // penceredeki bir düğmeye çift tıklanınca ilk tık pencereyi kısaltabilir ("İrsaliyeyi iptal et…"),
  // ikincisi arka plana düşer. Arka plana basmak odağı da oynatmaz (onMouseDown): pencereyi açan
  // çift tıkın ikinci basışı ilk alandaki odağı alıp yazılanı boşa düşürürdü.
  const arkaPlanTiki = (e: React.MouseEvent) => {
    if (e.detail <= 1 && !kapatilamaz) onKapat()
  }

  // Yazdırmada pencere gizlenir: alttaki sayfa (tablo) yazdırılır.
  return createPortal(
    <div
      className={
        'fixed inset-0 z-50 flex justify-center print:hidden ' +
        (darEkrandaTam ? 'items-end sm:items-start sm:px-4 sm:py-[5vh]' : 'items-center p-4 sm:items-start sm:py-[5vh]')
      }
      onClickCapture={(e) => {
        if (!koruma.tikGecerli(e.timeStamp, e.detail)) yut(e)
      }}
      onKeyDownCapture={(e) => {
        if (basiliEnter(e, (e.target as HTMLElement).tagName)) yut(e)
      }}
    >
      <div className="absolute inset-0 bg-slate-900/40" onMouseDown={(e) => e.preventDefault()} onClick={arkaPlanTiki} aria-hidden="true" />
      <div tabIndex={0} className={ODAK_SINIRI} onFocus={() => sar('son')} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={baslikId}
        tabIndex={-1}
        className={
          'relative flex w-full flex-col overflow-hidden bg-white text-left shadow-xl ring-1 ring-slate-200 focus:outline-none ' +
          (darEkrandaTam ? 'h-[calc(100dvh-1rem)] rounded-t-2xl sm:h-auto sm:max-h-[90vh] sm:rounded-2xl ' : 'max-h-[90vh] rounded-2xl ') +
          GENISLIK[genislik]
        }
      >
        <div className={'flex items-start justify-between gap-4 border-b border-slate-100 py-4 ' + (darEkrandaTam ? 'px-4 sm:px-6' : 'px-6')}>
          <div className="min-w-0">
            <h2 id={baslikId} className="text-base font-semibold text-slate-900">
              {baslik}
            </h2>
            {aciklama && <p className="mt-0.5 text-sm text-slate-500">{aciklama}</p>}
          </div>
          {!kapatilamaz && (
            <button type="button" onClick={onKapat} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Kapat">
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
        <div className={'overflow-y-auto py-5 ' + (darEkrandaTam ? 'min-h-0 flex-1 px-4 sm:px-6' : 'px-6')}>{children}</div>
        {altBilgi && (
          <div className={'flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 py-3 ' + (darEkrandaTam ? 'px-4 sm:px-6' : 'px-6')}>
            {altBilgi}
          </div>
        )}
      </div>
      <div tabIndex={0} className={ODAK_SINIRI} onFocus={() => sar('ilk')} />
    </div>,
    document.body,
  )
}
