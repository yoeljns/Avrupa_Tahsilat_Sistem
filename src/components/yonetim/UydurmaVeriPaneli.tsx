'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { FlaskConical } from 'lucide-react'
import Button from '@/components/ui/Button'
import Card, { CardTitle } from '@/components/ui/Card'
import ConfirmDialog from '@/components/ui/ConfirmDialog'
import { tamYol } from '@/lib/adres'

// Yalnız TEST veritabanında (ve yalnız yöneticiye) gösterilir — bkz. yonetim/page.tsx.
// Uç da aynı koşulları kendisi denetler (api/admin/tohum).

interface Sonuc {
  firma: number
  irsaliye: { yeni: number; guncellenen: number; degismeyen: number }
  odeme: { yeni: number; guncellenen: number; degismeyen: number }
  iptal: number
  iadeOnayi: number
  sorumluAtanan: number
}

export default function UydurmaVeriPaneli() {
  const router = useRouter()
  const [onayAcik, setOnayAcik] = useState(false)
  const [mesgul, setMesgul] = useState(false)
  const [hata, setHata] = useState<string | null>(null)
  const [sonuc, setSonuc] = useState<Sonuc | null>(null)

  async function yukle() {
    setMesgul(true)
    setHata(null)
    setSonuc(null)
    try {
      const res = await fetch(tamYol('/api/admin/tohum'), { method: 'POST' })
      const body = await res.json().catch(() => null)
      if (!res.ok) {
        setHata(body?.error ?? 'Uydurma veri yüklenemedi.')
        return
      }
      setSonuc(body.sonuc as Sonuc)
      router.refresh()
    } catch {
      setHata('Sunucuya ulaşılamadı.')
    } finally {
      setMesgul(false)
      setOnayAcik(false)
    }
  }

  return (
    <Card className="border-l-4 border-l-sky-400">
      <CardTitle
        icon={<FlaskConical className="h-4 w-4" />}
        sub="Bu bölüm yalnız test veritabanında görünür."
        action={
          <Button variant="primary" size="sm" onClick={() => setOnayAcik(true)} loading={mesgul}>
            Uydurma veriyi yükle
          </Button>
        }
      >
        Test ortamı
      </CardTitle>
      <p className="mt-3 text-sm text-slate-600">
        36 örnek firma, 320&apos;den fazla irsaliye ve ödemeleri yüklenir: düzenli ödeyen, geciken, hiç ödemeyen ve alacaklı firmalar;
        KDV 1/5, alacak ve tamamlanmamış ödeme kayıtları; birkaç iptal ve iade. Kayıtlar gerçek içe aktarma adımlarından geçer.
        Yeniden yüklerseniz kayıtlar çoğalmaz; tarihleri bugüne göre yenilenir.
      </p>
      {hata && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{hata}</p>}
      {sonuc && (
        <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Yüklendi: {sonuc.firma} firma · irsaliye {sonuc.irsaliye.yeni} yeni, {sonuc.irsaliye.guncellenen} güncellenen · ödeme {sonuc.odeme.yeni} yeni,{' '}
          {sonuc.odeme.guncellenen} güncellenen · {sonuc.iptal} iptal · {sonuc.sorumluAtanan} sorumlu ataması.
        </p>
      )}

      <ConfirmDialog
        acik={onayAcik}
        baslik="Uydurma veri yüklensin mi?"
        onayMetni="Yükle"
        mesgul={mesgul}
        onOnay={yukle}
        onVazgec={() => setOnayAcik(false)}
      >
        <p>Test veritabanına örnek firmalar, irsaliyeler ve ödemeler eklenir. Var olan kayıtlar silinmez.</p>
        <p>İşlem bir dakikaya kadar sürebilir.</p>
      </ConfirmDialog>
    </Card>
  )
}
