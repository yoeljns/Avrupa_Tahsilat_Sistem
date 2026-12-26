import { adAnahtari, kodAnahtari } from './metin'

// EŞLEŞTİRME DOSYASI (firma_eslestirme.json) — kısa ad → cari kodu. Eski ödeme aracının
// kullandığı biçim: { "KISA AD": { "cariler_kod": "34 T01", … } }. Düz biçim de okunur:
// { "KISA AD": "34 T01" }. Dosya müşteri adı içerir: depoya GİRMEZ (depo.test.ts), sunucuya
// gönderilmez; yalnız tarayıcıda okunur ve kullanıcının bilgisayarına indirilir.

/** ad anahtarı → cari kodları (yazıldığı gibi). Birden çoksa dosya kendisiyle çelişiyor: ad sorulur */
export type TakmaAdlar = ReadonlyMap<string, readonly string[]>

export const BOS_TAKMA_ADLAR: TakmaAdlar = new Map()

const KOD_ALANLARI = ['cariler_kod', 'kod', 'firma_kodu', 'cari_kodu'] as const

export interface TakmaAdDosyasi {
  adlar: TakmaAdlar
  /** kodu olmayan (eski araçta eşleşmemiş bırakılmış) kayıt sayısı */
  atlanan: number
  /** dosyanın kendisi: yeniden yazarken hiçbir kaydı kaybolmasın */
  ham: Readonly<Record<string, unknown>>
}
export type TakmaAdSonucu = ({ ok: true } & TakmaAdDosyasi) | { ok: false; ileti: string }

const BICIM_HATASI = 'Eşleştirme dosyası okunamadı. Beklenen biçim: { "KISA AD": { "cariler_kod": "34 T01" } }'

export function takmaAdOku(metin: string): TakmaAdSonucu {
  let ham: unknown
  try {
    ham = JSON.parse(metin.replace(/^\uFEFF/, ''))
  } catch {
    return { ok: false, ileti: BICIM_HATASI }
  }
  if (typeof ham !== 'object' || ham === null || Array.isArray(ham)) return { ok: false, ileti: BICIM_HATASI }
  const adlar = new Map<string, string[]>()
  let atlanan = 0
  for (const [ad, deger] of Object.entries(ham)) {
    const anahtar = adAnahtari(ad)
    let kod = ''
    if (typeof deger === 'string') kod = deger.trim()
    else if (typeof deger === 'object' && deger !== null) {
      for (const alan of KOD_ALANLARI) {
        const v = (deger as Record<string, unknown>)[alan]
        if (typeof v === 'string' && v.trim()) {
          kod = v.trim()
          break
        }
      }
    }
    if (!anahtar || !kod) {
      atlanan++
      continue
    }
    const kodlar = adlar.get(anahtar)
    if (!kodlar) adlar.set(anahtar, [kod])
    else if (!kodlar.some((k) => kodAnahtari(k) === kodAnahtari(kod))) kodlar.push(kod)
  }
  if (adlar.size === 0) return { ok: false, ileti: BICIM_HATASI }
  return { ok: true, adlar, atlanan, ham: ham as Record<string, unknown> }
}

/**
 * İndirilen dosya: yüklenen dosyanın kayıtları (`ham`) aynen durur, `kayitlar` eklenir ya da aynı adın
 * eskisinin yerine geçer. Eski araç da okuyabilir (aynı biçim); ada göre sıralı.
 */
export function takmaAdYaz(kayitlar: ReadonlyArray<{ ad: string; kod: string; unvan: string }>, ham: Readonly<Record<string, unknown>> = {}): string {
  const yeni = new Set(kayitlar.map((k) => adAnahtari(k.ad)))
  const hepsi: Array<[string, unknown]> = [
    ...Object.entries(ham).filter(([ad]) => !yeni.has(adAnahtari(ad))),
    ...kayitlar.map((k): [string, unknown] => [k.ad, { cariler_kod: k.kod, cariler_unvan: k.unvan }]),
  ]
  hepsi.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return JSON.stringify(Object.fromEntries(hepsi), null, 2) + '\n'
}
