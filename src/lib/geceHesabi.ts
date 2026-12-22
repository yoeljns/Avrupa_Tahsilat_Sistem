import { gizliEsit } from '@/lib/guvenlik/gizli'

// Gece otomatik tam hesabının saf yardımcıları (test edilebilir; ağ/veritabanı yok).

/**
 * Gece hesabı ucunu kimin çağırabileceği:
 *  - 'anahtar' : CRON_SECRET tanımlı ve istek doğru "Authorization: Bearer <CRON_SECRET>"
 *                başlığını taşıyor (Vercel Cron bunu kendisi gönderir).
 *  - 'pencere' : CRON_SECRET tanımlı DEĞİL; istek gece penceresinde geldi. Uç yalnız
 *                o günün hesabını (günde en fazla bir kez, atomik) başlatabilir ve
 *                yanıtında hiçbir rakam dönmez.
 *  - 'ret'     : diğer her durum.
 * CRON_SECRET tanımlandığı anda pencere yolu kapanır: anahtar zorunlu olur.
 */
export type CronKarari = 'anahtar' | 'pencere' | 'ret'

export function cronKarari(authorization: string | null, secret: string | null, simdi: Date): CronKarari {
  if (secret) return gizliEsit(authorization, `Bearer ${secret}`) ? 'anahtar' : 'ret'
  return gecePenceresinde(simdi) ? 'pencere' : 'ret'
}

/**
 * Zamanlayıcının çalıştığı aralık: 00:00–01:15 UTC (≈ 03:00–04:15 Türkiye).
 * vercel.json 00:00 UTC der; Vercel işi o saat içinde herhangi bir dakikada
 * başlatabilir, bu yüzden pencere bir saatten biraz geniştir.
 */
export function gecePenceresinde(simdi: Date): boolean {
  return simdi.getUTCHours() * 60 + simdi.getUTCMinutes() < 75
}

/** Türkiye gününün başlangıcı (00:00, UTC+3) UTC olarak: '2026-10-01' → '2026-09-30T21:00:00.000Z'. */
export function trGunBasiUtc(bugun: string): string {
  return new Date(`${bugun}T00:00:00+03:00`).toISOString()
}
