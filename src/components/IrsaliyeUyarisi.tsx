'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { BellRing } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import Button from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { acilisKorumasi } from '@/lib/acilisKorumasi'
import { tamYol } from '@/lib/adres'
import { trDateTime } from '@/lib/format'
import { kaydedilmemisVar, useAktarimVar, yazilaniIzle } from '@/lib/gunluk/mesgul'
import { DAKIKA, SES_ARALIGI_MS, SES_TEKRARI, sekmeBasligi, uyariTakibi } from '@/lib/gunluk/pencere'
import { sesiCal, sesiDurdur, sesiHazirla } from '@/lib/gunluk/ses'
import type { AcikUyari, UyariYaniti } from '@/lib/gunluk/uyari'
import { postJson } from '@/lib/istek'

// İRSALİYE YÜKLEME UYARISI — dilim saati gelince (12:00, 18:30) ekranı kaplayan pencere.
// (app)/layout.tsx yalnız yönetim rolleri için koyar; hangi role açılacağını ve ne zaman
// açılacağını SUNUCU söyler (api/uyari/durum): sayfayı yenilemek uyarıyı atlatmaz, biri
// irsaliyeyi yükleyince herkesin penceresi kapanır.
//
// Tarayıcının kendi <dialog> penceresidir (showModal): arkasındaki her şey, açık başka bir pencere
// dahil, etkisizdir ama yerinde durur; yazılmış bilgi kaybolmaz. İki düğmeden başka kapatma yolu yok.

/** Ayarlar ekranındaki "Uyarıyı şimdi dene" düğmesi bu olayı gönderir (yalnız o sekmede) */
export const UYARI_DENE = 'tahsilat:uyari-dene'
export type UyariDenemesi = Pick<AcikUyari, 'sonYukleme' | 'beklemeDk' | 'ses'>

const YUKLEME_YOLU = '/ice-aktarim'
/** Sunucu bu sürede yanıt vermezse beklenmez */
const SURE_MS = 20_000
/** Aynı tarayıcıdaki öteki sekmelere "durumu yeniden sor" der */
const KANAL = 'tahsilat-uyari'

async function durumuSor(): Promise<UyariYaniti | null> {
  const res = await fetch(tamYol('/api/uyari/durum'), { cache: 'no-store', signal: AbortSignal.timeout(SURE_MS) })
  if (res.ok) return (await res.json()) as UyariYaniti
  // Oturum kapanmış ya da rol değişmiş
  return res.status === 403 ? { durum: 'ilgisiz' } : null
}

export default function IrsaliyeUyarisi() {
  const router = useRouter()
  const yol = usePathname()
  const toast = useToast()
  const aktarimVar = useAktarimVar()
  const [durum, setDurum] = useState<UyariYaniti | null>(null)
  const [takip] = useState(() => uyariTakibi(durumuSor, setDurum))
  const [deneme, setDeneme] = useState<UyariDenemesi | null>(null)
  /** Öteki sekmelerle konuşulan kanal. Söyleyen de dinleyen de bu nesnedir: ileti bu sekmeye geri dönmez. */
  const kanal = useRef<BroadcastChannel | null>(null)

  useEffect(() => {
    void takip.hemen()
    const dondu = () => {
      if (document.visibilityState === 'visible') void takip.gerekirse()
    }
    const dene = (e: Event) => setDeneme((e as CustomEvent<UyariDenemesi>).detail)
    document.addEventListener('visibilitychange', dondu)
    window.addEventListener('focus', dondu)
    window.addEventListener('online', dondu)
    window.addEventListener(UYARI_DENE, dene)
    if (typeof BroadcastChannel !== 'undefined') {
      kanal.current = new BroadcastChannel(KANAL)
      kanal.current.onmessage = () => void takip.hemen()
    }
    const yaziyiBirak = yazilaniIzle(document)
    const sesiBirak = sesiHazirla(window)
    return () => {
      takip.dur()
      document.removeEventListener('visibilitychange', dondu)
      window.removeEventListener('focus', dondu)
      window.removeEventListener('online', dondu)
      window.removeEventListener(UYARI_DENE, dene)
      kanal.current?.close()
      kanal.current = null
      yaziyiBirak()
      sesiBirak()
    }
  }, [takip])

  // İçe aktarım sürerken pencere açılmaz. Bitince de o sırada öğrenilmiş duruma bakılmaz (az önce
  // yüklenen irsaliye uyarıyı kapatmış olabilir): önce yeniden sorulur.
  const [eskiyen, setEskiyen] = useState<UyariYaniti | null>(null)
  if (aktarimVar && eskiyen !== durum) setEskiyen(durum)
  const aktarimVardi = useRef(false)
  useEffect(() => {
    if (aktarimVardi.current && !aktarimVar) {
      void takip.hemen()
      kanal.current?.postMessage('sor')
    }
    aktarimVardi.current = aktarimVar
  }, [aktarimVar, takip])

  async function yanitla(uyari: AcikUyari, secim: 'simdi_yukle' | 'yapiliyor') {
    if (deneme) {
      setDeneme(null)
      return
    }
    const r = await postJson('/api/uyari/yanit', { dilimZamani: uyari.dilimZamani, secim }, { sureMs: SURE_MS })
    // Yanıt yazılamasa (ya da hiç dönmese) de pencere kapanır (kimse uygulamanın dışında kalmasın); durum bir dakika içinde yeniden sorulur
    if (!r.ok) toast('Yanıtınız kaydedilemedi; uyarı bir dakika içinde yeniden gelir.', 'hata')
    takip.ayarla({ durum: 'susuyor', kalanMs: r.ok ? uyari.beklemeDk * DAKIKA : DAKIKA })
    kanal.current?.postMessage('sor')
    if (secim === 'simdi_yukle' && yol !== YUKLEME_YOLU) router.push(YUKLEME_YOLU)
  }

  const uyari: AcikUyari | null = deneme
    ? { durum: 'acik', dilimZamani: '', dilim: '', digerleri: [], ...deneme }
    : durum?.durum === 'acik' && durum !== eskiyen && !aktarimVar
      ? durum
      : null
  return <UyariPenceresi uyari={uyari} deneme={deneme !== null} yuklemeSayfasinda={yol === YUKLEME_YOLU} onYanit={yanitla} />
}

interface PencereProps {
  /** null = kapalı */
  uyari: AcikUyari | null
  deneme: boolean
  yuklemeSayfasinda: boolean
  onYanit: (uyari: AcikUyari, secim: 'simdi_yukle' | 'yapiliyor') => Promise<void>
}

function UyariPenceresi({ uyari, deneme, yuklemeSayfasinda, onYanit }: PencereProps) {
  const pencere = useRef<HTMLDialogElement>(null)
  const baslik = useRef<HTMLHeadingElement>(null)
  const baslikId = useId()
  const aciklamaId = useId()
  // Pencere, kullanıcı başka bir şeye tıklarken açılabilir: ilk anda gelen tık düğmeye sayılmaz
  const [koruma] = useState(acilisKorumasi)
  const [gonderilen, setGonderilen] = useState<'simdi_yukle' | 'yapiliyor' | null>(null)
  /** "Şimdi yükle" dendi ama sayfada kaydedilmemiş bilgi var: önce sorulur */
  const [soruyor, setSoruyor] = useState(false)
  const [sesCikmadi, setSesCikmadi] = useState(false)
  const acik = uyari !== null

  useEffect(() => {
    const p = pencere.current
    if (!p || !acik) return
    const ac = () => {
      if (!p.open) p.showModal()
      koruma.acildi(performance.now())
      // İlk odak düğmede değil başlıkta: yazı yazarken basılan Enter / Boşluk düğmeye gitmesin
      baslik.current?.focus()
    }
    // Tuşlar arkadaki sayfanın dinleyicilerine ulaşmaz (Escape, altta açık kalan pencereyi kapatmasın)
    const tus = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.preventDefault()
      e.stopPropagation()
    }
    const iptal = (e: Event) => e.preventDefault()
    p.setAttribute('closedby', 'none')
    window.addEventListener('keydown', tus, true)
    p.addEventListener('cancel', iptal)
    // Tarayıcı yine de kapattıysa (ör. telefonun geri hareketi) yeniden açılır
    p.addEventListener('close', ac)
    ac()
    return () => {
      window.removeEventListener('keydown', tus, true)
      p.removeEventListener('cancel', iptal)
      p.removeEventListener('close', ac)
      p.close()
      setSoruyor(false)
      setSesCikmadi(false)
    }
  }, [acik, koruma])

  // Sekme başlığı yanıp söner; sekme arka plandayken hep uyarıyı gösterir
  useEffect(() => {
    if (!acik) return
    let sakli = document.title
    let uyarSin = false
    const yaz = () => {
      uyarSin = document.hidden || !uyarSin
      const b = sekmeBasligi(document.title, sakli, uyarSin)
      sakli = b.sakli
      document.title = b.yaz
    }
    yaz()
    const sayac = setInterval(yaz, 1000)
    return () => {
      clearInterval(sayac)
      document.title = sekmeBasligi(document.title, sakli, false).yaz
    }
  }, [acik])

  const sesli = uyari?.ses ?? false
  const dilimZamani = uyari?.dilimZamani
  useEffect(() => {
    if (!acik || !sesli) return
    let bitti = false
    let kez = 0
    const cal = async () => {
      if (++kez >= SES_TEKRARI) clearInterval(sayac)
      const duyuldu = await sesiCal()
      if (!bitti) setSesCikmadi(!duyuldu)
    }
    const sayac = setInterval(() => void cal(), SES_ARALIGI_MS)
    void cal()
    return () => {
      bitti = true
      clearInterval(sayac)
      sesiDurdur()
    }
  }, [acik, sesli, dilimZamani])

  async function bas(secim: 'simdi_yukle' | 'yapiliyor') {
    if (!uyari) return
    setGonderilen(secim)
    await onYanit(uyari, secim)
    setGonderilen(null)
  }

  function simdiYukle() {
    if (!deneme && !yuklemeSayfasinda && kaydedilmemisVar()) {
      setSoruyor(true)
      koruma.acildi(performance.now())
      baslik.current?.focus()
    } else void bas('simdi_yukle')
  }

  return (
    <dialog
      ref={pencere}
      role="alertdialog"
      aria-labelledby={baslikId}
      aria-describedby={aciklamaId}
      data-irsaliye-uyarisi=""
      className="fixed inset-0 m-0 h-full max-h-none w-full max-w-none overflow-y-auto overscroll-contain bg-slate-900/80 p-4 backdrop:bg-transparent open:flex print:hidden!"
      onClickCapture={(e) => {
        if (koruma.tikGecerli(e.timeStamp, e.detail)) return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {uyari && (
        <div className="m-auto w-full max-w-lg rounded-2xl bg-white p-6 text-center shadow-xl sm:p-8">
          <BellRing className={'mx-auto h-10 w-10 text-amber-500 ' + (sesCikmadi ? 'animate-pulse' : '')} aria-hidden="true" />
          {deneme && <p className="mt-3 text-xs font-semibold tracking-wide text-violet-700 uppercase">Deneme</p>}
          <h2 ref={baslik} id={baslikId} tabIndex={-1} className={'mt-3 text-xl font-bold text-slate-900 focus:outline-none ' + (sesCikmadi ? 'animate-pulse' : '')}>
            İrsaliye dosyasını yükleme zamanı
          </h2>
          <div id={aciklamaId} className="mt-2 space-y-2 text-sm text-slate-600">
            {soruyor ? (
              <p>Bu sayfada henüz kaydetmediğiniz bilgi var. İçe Aktarım sayfasına giderseniz kaybolur.</p>
            ) : (
              <>
                {uyari.dilim && <p>Bekleyen yükleme: {uyari.dilim}.</p>}
                <p>
                  Son yükleme:{' '}
                  {uyari.sonYukleme ? (
                    <strong className="font-semibold text-slate-800">
                      {trDateTime(uyari.sonYukleme.at)}
                      {uyari.sonYukleme.kim ? ` (${uyari.sonYukleme.kim})` : ''}
                    </strong>
                  ) : (
                    'henüz yok'
                  )}
                </p>
                {uyari.digerleri.length > 0 && <p>Yanıt verenler: {uyari.digerleri.map((d) => `${d.eposta} (${trDateTime(d.at).slice(-5)})`).join(', ')}</p>}
                <p className="text-xs text-slate-500">
                  Dosyada yeni satır olmasa da yükleyin. Dosya yüklenene kadar bu uyarı {uyari.beklemeDk} dakikada bir yeniden gelir; biri yükleyince herkeste kapanır.
                </p>
              </>
            )}
          </div>
          <div className="mt-6 flex flex-col-reverse justify-center gap-3 sm:flex-row">
            {soruyor ? (
              <>
                <Button onClick={() => void bas('simdi_yukle')} loading={gonderilen === 'simdi_yukle'} disabled={gonderilen !== null}>
                  Yine de git
                </Button>
                <Button variant="primary" onClick={() => void bas('yapiliyor')} loading={gonderilen === 'yapiliyor'} disabled={gonderilen !== null}>
                  Bu sayfada kal
                </Button>
              </>
            ) : (
              <>
                <Button onClick={() => void bas('yapiliyor')} loading={gonderilen === 'yapiliyor'} disabled={gonderilen !== null}>
                  Yapılıyor
                </Button>
                <Button variant="primary" onClick={simdiYukle} loading={gonderilen === 'simdi_yukle'} disabled={gonderilen !== null}>
                  Şimdi yükle
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </dialog>
  )
}
