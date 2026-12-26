'use client'

import Link from 'next/link'
import { useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import { ChevronDown, Download, FileSpreadsheet, ListChecks } from 'lucide-react'
import FirmaSecici from '@/components/yonetim/FirmaSecici'
import Badge from '@/components/ui/Badge'
import Button from '@/components/ui/Button'
import Card, { CardTitle } from '@/components/ui/Card'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { Field, Select, Textarea } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'
import { aramayaHazirla } from '@/lib/firmaArama'
import { useYenile } from '@/lib/gezinme/yenile'
import { useKaydedilmemis } from '@/lib/gunluk/mesgul'
import { metniIndir } from '@/lib/indir'
import { postJson } from '@/lib/istek'
import { tekrarTikKorumasi } from '@/lib/tekrarTik'
import { OKUNAMADI, dosyaOku } from '@/lib/sorumlu/dosya'
import {
  BOS_SECIMLER,
  SATIR_DURUMLARI,
  atanabilir,
  eslestirmeKayitlari,
  firmaDizini,
  onizle,
  sorumluBul,
  sorumluYazisi,
  uzerineAnahtari,
  type Atama,
  type Firma,
  type Hesap,
  type OnizlemeSatiri,
  type SatirDurumu,
  type Secimler,
} from '@/lib/sorumlu/eslestir'
import { sayfaIzgarasi, varsayilanSayfa, type HamSayfa } from '@/lib/sorumlu/kitap'
import { EN_COK_SATIR, satirlariAyir, sutunlariBul, yapistirilaniOku, type Sutunlar } from '@/lib/sorumlu/liste'
import { kodAnahtari } from '@/lib/sorumlu/metin'
import { BOS_TAKMA_ADLAR, takmaAdOku, takmaAdYaz, type TakmaAdDosyasi } from '@/lib/sorumlu/takmaAd'
import {
  DURUM_YAZISI,
  SECIM_YAZISI,
  YOKSAYMA_YAZISI,
  YOL_YAZISI,
  atlananSayfaIletisi,
  benzerlerYazisi,
  hesapKisaAdi,
  kontrolYazisi,
  okumaOzeti,
  sorumluAciklamasi,
  sutunHarfi,
  takmaAdOzeti,
} from '@/lib/sorumlu/yazilar'

// "Listeden toplu ata": iki sütunlu liste (firma · sorumlu) yapıştırılır ya da Excel dosyası seçilir;
// önizleme görülmeden hiçbir şey yazılmaz. Dosya TARAYICIDA okunur, sunucuya yalnız onaylanan
// atamalar gider (yazma kilitli önizleme yayınında da önizleme çalışır, yalnız atama kapalıdır).
// Kurallar src/lib/sorumlu/ altındadır; burada yalnız kullanıcının kararları tutulur ve çizilir.

/** Bir istekte en çok bu kadar firma (uç ve veritabanı da aynı sınırı uygular) */
const EN_COK_ATAMA = 1000

interface AcikDosya {
  ad: string
  sayfalar: HamSayfa[]
  /** satır sınırını aştığı için okunmayan sayfalar */
  atlanan: string[]
}

const eklenmis = (kume: ReadonlySet<string>, deger: string, var_: boolean): Set<string> => {
  const yeni = new Set(kume)
  if (var_) yeni.add(deger)
  else yeni.delete(deger)
  return yeni
}

/** Önizlemenin bir bölümü; satır yoksa hiç çizilmez */
function Bolum({ baslik, aciklama, sayi, acik = true, children }: { baslik: string; aciklama?: ReactNode; sayi: number; acik?: boolean; children: ReactNode }) {
  if (sayi === 0) return null
  return (
    <details open={acik} className="group rounded-xl ring-1 ring-slate-200">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl bg-slate-50 px-4 py-2.5 text-sm font-semibold text-slate-800 [&::-webkit-details-marker]:hidden">
        <ChevronDown className="h-4 w-4 shrink-0 -rotate-90 text-slate-400 transition-transform group-open:rotate-0" aria-hidden="true" />
        {baslik}
        <span className="text-xs font-medium text-slate-500">{sayi}</span>
      </summary>
      {aciklama && <div className="px-4 pt-3 text-xs text-slate-500">{aciklama}</div>}
      <div className="px-4 py-3 sm:max-h-[28rem] sm:overflow-auto">{children}</div>
    </details>
  )
}

/** Kaynakta yazan: satır numarası, firma ve sorumlu — kullanıcının kendi listesindeki yazımla */
function Kaynak({ s }: { s: OnizlemeSatiri }) {
  return (
    <div className="min-w-0 text-sm">
      <span className="mr-2 text-xs text-slate-400 tabular-nums">{s.kaynak.satirNo}.</span>
      <span className="font-medium break-words text-slate-900">{s.kaynak.firma}</span>
      <span className="text-slate-500"> · {s.kaynak.sorumlu || 'sorumlu yazılmamış'}</span>
    </div>
  )
}

export default function ListedenAta({ firmalar, hesaplar, yazmaKapali }: { firmalar: Firma[]; hesaplar: Hesap[]; yazmaKapali: boolean }) {
  const yenile = useYenile()
  const toast = useToast()
  const [acik, setAcik] = useState(false)
  const [kaynak, setKaynak] = useState<'yapistir' | 'dosya'>('yapistir')
  const [metin, setMetin] = useState('')
  const [dosya, setDosya] = useState<AcikDosya | null>(null)
  const [dosyaHatasi, setDosyaHatasi] = useState<string | null>(null)
  const [okunuyor, setOkunuyor] = useState(false)
  const [sayfaAdi, setSayfaAdi] = useState('')
  const [elleSutun, setElleSutun] = useState<{ firma: number; sorumlu: number } | null>(null)
  const [takma, setTakma] = useState<TakmaAdDosyasi | null>(null)
  const [takmaHatasi, setTakmaHatasi] = useState<string | null>(null)
  const [secimler, setSecimler] = useState<Secimler>(BOS_SECIMLER)
  const [degistirilen, setDegistirilen] = useState<string | null>(null)
  /** onay penceresi: açıldığı ANDAKİ atamalar; pencerede görünen neyse o gönderilir */
  const [onay, setOnay] = useState<Atama[] | null>(null)
  const [mesgul, setMesgul] = useState(false)
  const [sonuc, setSonuc] = useState<{ degisen: number; ayni: number } | null>(null)
  const sonOkuma = useRef(0)
  const [tekrarTik] = useState(tekrarTikKorumasi)
  useKaydedilmemis((dosya !== null || metin.trim() !== '') && sonuc === null)

  const dizin = useMemo(() => firmaDizini(firmalar), [firmalar])
  const aranabilir = useMemo(() => aramayaHazirla(firmalar.map((f) => ({ id: f.id, kod: f.kod, ad: f.ad, sehir: null }))), [firmalar])
  const hedefler = useMemo(() => hesaplar.filter(atanabilir), [hesaplar])

  const sayfa = dosya?.sayfalar.find((s) => s.ad === sayfaAdi) ?? null
  const yapistirilan = useMemo(() => yapistirilaniOku(metin), [metin])
  const cokUzun = kaynak === 'yapistir' && yapistirilan.length > EN_COK_SATIR
  const izgara = useMemo(() => (kaynak === 'yapistir' ? (cokUzun ? [] : yapistirilan) : sayfa ? sayfaIzgarasi(sayfa) : []), [kaynak, yapistirilan, cokUzun, sayfa])
  const bulunan = useMemo(() => sutunlariBul(izgara, (m) => sorumluBul(m, hesaplar).tur === 'bulundu'), [izgara, hesaplar])
  const sutunlar: Sutunlar | null = elleSutun ? { baslik: bulunan?.baslik ?? -1, ...elleSutun } : bulunan
  const { baslik = -1, firma: firmaSutunu = -1, sorumlu: sorumluSutunu = -1 } = sutunlar ?? {}
  const liste = useMemo(
    () => (firmaSutunu < 0 ? null : satirlariAyir(izgara, { baslik, firma: firmaSutunu, sorumlu: sorumluSutunu })),
    [izgara, baslik, firmaSutunu, sorumluSutunu],
  )
  const o = useMemo(() => (liste ? onizle(liste.satirlar, dizin, hesaplar, takma?.adlar ?? BOS_TAKMA_ADLAR, secimler) : null), [liste, dizin, hesaplar, takma, secimler])

  /** Liste değişti: ada bağlı seçimler kalır, bu listeye özgü onaylar sıfırlanır */
  function listeDegisti() {
    setOnay(null)
    setSecimler((s) => ({ ...s, celiski: {}, uzerineYaz: new Set(), kisaAdOnayi: new Set() }))
    setElleSutun(null)
    setDegistirilen(null)
    setSonuc(null)
  }

  async function dosyaSecildi(e: ChangeEvent<HTMLInputElement>) {
    const secilen = e.target.files?.[0]
    e.target.value = '' // aynı dosya yeniden seçilebilsin (Excel'de düzeltip kaydettikten sonra)
    if (!secilen) return
    const sira = ++sonOkuma.current
    setOkunuyor(true)
    setDosyaHatasi(null)
    // arrayBuffer: dosya seçildikten sonra taşındı ya da değiştiyse tarayıcı okumayı reddeder
    const veri = await secilen.arrayBuffer().catch(() => null)
    const r = veri ? await dosyaOku(veri) : ({ ok: false, ileti: OKUNAMADI } as const)
    if (sira !== sonOkuma.current) return // bu arada başka dosya seçildi
    setOkunuyor(false)
    listeDegisti()
    if (!r.ok) {
      setDosya(null)
      setDosyaHatasi(r.ileti)
      return
    }
    setDosya({ ad: secilen.name, sayfalar: r.sayfalar, atlanan: r.atlanan })
    setSayfaAdi(varsayilanSayfa(r.sayfalar, r.atlanan)?.ad ?? '')
  }

  async function takmaSecildi(e: ChangeEvent<HTMLInputElement>) {
    const secilen = e.target.files?.[0]
    e.target.value = ''
    if (!secilen) return
    const r = takmaAdOku(await secilen.text().catch(() => ''))
    setOnay(null) // eşleşmeler değişti: onay penceresi açıksa eski listeyi gösteriyordur
    setTakma(r.ok ? r : null)
    setTakmaHatasi(r.ok ? null : r.ileti)
  }

  const firmaSec = (satir: string, firmId: string) => {
    setSecimler((s) => ({ ...s, firma: { ...s.firma, [satir]: firmId } }))
    setDegistirilen(null)
  }
  const firmaSecimiGeriAl = (satir: string) =>
    setSecimler((s) => {
      const firma = { ...s.firma }
      delete firma[satir]
      return { ...s, firma }
    })
  /** Çelişen satırlarda geçerli sorumlu; null: seçim geri alınır, yeniden sorulur */
  const celiskiSec = (firmId: string, email: string | null) =>
    setSecimler((s) => {
      const celiski = { ...s.celiski }
      if (email) celiski[firmId] = email
      else delete celiski[firmId]
      return { ...s, celiski }
    })
  const cikar = (satir: string, cikarilsin: boolean) => setSecimler((s) => ({ ...s, cikarilan: eklenmis(s.cikarilan, satir, cikarilsin) }))
  const hesapSec = (anahtar: string, email: string) =>
    setSecimler((s) => {
      const sorumlu = { ...s.sorumlu }
      if (email) sorumlu[anahtar] = email
      else delete sorumlu[anahtar]
      return { ...s, sorumlu }
    })

  const satirlari = (...durumlar: SatirDurumu[]) => o?.satirlar.filter((s) => durumlar.includes(s.durum)) ?? []

  // Listedeki farklı sorumlu adları: her ad için hesap BİR kez seçilir
  const adlar = useMemo(() => {
    const m = new Map<string, { anahtar: string; yazi: string; sorumlu: OnizlemeSatiri['sorumlu']; adet: number }>()
    for (const s of o?.satirlar ?? []) {
      const anahtar = sorumluYazisi(s.kaynak.sorumlu)
      if (!anahtar) continue
      const v = m.get(anahtar)
      if (v) v.adet++
      else m.set(anahtar, { anahtar, yazi: s.kaynak.sorumlu, sorumlu: s.sorumlu, adet: 1 })
    }
    return [...m.values()].sort((a, b) => b.adet - a.adet)
  }, [o])

  const atamalar = o?.atamalar ?? []
  const kisiBasina = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of onay ?? []) m.set(a.email, (m.get(a.email) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [onay])
  const degisecek = (onay ?? []).filter((a) => a.eski !== null).length

  async function ata() {
    setMesgul(true)
    const r = await postJson<{ degisen: number; ayni: number }>('/api/admin/sorumlu/toplu', { atamalar: onay })
    setMesgul(false)
    setOnay(null)
    if (!r.ok) {
      toast(r.error, 'hata')
      if (r.status === 409) yenile()
      return
    }
    setSonuc({ degisen: r.data.degisen, ayni: r.data.ayni })
    toast(`${r.data.degisen} firmaya sorumlu atandı.`)
    yenile()
  }

  /** Eşleşen adlar → firma_eslestirme.json (bir sonraki listede sorulmasın diye); sunucuya gitmez */
  const eslestirmeyiIndir = () =>
    metniIndir(takmaAdYaz(eslestirmeKayitlari(o?.satirlar ?? [], secimler), takma?.ham), 'firma_eslestirme.json', 'application/json')

  const sutunSecenekleri = Array.from({ length: Math.max(0, ...izgara.map((s) => s.length)) }, (_, i) => i)
    .map((i) => ({ i, ornek: (izgara[Math.max(baslik, 0)]?.[i] || izgara.find((s) => s[i])?.[i]) ?? '' }))
    .filter((s) => s.ornek)
  const sutunSec = (alan: 'firma' | 'sorumlu', i: number) => {
    const simdiki = { firma: firmaSutunu, sorumlu: sorumluSutunu }
    const oteki = alan === 'firma' ? 'sorumlu' : 'firma'
    listeDegisti()
    // aynı sütun iki işe seçilemez: öteki, boşalan sütuna geçer
    setElleSutun(simdiki[oteki] === i ? { firma: simdiki.sorumlu, sorumlu: simdiki.firma } : { ...simdiki, [alan]: i })
  }

  const firmaYeri = (s: OnizlemeSatiri, adaylar: readonly Firma[]) => (
    <FirmaSecici etiket={s.kaynak.firma} adaylar={adaylar.map((f) => f.id)} firmalar={aranabilir} onSec={(id) => firmaSec(s.anahtar, id)} />
  )
  const cikarDugmesi = (s: OnizlemeSatiri) => (
    <button type="button" onClick={() => cikar(s.anahtar, true)} className="text-xs font-medium text-slate-500 underline hover:text-slate-800">
      Listeden çıkar
    </button>
  )
  const celiskiGeriAl = (s: OnizlemeSatiri) => {
    const firmId = s.firma.tur === 'bulundu' ? s.firma.firma.id : ''
    if (!secimler.celiski[firmId]) return null
    return (
      <button type="button" onClick={() => celiskiSec(firmId, null)} className="text-xs font-medium text-slate-500 underline hover:text-slate-800">
        Sorumlu seçimini geri al
      </button>
    )
  }
  /** Firması belli satır: kaynak → bulunan firma, nasıl bulunduğu ve düzeltme düğmeleri */
  const eslesenSatir = (s: OnizlemeSatiri, ek?: ReactNode) => {
    if (s.firma.tur !== 'bulundu') return null
    const { firma, yol, benzerler } = s.firma
    const anahtar = s.anahtar
    const benzer = benzerlerYazisi(benzerler)
    return (
      <li key={s.kaynak.satirNo} className="py-2">
        <div className="grid grid-cols-1 items-start gap-x-4 gap-y-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
          <Kaynak s={s} />
          <div className="min-w-0 text-sm">
            <span className="font-semibold text-slate-900">{firma.kod}</span> <span className="break-words text-slate-600">{firma.ad}</span>{' '}
            <Badge tone={yol === 'kisa_ad' ? 'amber' : 'gray'}>{YOL_YAZISI[yol]}</Badge>
            {benzer && <p className="mt-0.5 text-xs text-amber-800">{benzer}</p>}
            {ek}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {celiskiGeriAl(s)}
            {yol === 'elle' ? (
              <button type="button" onClick={() => firmaSecimiGeriAl(anahtar)} className="text-xs font-medium text-slate-500 underline hover:text-slate-800">
                Seçimi geri al
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setDegistirilen(degistirilen === anahtar ? null : anahtar)}
                aria-expanded={degistirilen === anahtar}
                className="text-xs font-medium text-slate-500 underline hover:text-slate-800"
              >
                Firmayı değiştir
              </button>
            )}
            {cikarDugmesi(s)}
          </div>
        </div>
        {degistirilen === anahtar && <div className="mt-2 sm:max-w-md">{firmaYeri(s, benzerler)}</div>}
      </li>
    )
  }
  /** Atama çıkarmayan satırın durumu ("Zaten atanmış", "Yinelenen", "Hesap yok" …) */
  const durumEtiketi = (s: OnizlemeSatiri) => <Badge title={DURUM_YAZISI[s.durum].aciklama}>{DURUM_YAZISI[s.durum].ad}</Badge>

  // Kısa ad önerisi, sonucu ne olursa olsun bakılacak yerde durur: "zaten atanmış" ya da "yinelenen"
  // çıktıysa bile tahmin yanlış olabilir, asıl firma sorumlusuz kalırdı
  const kisaAdlilar = satirlari('atanacak', 'zaten', 'yinelenen').filter((s) => s.kisaAddan)
  const kesinler = satirlari('atanacak').filter((s) => !s.kisaAddan)
  const degismeyenler = satirlari('zaten', 'yinelenen', 'cikarildi').filter((s) => !s.kisaAddan || s.durum === 'cikarildi')
  const celisenFirmalar = [...new Map(satirlari('celiski').flatMap((s) => (s.firma.tur === 'bulundu' ? [[s.firma.firma.id, s.firma.firma] as const] : []))).values()]

  return (
    <Card padded={false}>
      <div className={'px-5 py-4 ' + (acik ? 'border-b border-slate-100' : '')}>
        <CardTitle
          icon={<ListChecks className="h-4 w-4" />}
          sub="Firma ve sorumlu yazan bir listeyi yapıştırın ya da Excel dosyanızı seçin; önce önizleme gelir, siz onaylamadan hiçbir şey değişmez."
          action={
            <Button size="sm" onClick={() => setAcik(!acik)} aria-expanded={acik} aria-controls="listeden-ata">
              {acik ? 'Kapat' : 'Listeden ata'}
            </Button>
          }
        >
          Listeden toplu ata
        </CardTitle>
      </div>

      <div id="listeden-ata" data-kendi-bildirir="" hidden={!acik} className="space-y-6 px-5 py-5">
        <section aria-labelledby="la-kaynak" className="space-y-3">
          <h3 id="la-kaynak" className="text-sm font-semibold text-slate-900">
            1. Liste
          </h3>
          <div role="group" aria-label="Liste nereden" className="flex flex-wrap gap-2">
            {(['yapistir', 'dosya'] as const).map((k) => (
              <Button
                key={k}
                size="sm"
                variant={kaynak === k ? 'primary' : 'secondary'}
                aria-pressed={kaynak === k}
                onClick={() => {
                  if (k === kaynak) return
                  setKaynak(k)
                  listeDegisti()
                }}
              >
                {k === 'yapistir' ? 'Yapıştır' : 'Excel dosyası'}
              </Button>
            ))}
          </div>

          {kaynak === 'yapistir' ? (
            <Field
              label="Firma ve sorumlu"
              htmlFor="la-metin"
              error={cokUzun ? `Listede ${EN_COK_SATIR.toLocaleString('tr-TR')} satırdan çok veri var; yalnız firma ve sorumlu sütunlarını kopyaladığınızdan emin olun.` : null}
              hint="Excel'de iki sütunu seçip kopyalayın, buraya yapıştırın. Firma adı ya da kodu olabilir; sütunların sırası fark etmez."
            >
              <Textarea
                id="la-metin"
                rows={6}
                value={metin}
                onChange={(e) => {
                  setMetin(e.target.value)
                  listeDegisti()
                }}
                placeholder={'34 K01\tALİ\nÖRNEK YAPI\tAYŞE'}
                spellCheck={false}
                className="font-mono text-xs"
              />
            </Field>
          ) : (
            <Field
              label="Excel dosyası (.xlsx, .xlsm)"
              htmlFor="la-dosya"
              error={dosyaHatasi}
              hint="Borç tablonuzu olduğu gibi seçebilirsiniz. Dosya bilgisayarınızda okunur, sunucuya gönderilmez; makrolar çalışmaz."
            >
              <input
                id="la-dosya"
                type="file"
                accept=".xlsx,.xlsm"
                onChange={dosyaSecildi}
                className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
              />
            </Field>
          )}
          {kaynak === 'dosya' && okunuyor && <p className="text-xs text-slate-500">Dosya okunuyor…</p>}
          {kaynak === 'dosya' && dosya && (
            <p className="flex items-center gap-2 text-sm text-slate-700">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              {dosya.ad}
            </p>
          )}
          {kaynak === 'dosya' && dosya && dosya.atlanan.length > 0 && <p className="text-sm text-amber-800">{atlananSayfaIletisi(dosya.atlanan)}</p>}

          {(izgara.length > 0 || (kaynak === 'dosya' && dosya)) && (
            <div className="flex flex-wrap items-end gap-3">
              {kaynak === 'dosya' && dosya && (
                <Field label="Sayfa" htmlFor="la-sayfa">
                  <Select
                    id="la-sayfa"
                    boyut="sm"
                    tam={false}
                    value={sayfaAdi}
                    onChange={(e) => {
                      setSayfaAdi(e.target.value)
                      listeDegisti()
                    }}
                  >
                    {!sayfa && <option value="">Sayfa seçin…</option>}
                    {dosya.sayfalar.map((s) => (
                      <option key={s.ad} value={s.ad}>
                        {s.ad + (s.gizli ? ' (gizli)' : '')}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {sutunlar &&
                (['firma', 'sorumlu'] as const).map((alan) => (
                  <Field key={alan} label={alan === 'firma' ? 'Firma sütunu' : 'Sorumlu sütunu'} htmlFor={`la-${alan}`}>
                    <Select id={`la-${alan}`} boyut="sm" tam={false} value={sutunlar[alan]} onChange={(e) => sutunSec(alan, Number(e.target.value))} className="max-w-[14rem]">
                      {sutunSecenekleri.map((s) => (
                        <option key={s.i} value={s.i}>
                          {`${sutunHarfi(s.i)} · ${s.ornek.slice(0, 30)}`}
                        </option>
                      ))}
                    </Select>
                  </Field>
                ))}
            </div>
          )}
          {izgara.length > 0 && !sutunlar && <p className="text-sm text-amber-800">Listede iki dolu sütun bulunamadı: bir sütunda firma, ötekinde sorumlu olmalı.</p>}

          <details className="text-sm">
            <summary className="cursor-pointer text-xs font-semibold text-slate-600">Eşleştirme dosyam var (firma_eslestirme.json)</summary>
            <div className="mt-2">
              <Field
                label="Eşleştirme dosyası"
                htmlFor="la-takma"
                error={takmaHatasi}
                hint={
                  takma
                    ? takmaAdOzeti(takma, (kod) => dizin.kod.has(kodAnahtari(kod)))
                    : 'Kısa adların hangi cari koduna ait olduğunu söyler; bu adlar yeniden sorulmaz. Sunucuya gönderilmez.'
                }
              >
                <input
                  id="la-takma"
                  type="file"
                  accept=".json"
                  onChange={takmaSecildi}
                  className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
                />
              </Field>
            </div>
          </details>
        </section>

        {liste && o && (
          <section
            aria-labelledby="la-onizleme"
            className="space-y-3"
            onClickCapture={(e) => {
              if (!tekrarTik(e.nativeEvent)) return
              e.preventDefault()
              e.stopPropagation()
            }}
          >
            <h3 id="la-onizleme" className="text-sm font-semibold text-slate-900">
              2. Önizleme
            </h3>
            <p className="text-xs text-slate-500">{okumaOzeti(liste)}</p>
            <ul className="flex flex-wrap gap-2" aria-label="Satırların durumu">
              {SATIR_DURUMLARI.filter((d) => o.sayilar[d] > 0).map((d) => (
                <li key={d}>
                  <Badge tone={d === 'atanacak' ? 'green' : d === 'zaten' || d === 'yinelenen' || d === 'cikarildi' || d === 'sorumlu_bos' ? 'gray' : 'amber'} title={DURUM_YAZISI[d].aciklama}>
                    {DURUM_YAZISI[d].ad}: {o.sayilar[d]}
                  </Badge>
                </li>
              ))}
            </ul>

            <Bolum baslik="Sorumlular" sayi={adlar.length} aciklama="Listede yazan her ad için bir pazarlamacı hesabı. Kesin bulunanlar seçili gelir; değiştirebilirsiniz.">
              <ul className="divide-y divide-slate-100">
                {adlar.map((a) => (
                  <li key={a.anahtar} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-sm">
                    <span className="min-w-32 font-medium text-slate-900">
                      {a.yazi} <span className="text-xs font-normal text-slate-500">{a.adet} satır</span>
                    </span>
                    <Select
                      boyut="xs"
                      tam={false}
                      aria-label={`${a.yazi} hangi hesap`}
                      value={a.sorumlu.tur === 'bulundu' ? a.sorumlu.hesap.email : ''}
                      onChange={(e) => hesapSec(a.anahtar, e.target.value)}
                      className="max-w-full"
                    >
                      <option value="">Hesap seçin…</option>
                      {hedefler.map((h) => (
                        <option key={h.email} value={h.email}>
                          {(h.ad ?? hesapKisaAdi(h.email)) + ' — ' + h.email}
                        </option>
                      ))}
                    </Select>
                    <span className="text-xs text-amber-800">{sorumluAciklamasi(a.sorumlu)}</span>
                  </li>
                ))}
              </ul>
            </Bolum>

            <Bolum baslik="Eşleşmeyen satırlar" sayi={o.sayilar.firma_yok} aciklama="Bu adlarla eşleşen firma bulunamadı. Doğru firmayı seçin; seçmezseniz satır atanmaz.">
              <ul className="divide-y divide-slate-100">
                {satirlari('firma_yok').map((s) => (
                  <li key={s.kaynak.satirNo} className="grid grid-cols-1 gap-2 py-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
                    <Kaynak s={s} />
                    {firmaYeri(s, s.firma.tur === 'yok' ? s.firma.yakin : [])}
                    <div>{cikarDugmesi(s)}</div>
                  </li>
                ))}
              </ul>
            </Bolum>

            <Bolum baslik="Firma seçin" sayi={o.sayilar.firma_secimi} aciklama="Bu adların hangi firma olduğu kesin değil; doğru firmayı seçin. Seçmezseniz satır atanmaz.">
              <ul className="divide-y divide-slate-100">
                {satirlari('firma_secimi').map((s) => (
                  <li key={s.kaynak.satirNo} className="grid grid-cols-1 gap-2 py-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]">
                    <div className="min-w-0">
                      <Kaynak s={s} />
                      {s.firma.tur === 'secim' && <p className="mt-0.5 text-xs text-amber-800">{SECIM_YAZISI[s.firma.neden]}</p>}
                    </div>
                    {firmaYeri(s, s.firma.tur === 'secim' ? s.firma.adaylar : [])}
                    <div>{cikarDugmesi(s)}</div>
                  </li>
                ))}
              </ul>
            </Bolum>

            <Bolum
              baslik="Çelişen satırlar"
              sayi={o.sayilar.celiski}
              aciklama="Aynı firma listede farklı sorumlularla geçiyor. Geçerli sorumluyu seçin; satırlardan biri aslında başka bir firmaysa “Firmayı değiştir” deyin."
            >
              <ul className="divide-y divide-slate-100">
                {celisenFirmalar.map((f) => {
                  const buFirma = satirlari('celiski').filter((s) => s.firma.tur === 'bulundu' && s.firma.firma.id === f.id)
                  const secenekler = [...new Set(buFirma.flatMap((s) => (s.sorumlu.tur === 'bulundu' ? [s.sorumlu.hesap.email] : [])))]
                  return (
                    <li key={f.id} className="py-2 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span>
                          <span className="font-semibold text-slate-900">{f.kod}</span> <span className="text-slate-600">{f.ad}</span>:
                        </span>
                        {secenekler.map((e) => (
                          <Button key={e} size="sm" onClick={() => celiskiSec(f.id, e)}>
                            {hesapKisaAdi(e)}
                          </Button>
                        ))}
                      </div>
                      <ul className="mt-1 divide-y divide-slate-100 border-l-2 border-slate-200 pl-3">{buFirma.map((s) => eslesenSatir(s))}</ul>
                    </li>
                  )
                })}
              </ul>
            </Bolum>

            <Bolum baslik="Başkasına atanmış firmalar" sayi={o.sayilar.uzerine} aciklama="Bu firmaların şu an başka sorumlusu var. Değiştirmek istediklerinizi tek tek işaretleyin.">
              <ul className="divide-y divide-slate-100">
                {satirlari('uzerine').map((s) => {
                  if (s.firma.tur !== 'bulundu' || s.sorumlu.tur !== 'bulundu') return null
                  const anahtar = uzerineAnahtari(s.firma.firma.id, s.firma.firma.sorumlu, s.sorumlu.hesap.email)
                  return eslesenSatir(
                    s,
                    <label className="mt-1 flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-blue-600"
                        checked={secimler.uzerineYaz.has(anahtar)}
                        onChange={(e) => setSecimler((x) => ({ ...x, uzerineYaz: eklenmis(x.uzerineYaz, anahtar, e.target.checked) }))}
                      />
                      Üzerine yaz: {hesapKisaAdi(s.firma.firma.sorumlu ?? '')} → <strong>{hesapKisaAdi(s.sorumlu.hesap.email)}</strong>
                    </label>,
                  )
                })}
              </ul>
            </Bolum>

            <Bolum
              baslik="Kısa addan eşleşenler"
              sayi={kisaAdlilar.length}
              acik={kisaAdlilar.some((s) => s.durum === 'atanacak')}
              aciklama="Yazılan kısa ada en çok bu firmalar uyuyor. Yazılan ad başka bir firma olabilir: satırlara bakıp alttaki kutuyu işaretleyin."
            >
              <ul className="divide-y divide-slate-100">{kisaAdlilar.map((s) => eslesenSatir(s, s.durum === 'atanacak' ? null : durumEtiketi(s)))}</ul>
            </Bolum>
            {o.kisaAdlar.length > 0 && (
              <label className="flex items-start gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-blue-600"
                  checked={o.kisaAdOnayli}
                  onChange={(e) => {
                    const gorulen = new Set(e.target.checked ? o.kisaAdlar : [])
                    setSecimler((s) => ({ ...s, kisaAdOnayi: gorulen }))
                  }}
                />
                {kontrolYazisi(o.kisaAdlar.length, satirlari('uzerine').filter((s) => s.kisaAddan).length)}
              </label>
            )}

            <Bolum baslik="Kesin eşleşenler" sayi={kesinler.length} acik={false}>
              <ul className="divide-y divide-slate-100">{kesinler.map((s) => eslesenSatir(s))}</ul>
            </Bolum>

            <Bolum
              baslik="Hesabı seçilmemiş satırlar"
              sayi={o.sayilar.sorumlu_secimi + o.sayilar.sorumlu_yok}
              acik={false}
              aciklama="Firması belli ama sorumlunun hesabı belli değil. Yukarıdaki “Sorumlular” bölümünden hesap seçince atanır."
            >
              <ul className="divide-y divide-slate-100">{satirlari('sorumlu_secimi', 'sorumlu_yok').map((s) => eslesenSatir(s, durumEtiketi(s)))}</ul>
            </Bolum>

            <Bolum baslik="Sorumlusu yazılmamış satırlar" sayi={o.sayilar.sorumlu_bos} acik={false} aciklama="Listede sorumlu hücresi boş; bu firmalara dokunulmaz.">
              <ul className="divide-y divide-slate-100">{satirlari('sorumlu_bos').map((s) => eslesenSatir(s))}</ul>
            </Bolum>

            <Bolum baslik="Değişiklik gerektirmeyen satırlar" sayi={degismeyenler.length} acik={false}>
              <ul className="divide-y divide-slate-100">
                {degismeyenler.map((s) =>
                  s.durum === 'cikarildi' ? (
                    <li key={s.kaynak.satirNo} className="flex flex-wrap items-center gap-2 py-2">
                      <Kaynak s={s} /> {durumEtiketi(s)}
                      <button type="button" onClick={() => cikar(s.anahtar, false)} className="text-xs font-medium text-blue-700 underline">
                        Geri al
                      </button>
                    </li>
                  ) : (
                    eslesenSatir(s, durumEtiketi(s))
                  ),
                )}
              </ul>
            </Bolum>

            <Bolum baslik="Okunmayan satırlar" sayi={liste.yoksayilan.length} acik={false}>
              <ul className="divide-y divide-slate-100 text-xs text-slate-600">
                {liste.yoksayilan.map((y) => (
                  <li key={y.satirNo} className="py-1.5">
                    <span className="mr-2 text-slate-400 tabular-nums">{y.satirNo}.</span>
                    {y.metin} <span className="text-slate-400">({YOKSAYMA_YAZISI[y.neden]})</span>
                  </li>
                ))}
              </ul>
            </Bolum>
          </section>
        )}

        {o && (
          <section aria-labelledby="la-atama" className="space-y-3">
            <h3 id="la-atama" className="text-sm font-semibold text-slate-900">
              3. Atama
            </h3>
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" disabled={atamalar.length === 0 || atamalar.length > EN_COK_ATAMA || yazmaKapali || mesgul || okunuyor} onClick={() => setOnay(atamalar)}>
                {atamalar.length} firmaya sorumlu ata
              </Button>
              <Button icon={<Download className="h-4 w-4" aria-hidden="true" />} onClick={eslestirmeyiIndir}>
                Eşleştirmeyi indir
              </Button>
            </div>
            {yazmaKapali && <p className="text-sm text-amber-800">Bu adres önizleme içindir: liste ve eşleşmeler denenebilir, atama yapılamaz.</p>}
            {atamalar.length > EN_COK_ATAMA && <p className="text-sm text-amber-800">Bir seferde en çok {EN_COK_ATAMA.toLocaleString('tr-TR')} firma atanabilir; listeyi bölün.</p>}
            {sonuc && (
              <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
                {sonuc.degisen} firmaya sorumlu atandı{sonuc.ayni > 0 ? `; ${sonuc.ayni} firmanın sorumlusu zaten aynıydı` : ''}.{' '}
                <Link href="/yonetim/denetim?islem=SORUMLU_ATAMA" className="font-semibold underline">
                  Denetim kaydında gör
                </Link>
              </p>
            )}
          </section>
        )}
      </div>

      <ConfirmDialog acik={onay !== null} baslik={`${onay?.length ?? 0} firmaya sorumlu atansın mı?`} onayMetni="Sorumluları ata" mesgul={mesgul} onOnay={ata} onVazgec={() => setOnay(null)}>
        <ul className="space-y-0.5">
          {kisiBasina.map(([email, n]) => (
            <li key={email}>
              <strong className="text-slate-900">{hesapKisaAdi(email)}</strong>: {n} firma
            </li>
          ))}
        </ul>
        {degisecek > 0 && <p className="text-amber-800">{degisecek} firmanın şimdiki sorumlusu değişecek.</p>}
        {onay && liste && liste.satirlar.length > onay.length && <p>Listedeki {liste.satirlar.length - onay.length} satır atanmayacak.</p>}
        <p>Pazarlamacılar bu firmaları hemen görmeye başlar. Her firma için denetim kaydı tutulur.</p>
      </ConfirmDialog>
    </Card>
  )
}
