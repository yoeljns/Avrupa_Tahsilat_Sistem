'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { BellRing, CalendarClock, MailCheck, Plus, Send, X } from 'lucide-react'
import { UYARI_DENE, type UyariDenemesi } from '@/components/IrsaliyeUyarisi'
import Badge from '@/components/ui/Badge'
import Button from '@/components/ui/Button'
import Card, { CardTitle } from '@/components/ui/Card'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { Field, Input, Textarea } from '@/components/ui/Field'
import { useToast } from '@/components/ui/Toast'
import { useYenile } from '@/lib/gezinme/yenile'
import { GUN_ADLARI } from '@/lib/gunluk/dilim'
import { useKaydedilmemis } from '@/lib/gunluk/mesgul'
import { postJson } from '@/lib/istek'
import { EN_COK_SAAT, ayariForma, duzenYazisi, formDegisti, formuAyara, yabanciAdresler, type AliciAdayi, type AyarFormu, type YedekAyari } from '@/lib/yedek/yonetim'

// Yönetim → "Yedek ve hatırlatmalar" ayar formu (yalnız yönetici). Kurallar src/lib/yedek/yonetim.ts
// dosyasındadır; kaydetme tek istektir ve ekranın gördüğü ayar bu arada değiştiyse sunucu yazmaz.

const ROLLER = [
  { rol: 'tahsilat_yoneticisi', ad: 'Tahsilat yöneticileri' },
  { rol: 'yonetici', ad: 'Yöneticiler' },
]
/** Kayıttan sonra sayfanın yeni hali bu sürede gelmezse form yeniden açılır */
const YENILEME_SINIRI_MS = 10_000
/** "Saat ekle" düğmesinin önerdiği saatler */
const ONERILEN_SAATLER = ['09:00', '12:00', '15:00', '18:30', '21:00']

const eklenmis = <T,>(dizi: readonly T[], deger: T, var_: boolean): T[] => (var_ ? [...dizi.filter((x) => x !== deger), deger] : dizi.filter((x) => x !== deger))

function Isaretli({ secili, onDegis, children, kapali }: { secili: boolean; onDegis: (secili: boolean) => void; children: ReactNode; kapali?: boolean }) {
  return (
    <label className="flex items-start gap-2 text-sm text-slate-700">
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600" checked={secili} disabled={kapali} onChange={(e) => onDegis(e.target.checked)} />
      <span className="min-w-0">{children}</span>
    </label>
  )
}

interface Props {
  ayar: YedekAyari
  kisiler: AliciAdayi[]
  /** etkin hesapların e-posta alan adları */
  alanAdlari: string[]
  sonYukleme: UyariDenemesi['sonYukleme']
  epostaKurulu: boolean
  yazmaKapali: boolean
}

export default function YedekAyarlari({ ayar, kisiler, alanAdlari, sonYukleme, epostaKurulu, yazmaKapali }: Props) {
  const yenile = useYenile()
  const toast = useToast()
  const kayitli = useMemo(() => ayariForma(ayar, kisiler), [ayar, kisiler])
  const [form, setForm] = useState<AyarFormu>(kayitli)
  const [mesgul, setMesgul] = useState<'kayit' | 'yedek' | null>(null)
  /** kaydetmeden önce sorulan, şirket hesaplarının alan adından olmayan yeni alıcılar */
  const [sorulan, setSorulan] = useState<string[] | null>(null)

  const { ayar: yeni, hatalar } = formuAyara(form)
  const degisti = formDegisti(form, kayitli)
  const hatali = Object.keys(hatalar).length > 0
  useKaydedilmemis(degisti)

  const yaz = (yama: Partial<AyarFormu>) => setForm((f) => ({ ...f, ...yama }))
  const saatYaz = (sira: number, saat: string) => yaz({ saatler: form.saatler.map((s, i) => (i === sira ? saat : s)) })

  async function kaydet() {
    setMesgul('kayit')
    const r = await postJson<{ degisen: string[] }>('/api/admin/gunluk-ayar', { ...yeni, beklenen: ayar.updated_at })
    setSorulan(null)
    toast(r.ok ? 'Ayarlar kaydedildi.' : r.error, r.ok ? 'basari' : 'hata')
    // 409: ayarı bu sırada başkası değiştirdi; güncel hali ekrana gelsin
    const yeniHaliGelecek = r.ok ? r.data.degisen.length > 0 : r.status === 409
    if (!yeniHaliGelecek) return setMesgul(null)
    yenile()
    // Yeni hal gelince form baştan kurulur (page.tsx → key). O ana kadar kilitli kalır: arada yapılan
    // değişiklik sessizce silinirdi.
    setTimeout(() => setMesgul(null), YENILEME_SINIRI_MS)
  }

  function kaydetIste() {
    const yabanci = yabanciAdresler(
      yeni.alicilar.filter((a) => !ayar.alicilar.includes(a)),
      alanAdlari,
    )
    if (yabanci.length > 0) setSorulan(yabanci)
    else void kaydet()
  }

  async function yedekGonder() {
    setMesgul('yedek')
    const r = await postJson<{ durum: 'gonderildi' | 'saklandi' | 'hata'; aliciSayisi: number; hata: string | null }>('/api/admin/yedek', {})
    setMesgul(null)
    if (!r.ok) toast(r.error, 'hata')
    else if (r.data.durum === 'gonderildi') toast(`Yedek alındı ve ${r.data.aliciSayisi} alıcıya gönderildi.`)
    else if (r.data.durum === 'saklandi') toast('Yedek alındı ve sunucuda saklandı; e-posta gönderilmedi.', 'bilgi')
    else toast(`Yedek tamamlanamadı: ${r.data.hata ?? 'bilinmeyen neden'}`, 'hata')
    yenile()
  }

  function uyariyiDene() {
    const deneme: UyariDenemesi = { sonYukleme, beklemeDk: hatalar.bekleme ? ayar.bekleme_dk : yeni.bekleme_dk, ses: form.ses }
    window.dispatchEvent(new CustomEvent(UYARI_DENE, { detail: deneme }))
  }

  const eklenecekSaat = ONERILEN_SAATLER.find((s) => !form.saatler.includes(s)) ?? ''

  return (
    <fieldset data-kendi-bildirir="" disabled={mesgul === 'kayit'} className="min-w-0 space-y-6">
      <Card>
        <CardTitle icon={<CalendarClock className="h-4 w-4" />} sub="Yedek bu saatlerde alınır; irsaliye uyarısı da bu saatlerde açılır. Türkiye saatidir.">
          Saatler ve günler
        </CardTitle>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          {form.saatler.map((s, i) => (
            <span key={i} className="inline-flex items-center gap-1">
              <Input type="time" tam={false} boyut="sm" value={s} onChange={(e) => saatYaz(i, e.target.value)} aria-label={`${i + 1}. saat`} />
              {form.saatler.length > 1 && (
                <Button size="sm" variant="ghost" onClick={() => yaz({ saatler: form.saatler.filter((_, x) => x !== i) })} aria-label={`${s || `${i + 1}. saat`}: kaldır`} title="Bu saati kaldır">
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}
            </span>
          ))}
          {form.saatler.length < EN_COK_SAAT && (
            <Button size="sm" icon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />} onClick={() => yaz({ saatler: [...form.saatler, eklenecekSaat] })}>
              Saat ekle
            </Button>
          )}
        </div>
        {hatalar.saatler && <p className="mt-2 text-xs text-red-600">{hatalar.saatler}</p>}
        <fieldset className="mt-4">
          <legend className="text-xs font-semibold text-slate-600">Günler</legend>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
            {GUN_ADLARI.map((ad, i) => (
              <Isaretli key={ad} secili={form.gunler.includes(i + 1)} onDegis={(v) => yaz({ gunler: eklenmis(form.gunler, i + 1, v) })}>
                {ad}
              </Isaretli>
            ))}
          </div>
        </fieldset>
        {hatalar.gunler && <p className="mt-2 text-xs text-red-600">{hatalar.gunler}</p>}
        {!hatalar.saatler && !hatalar.gunler && (
          <p className="mt-4 text-xs text-slate-500">
            Seçilen düzen: <strong className="font-semibold text-slate-700">{duzenYazisi(yeni)}</strong>
          </p>
        )}
      </Card>

      <Card>
        <CardTitle
          icon={<MailCheck className="h-4 w-4" />}
          sub="E-postaya üç Excel dosyası eklenir: gelen ödemeler, vadeli bakiyeler ve bütün kayıtlar. Yedek irsaliye yüklemesini beklemez."
        >
          Yedek e-postasının alıcıları
        </CardTitle>
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Yedek <strong>bütün firmaların</strong> borç ve ödeme kayıtlarını içerir. Yalnız bunları görmesi gereken kişileri seçin.
        </p>
        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
          <fieldset className="min-w-0">
            <legend className="text-xs font-semibold text-slate-600">Yönetici ve tahsilat yöneticisi hesapları</legend>
            <div className="mt-2 space-y-2">
              {kisiler.map((k) => (
                <Isaretli key={k.eposta} secili={form.secilenHesaplar.includes(k.eposta)} onDegis={(v) => yaz({ secilenHesaplar: eklenmis(form.secilenHesaplar, k.eposta, v) })}>
                  <span className="font-medium text-slate-900">{k.ad}</span> {k.rol === 'yonetici' && <Badge tone="violet">Yönetici</Badge>}
                  {k.ad !== k.eposta && <span className="block text-xs break-all text-slate-500">{k.eposta}</span>}
                </Isaretli>
              ))}
            </div>
          </fieldset>
          <Field label="Başka adresler" htmlFor="yedek-diger" hint="Hesabı olmayan alıcılar. Her satıra bir adres; virgülle de ayırabilirsiniz." error={hatalar.alicilar}>
            <Textarea
              id="yedek-diger"
              boyut="sm"
              rows={4}
              value={form.digerAdresler}
              onChange={(e) => yaz({ digerAdresler: e.target.value })}
              placeholder="ornek@avrupagroup.com"
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <Button icon={<Send className="h-4 w-4" aria-hidden="true" />} loading={mesgul === 'yedek'} disabled={mesgul !== null || degisti || yazmaKapali} onClick={yedekGonder}>
            {mesgul === 'yedek' ? 'Yedek alınıyor…' : 'Şimdi yedek gönder'}
          </Button>
          <p className="min-w-0 flex-1 text-xs text-slate-500">
            {degisti
              ? 'Önce değişiklikleri kaydedin: yedek, kayıtlı alıcılara gider.'
              : ayar.alicilar.length === 0
                ? 'Kayıtlı alıcı yok: yedek alınır, yalnız sunucuda saklanır.'
                : epostaKurulu
                  ? `Kayıtlı ${ayar.alicilar.length} alıcıya hemen gönderir; saatli yedekleri etkilemez.`
                  : 'E-posta gönderimi kurulmadı: yedek alınır, yalnız sunucuda saklanır.'}
          </p>
        </div>
      </Card>

      <Card>
        <CardTitle
          icon={<BellRing className="h-4 w-4" />}
          sub="Saati gelince, o saatten sonra irsaliye dosyası yüklenmediyse ekranı kaplayan bir pencere açılır; biri dosyayı yükleyince herkeste kapanır."
        >
          İrsaliye yükleme uyarısı
        </CardTitle>
        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
          <fieldset className="min-w-0">
            <legend className="text-xs font-semibold text-slate-600">Pencere kimin ekranında açılsın?</legend>
            <div className="mt-2 space-y-2">
              {ROLLER.map((r) => (
                <Isaretli key={r.rol} secili={form.uyariRolleri.includes(r.rol)} onDegis={(v) => yaz({ uyariRolleri: eklenmis(form.uyariRolleri, r.rol, v) })}>
                  {r.ad}
                </Isaretli>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              {form.uyariRolleri.length === 0 ? 'Kimse seçili değil: pencere hiç açılmaz. Durum Pano’daki “Günlük işler” kartında görünür.' : 'Pazarlamacılar dosya yükleyemediği için bu uyarıyı almaz.'}
            </p>
          </fieldset>
          <div className="space-y-4">
            <Field label="Kaç dakikada bir yeniden sorsun?" htmlFor="yedek-bekleme" hint="Kullanıcı pencereyi kapattıktan sonra dosya yüklenmediyse yeniden açılır." error={hatalar.bekleme}>
              <Input id="yedek-bekleme" type="number" min={1} max={240} boyut="sm" tam={false} className="w-24" value={form.beklemeDk} onChange={(e) => yaz({ beklemeDk: e.target.value })} />
            </Field>
            <Isaretli secili={form.ses} onDegis={(ses) => yaz({ ses })}>
              Pencere açılınca ses çalsın
            </Isaretli>
            <Isaretli secili={form.hatirlatmaEposta} onDegis={(hatirlatmaEposta) => yaz({ hatirlatmaEposta })}>
              Ayrıca e-postayla hatırlat
              <span className="block text-xs text-slate-500">Pencere yalnız uygulama açıkken görünür. E-posta, saati gelince yukarıdaki kişilere bir kez gider.</span>
            </Isaretli>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          <Button icon={<BellRing className="h-4 w-4" aria-hidden="true" />} onClick={uyariyiDene}>
            Uyarıyı şimdi dene
          </Button>
          <p className="min-w-0 flex-1 text-xs text-slate-500">Yalnız sizin ekranınızda açılır, hiçbir şey kaydetmez.</p>
        </div>
      </Card>

      {/* Kaydedilecek bir şey yokken ekranın altına yapışmaz: telefonda formu kaplamasın */}
      <div className={'z-10 -mx-4 border-y border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-2xl sm:border sm:px-5 ' + (degisti ? 'sticky bottom-0' : '')}>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" loading={mesgul === 'kayit'} disabled={!degisti || hatali || mesgul !== null || yazmaKapali} onClick={kaydetIste}>
            Kaydet
          </Button>
          <Button variant="ghost" disabled={!degisti || mesgul !== null} onClick={() => setForm(kayitli)}>
            Değişiklikleri geri al
          </Button>
          <p className={'min-w-0 text-xs ' + (hatali || yazmaKapali ? 'text-amber-800' : 'text-slate-500')}>
            {yazmaKapali
              ? 'Bu adres önizleme içindir: ayarlar kaydedilemez, yedek gönderilemez.'
              : hatali
                ? 'Kırmızı yazılı alanları düzeltin.'
                : mesgul === 'kayit'
                  ? 'Kaydediliyor…'
                  : degisti
                    ? 'Kaydedilmemiş değişiklik var.'
                    : 'Bütün değişiklikler kayıtlı.'}
          </p>
        </div>
      </div>

      <ConfirmDialog acik={sorulan !== null} baslik="Şirket dışı alıcı eklensin mi?" onayMetni="Ekle ve kaydet" mesgul={mesgul === 'kayit'} onOnay={kaydet} onVazgec={() => setSorulan(null)}>
        <p>Bu adreslerin alan adı uygulamadaki hiçbir hesapta geçmiyor:</p>
        <ul className="list-disc space-y-1 pl-5 font-medium break-all text-slate-900">
          {(sorulan ?? []).map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
        <p>Her yedek bütün firmaların borç ve ödeme kayıtlarını bu kişilere gönderir. Adreslerin doğru yazıldığından emin olun.</p>
      </ConfirmDialog>
    </fieldset>
  )
}
