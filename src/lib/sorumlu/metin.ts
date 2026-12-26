import { normText, normalizeFirmCode } from '@/lib/engine/normalize'

// SORUMLU LİSTESİ — ad ve kod karşılaştırması (saf yardımcılar; tarayıcı + test).
// Kod ile ad AYRI kurallarla karşılaştırılır: kodda Türkçe harf anlamlıdır ('34 O02' ile
// '34 Ö02' iki ayrı firmadır), adda değildir ('ÇAĞDAŞ' = 'CAGDAS').

/** Kod anahtarı: boşluk ve büyük/küçük harf önemsiz, Türkçe harfler KORUNUR ('34 ö02' → '34Ö02') */
export function kodAnahtari(s: string): string {
  return normalizeFirmCode(s).replace(/\s+/g, '').toLocaleUpperCase('tr')
}

/**
 * Adın sözcükleri, karşılaştırma biçiminde: harf katlanır, noktalama boşluk sayılır, art arda tek
 * harfler birleşir. 'A.B.C. Yapı-Market A.Ş.' → ['ABC', 'YAPI', 'MARKET', 'AS']
 */
export function sozcukler(s: string): string[] {
  const parcalar = normText(s)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  const out: string[] = []
  let harfler = ''
  for (const p of parcalar) {
    if (/^[A-Z]$/.test(p)) {
      harfler += p
      continue
    }
    if (harfler) out.push(harfler)
    harfler = ''
    out.push(p)
  }
  if (harfler) out.push(harfler)
  return out
}

/** Ad anahtarı: aynı ada çıkan yazımlar aynı metni verir */
export function adAnahtari(s: string): string {
  return sozcukler(s).join(' ')
}

/**
 * Unvan ekleri (katlanmış biçimde) → tek yazımı: 'SANAYİ' = 'SAN.', 'LİMİTED ŞİRKETİ' = 'LTD. ŞTİ.'.
 * '' olanlar hiç sayılmaz ('ve', 'şirketi').
 */
const UNVAN_EKLERI: ReadonlyMap<string, string> = new Map([
  ['VE', ''], ['STI', ''], ['SIRKET', ''], ['SIRKETI', ''],
  ['LTD', 'LTD'], ['LIMITED', 'LTD'], ['AS', 'AS'], ['ANONIM', 'AS'],
  ['KOLL', 'KOLL'], ['KOLLEKTIF', 'KOLL'], ['KOLEKTIF', 'KOLL'], ['KOM', 'KOM'], ['KOMANDIT', 'KOM'],
  ['SAN', 'SAN'], ['SANAYI', 'SAN'], ['SANAYII', 'SAN'], ['TIC', 'TIC'], ['TICARET', 'TIC'], ['TICARETI', 'TIC'],
  ['ITH', 'ITH'], ['ITHALAT', 'ITH'], ['IHR', 'IHR'], ['IHRACAT', 'IHR'], ['PAZ', 'PAZ'], ['PAZARLAMA', 'PAZ'],
])

/**
 * Unvanın ayırt edici sözcükleri: 'ÇAĞDAŞ BOYA SAN. VE TİC. LTD. ŞTİ.' → ['CAGDAS', 'BOYA'].
 * İlk sözcük her zaman kalır ('SAN BOYA' ve 'AS YAPI' birer addır).
 */
export function unvanGovdesi(s: string): string[] {
  return sozcukler(s).filter((w, i) => i === 0 || !UNVAN_EKLERI.has(w))
}

/**
 * Unvanın BÜTÜN sözcükleri, ekler tek yazımla: 'ÇAĞDAŞ BOYA SANAYİ VE TİC. LTD. ŞTİ.' →
 * ['CAGDAS', 'BOYA', 'SAN', 'TIC', 'LTD']. Eşleştirme bununla yapılır: 'ÖZ-SAN BOYA' yazılmışsa
 * 'SAN' atılıp 'ÖZ BOYA' firması aranmaz.
 */
export function unvanSozcukleri(s: string): string[] {
  return sozcukler(s).flatMap((w, i) => (i === 0 ? w : (UNVAN_EKLERI.get(w) ?? w)) || [])
}
