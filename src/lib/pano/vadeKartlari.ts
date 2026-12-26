import type { BorcTarafi } from '@/lib/borclar/adres'
import { KIRILIM_AYRACI, tarafKirilimi, tarafKirilimiMetni } from '@/lib/borclar/gecikmeDokumu'
import type { KategoriMeta } from '@/lib/kategoriMeta'
import type { PanoKategori, PanoVadePenceresi } from '@/lib/queries'

// PANO — "Vadesi Geçmiş", "7 Gün" ve "30 Gün İçinde Vadesi Gelen" kartlarının kararı.
// SAF modül (sunucu + test): başlık, rakam, alt satır, renk ve tıklanırlık burada belirlenir;
// sayfa yalnız çizer.
//
// İki durum vardır:
//   * 0012 göçü uygulanmış (rpc_pano_ozeti yanıtında `vade_tum` VAR): rakamlar Konsinye + Peşin
//     BİRLİKTE, altlarında taraf kırılımı. Kırılımın kuralı ve sözü tektir (tarafKirilimi /
//     tarafKirilimiMetni): "Konsinye … · Peşin …", "tamamı Peşin" ya da (rakam sıfırsa) hiç.
//     "Vadesi Geçmiş" rakamı sıfırdan büyükse tıklanır: gecikme dökümü (bütün firmalar, iki taraf).
//   * Göç uygulanmamış (`vade_tum` YOK): önceki kartlar aynen — yalnız Konsinye rakamı (`vade`),
//     başlıkta / alt satırda "Konsinye" yazar, hiçbir rakam tıklanmaz.
// İşaret anahtarın YOKLUĞUDUR (=== undefined); sıfır rakam yokluk değildir. İki tarafı sayan bir
// başlık, yalnız Konsinye'yi sayan bir rakamın üstünde ASLA durmaz.

export type PanoKartTonu = 'default' | 'red' | 'amber'

export interface PanoVadeKarti {
  baslik: string
  /** kartın rakamı (kuruş) */
  tutar: number
  /** rakamın altındaki satır; yoksa undefined */
  alt: string | undefined
  ton: PanoKartTonu
  /** rakama tıklanınca gecikme dökümü açılır (yalnız "Vadesi Geçmiş": iki taraflı sayım ve tutar > 0) */
  tiklanir: boolean
}

export interface PanoVadeKartlari {
  /** true: rakamlar Konsinye + Peşin birlikte (`vade_tum`); false: yalnız Konsinye (eski `vade`) */
  ikiTaraf: boolean
  gecikmis: PanoVadeKarti
  gun7: PanoVadeKarti
  gun30: PanoVadeKarti
}

/** Yanıttaki bir pencere üçlüsü; eksik rakam (ve eksik üçlü) sıfır sayılır */
type GelenPencere = Partial<PanoVadePenceresi> | null | undefined

/** panoVadeKartlari'nın okuduğu kadarı — PanoOzeti buna uyar; eksik parçalar hoş görülür */
export interface PanoVadeGirdisi {
  /** yalnız Konsinye tarafı (önceki sürümlerin anahtarı) */
  vade?: GelenPencere
  /** 0012: iki taraf birlikte + taraf kırılımı; anahtar yoksa göç uygulanmamıştır */
  vade_tum?: (Partial<PanoVadePenceresi> & { taraflar?: Partial<Record<BorcTarafi, GelenPencere>> | null }) | null
}

type Alan = keyof PanoVadePenceresi

const BASLIK: Record<Alan, string> = {
  gecikmis: 'Vadesi Geçmiş',
  gun7: '7 Gün İçinde Vadesi Gelen',
  gun30: '30 Gün İçinde Vadesi Gelen',
}

const oku = (p: GelenPencere): PanoVadePenceresi => ({ gecikmis: p?.gecikmis ?? 0, gun7: p?.gun7 ?? 0, gun30: p?.gun30 ?? 0 })

/**
 * Üç vade kartı. `para` tutar biçimidir (ekranda `eur`).
 * Renkler önceki kartlarla aynıdır: gecikmiş > 0 kırmızı, 7 gün > 0 amber, 30 gün her zaman düz.
 */
export function panoVadeKartlari(ozet: PanoVadeGirdisi, para: (kurus: number) => string): PanoVadeKartlari {
  const vt = ozet.vade_tum

  // Göç uygulanmamış: bugünkü kartlar aynen. (null bir yanıt 0012'de üretilmez; gelirse de yalnız
  // Konsinye rakamı doğru başlığıyla gösterilir — sıfır yazıp iki tarafı saymış gibi görünmez.)
  if (vt === undefined || vt === null) {
    const v = oku(ozet.vade)
    return {
      ikiTaraf: false,
      gecikmis: { baslik: `${BASLIK.gecikmis} (Konsinye)`, tutar: v.gecikmis, alt: undefined, ton: v.gecikmis > 0 ? 'red' : 'default', tiklanir: false },
      gun7: { baslik: BASLIK.gun7, tutar: v.gun7, alt: 'Konsinye · bugün dahil', ton: v.gun7 > 0 ? 'amber' : 'default', tiklanir: false },
      gun30: { baslik: BASLIK.gun30, tutar: v.gun30, alt: 'Konsinye · bugün dahil', ton: 'default', tiklanir: false },
    }
  }

  const tum = oku(vt)
  const vadeli = oku(vt.taraflar?.VADELI)
  const pesin = oku(vt.taraflar?.PESIN)
  const kirilim = (alan: Alan): string => tarafKirilimiMetni(tarafKirilimi(null, { vadeli: vadeli[alan], pesin: pesin[alan] }), para)
  const bugunDahil = (alan: Alan): string => {
    const k = kirilim(alan)
    return k ? `bugün dahil${KIRILIM_AYRACI}${k}` : 'bugün dahil'
  }
  return {
    ikiTaraf: true,
    gecikmis: {
      baslik: BASLIK.gecikmis,
      tutar: tum.gecikmis,
      alt: kirilim('gecikmis') || undefined,
      ton: tum.gecikmis > 0 ? 'red' : 'default',
      tiklanir: tum.gecikmis > 0,
    },
    gun7: { baslik: BASLIK.gun7, tutar: tum.gun7, alt: bugunDahil('gun7'), ton: tum.gun7 > 0 ? 'amber' : 'default', tiklanir: false },
    gun30: { baslik: BASLIK.gun30, tutar: tum.gun30, alt: bugunDahil('gun30'), ton: 'default', tiklanir: false },
  }
}

/**
 * " · " ile ayrılmış kısa bir satırın (ör. "bugün dahil · Konsinye 1.234,00 € · Peşin 56,00 €")
 * ekranda bölünmeden duracak parçaları: ["bugün dahil ·", "Konsinye 1.234,00 € ·", "Peşin 56,00 €"].
 * Ayraç kendinden önceki parçada kalır; parçalar tek boşlukla birleştirilince yazı aynen geri
 * gelir (söz değişmez, yalnız satırın nerede kırılacağı belirlenir). Çizen: ParcaliSatir.
 */
export function satirParcalari(metin: string): string[] {
  if (!metin) return []
  const parcalar = metin.split(KIRILIM_AYRACI)
  return parcalar.map((p, i) => (i < parcalar.length - 1 ? p + KIRILIM_AYRACI.trimEnd() : p))
}

/**
 * Gecikme dökümü penceresinin kategori rozetleri için meta — Pano özetinin kendi kategori
 * listesinden kurulur (sayfaya ikinci bir veritabanı turu eklenmez: her sayfa TEK okuma turu).
 * Pencere rozet için yalnız `kod`, `ad`, `kisa_ad`, `renk` ve `taraf` alanlarını okur
 * (KategoriRozeti). Pano özetinde bulunmayan `sistem` ve `sayfada_suzgec` burada sabit `false`
 * yazılır: bu listeyi başka bir amaçla (kategori yönetimi, süzgeç düğmeleri) KULLANMAYIN.
 * Liste yoksa (0007 öncesi) ya da boşsa undefined döner: pencere varsayılan kategorilerle çizer.
 * Pano listesi yalnız hesaba katılan kategorileri taşır. Kalemde listede olmayan bir kod
 * gelirse pencere çökmez: gri rozetle, bilinen adıyla (yoksa koduyla) görünür.
 */
export function panoKategoriMeta(kategoriler: readonly PanoKategori[] | undefined): KategoriMeta[] | undefined {
  if (!kategoriler || kategoriler.length === 0) return undefined
  return kategoriler.map((k) => ({
    kod: k.kod,
    ad: k.ad,
    kisa_ad: k.kisa_ad,
    renk: k.renk,
    taraf: k.taraf,
    sira: k.sira,
    aktif: k.aktif,
    panoda_kart: k.panoda_kart,
    sistem: false,
    sayfada_suzgec: false,
  }))
}
