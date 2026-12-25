import { z } from 'zod'
import type { DokumKapsami } from './gecikmeDokumu'

// GET /api/borclar/gecikme ve /api/borclar/kalemler isteklerinin doğrulaması — SAF modül.
// Sorgu `kapsamSorgusu()` ile kurulur (gecikmeDokumu.ts); burada geri okunur.
// Geçersiz her değer isteği reddeder (sessizce "tümü"ne düşmez: yanlış rakam göstermesin).

const TARIH = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const KATEGORI = /^[A-Z][A-Z0-9_]{1,29}$/
/** Bir istekte en çok bu kadar kategori (panelde tanımlı kategori sayısı bunun çok altındadır) */
const EN_COK_KATEGORI = 40

/** Takvimde gerçekten var olan gün mü (2026-02-30 değil) */
function gercekTarih(s: string): boolean {
  if (!TARIH.test(s)) return false
  const [y, a, g] = s.split('-').map(Number)
  const d = new Date(Date.UTC(y, a - 1, g))
  return d.getUTCFullYear() === y && d.getUTCMonth() === a - 1 && d.getUTCDate() === g
}

const Tarih = z.string().refine(gercekTarih)

const Kapsam = z
  .object({
    bugun: Tarih,
    taraf: z.enum(['VADELI', 'PESIN']).nullable(),
    kategoriler: z.array(z.string().regex(KATEGORI)).max(EN_COK_KATEGORI),
    firma: z.string().regex(UUID).nullable(),
    vadeBas: Tarih.nullable(),
    vadeSon: Tarih.nullable(),
    gecikmis: z.enum(['0', '1']).nullable(),
  })
  .refine((k) => !k.vadeBas || !k.vadeSon || k.vadeBas <= k.vadeSon)

export interface KapsamIstegi extends DokumKapsami {
  yalnizGecikmis: boolean
}

const BILINEN = new Set(['bugun', 'taraf', 'kategori', 'firma', 'vadeBas', 'vadeSon', 'gecikmis'])
const TEKIL = ['bugun', 'taraf', 'firma', 'vadeBas', 'vadeSon', 'gecikmis'] as const

/** Sorgudan kapsam; geçersizse null (uç 400 döner). */
export function kapsamOku(sorgu: URLSearchParams): KapsamIstegi | null {
  for (const ad of sorgu.keys()) if (!BILINEN.has(ad)) return null
  for (const ad of TEKIL) if (sorgu.getAll(ad).length > 1) return null
  const r = Kapsam.safeParse({
    bugun: sorgu.get('bugun') ?? '',
    taraf: sorgu.get('taraf'),
    kategoriler: sorgu.getAll('kategori'),
    firma: sorgu.get('firma'),
    vadeBas: sorgu.get('vadeBas'),
    vadeSon: sorgu.get('vadeSon'),
    gecikmis: sorgu.get('gecikmis'),
  })
  if (!r.success) return null
  const k = r.data
  return {
    bugun: k.bugun,
    taraf: k.taraf,
    kategoriler: k.kategoriler.length > 0 ? Array.from(new Set(k.kategoriler)) : null,
    firmId: k.firma ? k.firma.toLowerCase() : null,
    vadeBas: k.vadeBas,
    vadeSon: k.vadeSon,
    yalnizGecikmis: k.gecikmis === '1',
  }
}
