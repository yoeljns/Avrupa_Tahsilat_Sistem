// Borçlar sayfasının adresi — SAF modül (sunucu + tarayıcı + test).
// Süzgeç adres çubuğunda durur: /borclar?ay=2026-06&taraf=VADELI&kategori=KONSINYE
// Adresler uygulama İÇİ adrestir (öneksiz): <Link href>, router.push ve redirect() ile kullanılır.

export type BorcTarafi = 'VADELI' | 'PESIN'

export const TARAFLAR: readonly BorcTarafi[] = ['VADELI', 'PESIN']

/** Menüde ve ekranda görünen taraf adları (Excel başlıkları ayrıdır; bkz. bakiye/sayfaPlani.ts) */
export const TARAF_ADI: Record<BorcTarafi, string> = { VADELI: 'Konsinye', PESIN: 'Peşin' }

export interface BorclarSuzgeci {
  /** null = iki taraf birlikte */
  taraf: BorcTarafi | null
  /** null = bütün kategoriler */
  kategori: string | null
  /** 'YYYY-MM'; null = bu ay */
  ay: string | null
}

export type Arama = Record<string, string | string[] | undefined>

const AY = /^\d{4}-(0[1-9]|1[0-2])$/
const KATEGORI = /^[A-Z][A-Z0-9_]{1,29}$/

const tek = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v)

export function tarafMi(v: unknown): v is BorcTarafi {
  return v === 'VADELI' || v === 'PESIN'
}

/** Adres çubuğundaki süzgeç. Tanınmayan değer yok sayılır (sayfa "Tümü" ile açılır). */
export function borclarSuzgeciOku(arama: Arama): BorclarSuzgeci {
  const taraf = tek(arama.taraf)
  const kategori = tek(arama.kategori)
  const ay = tek(arama.ay)
  return {
    taraf: tarafMi(taraf) ? taraf : null,
    kategori: kategori && KATEGORI.test(kategori) ? kategori : null,
    ay: ay && AY.test(ay) ? ay : null,
  }
}

/** Süzgeçten adres: yalnız dolu olanlar yazılır; sıra sabittir (ay, taraf, kategori). */
export function borclarAdresi(s: Partial<BorclarSuzgeci> = {}, yol = '/borclar'): string {
  const q = new URLSearchParams()
  if (s.ay) q.set('ay', s.ay)
  if (s.taraf) q.set('taraf', s.taraf)
  if (s.kategori) q.set('kategori', s.kategori)
  const sorgu = q.toString()
  return sorgu ? `${yol}?${sorgu}` : yol
}

export type EskiYol = '/konsinye' | '/pesin' | '/konsinye/bakiye'

/**
 * Eski yer imlerinin yeni adresi. Gelen BÜTÜN sorgu parametreleri korunur (ay, kategori…);
 * taraf eski sayfanın tarafıdır (adreste başka bir taraf yazsa da).
 *   /konsinye?ay=2026-06        → /borclar?taraf=VADELI&ay=2026-06
 *   /pesin?kategori=PESIN       → /borclar?taraf=PESIN&kategori=PESIN
 *   /konsinye/bakiye            → /borclar/bakiye
 */
export function eskiAdresHedefi(yol: EskiYol, arama: Arama = {}): string {
  const q = new URLSearchParams()
  const taraf: BorcTarafi | null = yol === '/konsinye' ? 'VADELI' : yol === '/pesin' ? 'PESIN' : null
  if (taraf) q.set('taraf', taraf)
  for (const [ad, deger] of Object.entries(arama)) {
    if (deger === undefined || (taraf && ad === 'taraf')) continue
    for (const v of Array.isArray(deger) ? deger : [deger]) q.append(ad, v)
  }
  const hedef = yol === '/konsinye/bakiye' ? '/borclar/bakiye' : '/borclar'
  const sorgu = q.toString()
  return sorgu ? `${hedef}?${sorgu}` : hedef
}

// ---------------------------------------------------------------------------
// "Sütunlar: Gün | Hafta" tercihi — tek anahtar
// ---------------------------------------------------------------------------
export type SutunTuru = 'gun' | 'hafta'

export const SUTUN_ANAHTARI = 'takvim.sutun'
/** 0012 öncesi: taraf başına ayrı anahtar. Yalnız kullanıcı elle seçtiğinde yazılırdı. */
export const ESKI_SUTUN_ANAHTARLARI = ['takvim.sutun.VADELI', 'takvim.sutun.PESIN'] as const

const sutunMu = (v: unknown): v is SutunTuru => v === 'gun' || v === 'hafta'

/**
 * Kayıtlı sütun tercihi: yeni anahtar varsa o; yoksa eski anahtarlardaki ELLE yapılmış
 * seçim taşınır (önce Konsinye'ninki, sonra Peşin'inki). Hiçbiri yoksa null → varsayılan (Hafta).
 */
export function sutunTercihi(kayitli: { yeni: string | null; vadeli: string | null; pesin: string | null }): {
  deger: SutunTuru | null
  /** eski anahtarlardan taşındı: yeni anahtara yazılmalı */
  tasindi: boolean
} {
  if (sutunMu(kayitli.yeni)) return { deger: kayitli.yeni, tasindi: false }
  if (sutunMu(kayitli.vadeli)) return { deger: kayitli.vadeli, tasindi: true }
  if (sutunMu(kayitli.pesin)) return { deger: kayitli.pesin, tasindi: true }
  return { deger: null, tasindi: false }
}
