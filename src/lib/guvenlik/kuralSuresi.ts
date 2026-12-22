/**
 * kuralSuresi.ts — Tanıma kurallarındaki düzenli ifadelerin SÜRE denetimi.
 * YALNIZ SUNUCU (zamanButcesi → node:vm).
 *
 * `regexRiskli` (engine/kurallar.ts) kalıbın YAZIMINA bakar; iç içe yinelemeyi yakalar
 * ama art arda gelen sınırsız yinelemeleri (\d*\d*\d*…X) yakalamaz. Böyle bir kalıp,
 * uygun bir metinde üssel / yüksek dereceli sürede çalışır. İki katman:
 *
 *  1. yavasKuralBul: kayıttan / önizlemeden ÖNCE her düzenli ifade, kendi
 *     karakterlerinden üretilen "şişirilmiş" metinlerle süre sınırı altında denenir.
 *     Sınırı aşan kural kaydedilmez. (Sezgiseldir: her kötü kalıbı yakalamaz.)
 *  2. Asıl güvence çağıran tarafta: kuralların çalıştırıldığı her toplu iş
 *     (sınıflandırma planı, dosya çözümleme) `sureliCalistir` ile sarılır — hangi kalıp,
 *     hangi veri olursa olsun sunucu belirli bir süreden fazla meşgul edilemez.
 */
import { REGEX_METIN_UST, regexDerle, type Kural } from '@/lib/engine/kurallar'
import { SureAsimi, sureliCalistir } from './zamanButcesi'

/** Bir kuralın deneme metinlerinin TAMAMI için süre sınırı (olağan kalıp: < 5 ms) */
export const KURAL_SINAMA_MS = 300
/** Sınıflandırma planının (bütün irsaliyeler × bütün kurallar) süre sınırı (olağan: < 0,2 sn) */
export const SINIFLANDIRMA_BUTCE_MS = 15_000
/** İrsaliye dosyasının çözümlenmesi + sınıflandırılması için süre sınırı (olağan: birkaç sn) */
export const DOSYA_BUTCE_MS = 30_000

const EN_COK_TEK = 14
const EN_COK_CIFT = 6

/**
 * Kalıbın kendi karakterlerinden "şişirilmiş" deneme metinleri üretir: aynı karakterin
 * (ve kalıpta yan yana geçen karakter çiftlerinin) en uzun metin boyunca tekrarı + eşleşmeyi
 * bozan bir son karakter. Geri izlemeye açık bir kalıp bu metinlerde belirgin biçimde
 * yavaşlar; sıradan kalıplar mikrosaniyelerde biter.
 */
export function sinamaMetinleri(deger: string): string[] {
  const tek = new Set<string>(['0', 'A', ' ', '-'])
  const cift = new Set<string>()
  // Sözdizimi karakterleri dışındaki harf / rakam / noktalama (kaçışlı sınıflar: \d → 0, \w → A, \s → boşluk)
  let onceki = ''
  for (let i = 0; i < deger.length; i++) {
    let c = deger[i]
    if (c === '\\') {
      const s = deger[i + 1] ?? ''
      i += 1
      c = s === 'd' ? '0' : s === 'w' ? 'A' : s === 's' ? ' ' : /[A-Za-z0-9]/.test(s) ? '' : s
    } else if ('^$.*+?()[]{}|'.includes(c)) {
      c = c === '.' ? 'A' : ''
    }
    if (c) {
      const b = c.toUpperCase()
      if (tek.size < EN_COK_TEK) tek.add(b)
      if (onceki && onceki !== b && cift.size < EN_COK_CIFT) cift.add(onceki + b)
      onceki = b
    } else {
      onceki = ''
    }
  }
  const metinler: string[] = []
  for (const parca of [...tek, ...cift]) {
    const govde = parca.repeat(Math.floor((REGEX_METIN_UST - 1) / parca.length))
    metinler.push(govde + '\n', govde + '!')
  }
  return metinler
}

/**
 * Deneme metinlerinde süre sınırını aşan İLK düzenli ifade kuralının sırasını (1'den
 * başlar) döndürür; hepsi hızlıysa null. Derlenemeyen kalıplar burada atlanır
 * (kuralDogrula onları zaten reddeder).
 */
export function yavasKuralBul(kurallar: readonly Kural[], sureMs = KURAL_SINAMA_MS): number | null {
  for (let i = 0; i < kurallar.length; i++) {
    const k = kurallar[i]
    if (k.islec !== 'REGEX') continue
    const r = regexDerle(k.deger)
    if (!r) continue
    const metinler = sinamaMetinleri(k.deger)
    try {
      sureliCalistir(() => {
        for (const m of metinler) r.test(m)
      }, sureMs)
    } catch (e) {
      if (e instanceof SureAsimi) return i + 1
      throw e
    }
  }
  return null
}

export const YAVAS_KURAL_MESAJI =
  'Düzenli ifade bazı metinlerde çok yavaş çalışıyor (art arda ya da iç içe sınırsız yinelemeler). Daha basit bir ifade yazın.'
export const YAVAS_PLAN_MESAJI =
  'Kurallar mevcut irsaliyelerde makul sürede çalışmadı: düzenli ifadelerden biri fazla karmaşık. İfadeyi sadeleştirip yeniden deneyin.'
export const YAVAS_DOSYA_MESAJI =
  'Dosya makul sürede işlenemedi: dosya çok büyük ya da tanıma kurallarındaki bir düzenli ifade bu dosyada çok yavaş çalışıyor. Yöneticiniz Tanıma Kuralları sayfasındaki düzenli ifadeleri sadeleştirmelidir.'

export { SureAsimi, sureliCalistir }
