import { createHash } from 'node:crypto'
import { epostaAnahtari, epostaGonderen } from '@/lib/env'
import { yayinOrtami } from '@/lib/ortam'

/**
 * eposta.ts — E-posta gönderimi: Resend'in HTTPS ucu (https://resend.com/docs/api-reference/emails/send-email).
 * Anahtar ve gönderen adres Vercel ortam değişkenidir (RESEND_API_KEY, YEDEK_GONDEREN); ikisinden biri
 * yoksa e-posta "kurulmamış" sayılır ve yedek yalnız sunucuda saklanır. Yalnız sunucuda çalışır.
 */

const UC = 'https://api.resend.com'
const SURE_SINIRI_MS = 60_000

export interface Eposta {
  /** en çok 50 */
  alicilar: string[]
  konu: string
  metin: string
  ekler?: { ad: string; icerik: Buffer }[]
}

export type GonderimSonucu = { ok: true; kimlik: string } | { ok: false; hata: string }

export function epostaKurulu(): boolean {
  return epostaAnahtari() !== null && epostaGonderen() !== null
}

/** Yerel denemede sahte gönderim ucuna yönlendirilebilir; yayınlarda adres sabittir. */
function ucAdresi(): string {
  return (yayinOrtami() === 'yerel' && process.env.RESEND_BASE_URL) || UC
}

/** Resend'in yanıtı → yöneticinin anlayacağı neden. Yanıtın kendisi yalnız sunucu günlüğüne yazılır. */
function hataMetni(durum: number, ad: string): string {
  if (durum === 401 || ad === 'missing_api_key' || ad === 'restricted_api_key' || ad === 'suspended_api_key') return 'E-posta hizmetinin anahtarı geçersiz (RESEND_API_KEY).'
  if (durum === 403) return 'E-posta hizmeti göndereni kabul etmedi: gönderen adresin alan adı hizmette doğrulanmamış olabilir (YEDEK_GONDEREN).'
  if (durum === 429) return ad === 'rate_limit_exceeded' ? 'E-posta hizmeti çok sık istek aldı; yeniden denenecek.' : 'E-posta hizmetinin gönderim kotası doldu.'
  if (durum === 422 || durum === 400) return 'E-posta hizmeti iletiyi kabul etmedi (adres ya da ek biçimi).'
  return `E-posta hizmeti yanıt vermedi (${durum}).`
}

/**
 * Gönderir. `anahtar` aynı işin yeniden denenmesini tanıtır: aynı ileti 24 saat içinde ikinci kez
 * istenirse hizmet yeniden göndermez, ilk yanıtı döndürür. İleti değiştiyse (alıcı eklendi) ayrı iştir.
 */
export async function epostaGonder(e: Eposta, anahtar: string): Promise<GonderimSonucu> {
  const gizli = epostaAnahtari()
  const gonderen = epostaGonderen()
  if (!gizli || !gonderen) return { ok: false, hata: 'E-posta gönderimi kurulmamış (RESEND_API_KEY, YEDEK_GONDEREN).' }
  // Başlığa yazılamayan anahtarı fetch hata iletisinde olduğu gibi yazar: günlüğe düşmeden burada durur
  if (!/^[\x21-\x7e]+$/.test(gizli)) return { ok: false, hata: 'E-posta hizmetinin anahtarı bozuk: içinde boşluk, satır sonu ya da Türkçe harf var (RESEND_API_KEY).' }
  const govde = JSON.stringify({
    from: gonderen,
    to: e.alicilar,
    subject: e.konu,
    text: e.metin,
    ...(e.ekler?.length ? { attachments: e.ekler.map((x) => ({ filename: x.ad, content: x.icerik.toString('base64') })) } : {}),
  })
  let res: Response
  try {
    res = await fetch(`${ucAdresi()}/emails`, {
      method: 'POST',
      cache: 'no-store',
      signal: AbortSignal.timeout(SURE_SINIRI_MS),
      headers: {
        Authorization: `Bearer ${gizli}`,
        'Content-Type': 'application/json',
        // Resend, User-Agent taşımayan isteği 403 ile reddeder
        'User-Agent': 'avrupa-tahsilat',
        'Idempotency-Key': `${anahtar}/${createHash('sha256').update(govde).digest('hex').slice(0, 32)}`,
      },
      body: govde,
    })
  } catch (hata) {
    const { name, cause } = hata as Error
    console.error('[eposta] gönderilemedi:', (cause as { code?: string } | undefined)?.code ?? name)
    return { ok: false, hata: 'E-posta hizmetine ulaşılamadı.' }
  }
  const yanit = (await res.json().catch(() => null)) as { id?: unknown; name?: unknown; message?: unknown } | null
  if (res.ok && typeof yanit?.id === 'string') return { ok: true, kimlik: yanit.id }
  console.error('[eposta] reddedildi:', res.status, yanit?.name, yanit?.message)
  return { ok: false, hata: hataMetni(res.status, String(yanit?.name ?? '')) }
}
