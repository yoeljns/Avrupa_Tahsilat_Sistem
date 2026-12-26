import type { SupabaseClient } from '@supabase/supabase-js'
import { todayISO } from '@/lib/format'
import type { Kural } from '@/lib/engine/kurallar'
import type { BakiyeDokumSatiri, BakiyeFirma, BakiyeHucreSatiri } from '@/lib/bakiye/model'
import type { BorcTarafi } from '@/lib/borclar/adres'
import type { DokumKapsami, GecikmeVerisi, KalemVerisi } from '@/lib/borclar/gecikmeDokumu'
import type { GunlukIsler } from '@/lib/gunluk/kart'
import type { YedekYonetimi } from '@/lib/yedek/yonetim'
import type { KategoriMeta, Taraf } from '@/lib/kategoriMeta'
import { ayAraligi as ayAraligiHesapla, type TakvimFirmaSatiri } from '@/lib/takvim'

// Okuma sayfalarının verisi — her sayfa TEK ağ turu (0005_hiz_rls.sql).
// Kullanıcı oturumlu istemciyle çağrılır: RLS sayesinde pazarlamacı yalnız
// kendi firmalarının verisini görür. Toplama işleri veritabanında yapılır;
// uygulamaya binlerce satır yerine hazır özet gelir.

async function rpc<T>(supabase: SupabaseClient, fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args ?? {})
  if (error) {
    const kod = (error as { code?: string }).code
    throw new Error(`${fn}: ${error.message}${kod ? ` (${kod})` : ''}`)
  }
  return data as T
}

export { ayAraligi } from '@/lib/takvim'

// ---------------------------------------------------------------------------
// Pano
// ---------------------------------------------------------------------------
export interface PanoOzeti {
  run_id: string | null
  kosu: {
    started_at: string
    finished_at: string | null
    triggered_by: string | null
    trigger_kind: string
    stats: Record<string, unknown>
  } | null
  bakiye: {
    pesin_acik: number
    vadeli_acik: number
    alacak: number
    toplam_borc: number
    toplam_odenen: number
    borclu_firma: number
  } | null
  /** Yalnız Konsinye (VADELI) tarafı — önceki sürümlerin okuduğu anahtar; anlamı değişmez */
  vade: { gecikmis: number; gun7: number; gun30: number } | null
  inceleme: { adet: number; tutar: number } | null
  /** 0007: hesaba katılan her kategorinin açık ve (bugüne göre) gecikmiş borcu */
  kategoriler?: PanoKategori[]
  /** 0012: vade pencereleri Konsinye + Peşin birlikte ve taraf kırılımı (göç uygulanmadıysa yok) */
  vade_tum?: PanoVadeTum
  /** 0013: "Acil takip" verisi. Anahtarın YOKLUĞU göçün uygulanmadığını gösterir (=== undefined) */
  acil?: PanoAcil
  /**
   * 0013: sorumlusu olmayan firma sayısı ve bunlardan açık borcu olanlar.
   * null = çağıran yönetim rolünde değil; undefined = göç uygulanmamış
   */
  sorumlusuz?: { firma: number; borclu: number } | null
}

/** 0013: "Acil takip" — ölçütler, eşikler ve sıra lib/pano/acilTakip.ts'dedir; burada yalnız ham veri vardır */
export interface PanoAcil {
  /** app_settings.pano_acil kaydı olduğu gibi (kayıt yoksa null); acilAyarOku okur */
  ayar: unknown
  /** çağıranın gördüğü firma sayısı (borcu olsun olmasın); pazarlamacıya firma atanmamışsa 0 */
  gorunen_firma: number
  /** gecikmişi ya da bugün dahil 7 günde vadesi olan firmalar, firma koduna göre */
  firmalar: PanoAcilSatiri[]
}

/** Bir firmanın ham tutarları (kuruş, Konsinye + Peşin birlikte) — süzgeçsiz Borçlar satırıyla aynı rakamlar */
export interface PanoAcilSatiri {
  firm_id: string
  kod: string
  ad: string
  sorumlu: string | null
  /** vade < bugün VE kalan > 0 */
  gecikmis: number
  gecikmis_vadeli: number
  gecikmis_pesin: number
  /** Σ kalan × gecikme günü (kuruş × gün) */
  gecikme_yuku: number
  /** en eski gecikmiş vade; gecikmişi yoksa null */
  en_eski: string | null
  /** bugün dahil 7 gün içinde vadesi gelen kalan */
  gun7: number
  toplam_kalan: number
  /** firmanın borcuna işlenmiş son ödemenin günü (Türkiye); yoksa null */
  son_odeme: string | null
}

/** Bir vade penceresi üçlüsü: gecikmiş (vade < bugün ve kalan > 0), bugün dahil 7 gün ve 30 gün içinde vadesi gelen kalan */
export interface PanoVadePenceresi {
  gecikmis: number
  gun7: number
  gun30: number
}

/**
 * 0012: `vade` ile aynı pencereler, iki taraf birlikte. Üstteki üç rakam = VADELI + PESIN;
 * `taraflar.VADELI` eski `vade` ile aynıdır. İki taraf da her zaman yer alır (taksiti yoksa sıfır).
 */
export interface PanoVadeTum extends PanoVadePenceresi {
  taraflar: Record<BorcTarafi, PanoVadePenceresi>
}

export interface PanoKategori {
  kod: string
  ad: string
  kisa_ad: string | null
  renk: string
  taraf: Taraf
  sira: number
  aktif: boolean
  panoda_kart: boolean
  acik: number
  gecikmis: number
  firma: number
}

export function panoOzeti(supabase: SupabaseClient, bugun = todayISO()): Promise<PanoOzeti> {
  return rpc<PanoOzeti>(supabase, 'rpc_pano_ozeti', { p_bugun: bugun })
}

// ---------------------------------------------------------------------------
// Firma listesi
// ---------------------------------------------------------------------------
export interface FirmaListeSatiri {
  id: string
  kod: string
  ad: string
  sehir: string | null
  sorumlu: string | null
  oto: boolean
  pesin: number
  vadeli: number
  alacak: number
  /** bugüne göre gecikmiş kalan — yalnız Konsinye (VADELI) tarafı */
  gecikmis: number
  /** kalanı olan ilk vade — yalnız Konsinye (VADELI) tarafı */
  ilk_vade: string | null
  /** 0012: gecikmiş kalan, Konsinye + Peşin birlikte (vade < bugün ve kalan > 0) */
  gecikmis_tum?: number
  /** 0012: gecikmis_tum'un Peşin kısmı (gecikmis_tum − gecikmis_pesin = gecikmis) */
  gecikmis_pesin?: number
  /** 0012: kalanı olan ilk vade, taraf ayırmadan; açık taksit yoksa null */
  ilk_vade_tum?: string | null
}

export function firmaListesi(supabase: SupabaseClient, bugun = todayISO()): Promise<FirmaListeSatiri[]> {
  return rpc<FirmaListeSatiri[]>(supabase, 'rpc_firma_listesi', { p_bugun: bugun }).then((r) => r ?? [])
}

// ---------------------------------------------------------------------------
// Firma detayı
// ---------------------------------------------------------------------------
export interface BalanceRow {
  pesin_open_eur_cents: number
  vadeli_open_eur_cents: number
  vadeli_overdue_eur_cents: number
  credit_eur_cents: number
  next_due_date: string | null
  total_debt_eur_cents: number
  total_paid_eur_cents: number
}

export interface FirmaDetayIrsaliye {
  id: string
  fis_no: string
  invoice_date: string
  belge_no_raw: string
  odeme_plani_raw: string
  plan_override_note: string | null
  sale_type: string
  sale_type_auto: string
  sale_type_override: string | null
  suggested_sale_type: string | null
  amount_eur_cents: number | null
  amount_eur_cents_override: number | null
  amount_tl: number | null
  plan_parse_status: string
  plan_parse_note: string | null
  is_31_12: boolean
  is_cancelled: boolean
  cancel_reason: string | null
  excluded_override: boolean | null
  is_excluded_firm: boolean
  is_allocatable: boolean
  needs_review: boolean
  raw_changed_after_override: boolean
  is_iade: boolean
  turu_raw: string
}

export interface FirmaDetayTaksit {
  id: string
  invoice_id: string
  seq: number
  side: string
  due_date: string
  amount_eur_cents: number
  remaining_eur_cents: number | null
  source: string
  no_date_flag: boolean
}

export interface FirmaDetayOdeme {
  id: string
  islem_kodu: string
  sheet_side: string
  islem_tarihi: string | null
  gelen_tl: number | null
  doviz_eur_cents: number | null
  /** 0008: yönetimin elle girdiği EUR; varsa hesapta bu kullanılır */
  doviz_eur_cents_override?: number | null
  kur: number | null
  aciklama: string | null
  kayit_durumu: string | null
  is_alc: boolean
  is_kdv: boolean
  allocatable: boolean
}

export interface FirmaDetayTahsis {
  payment_id: string
  installment_id: string
  invoice_id: string
  amount_eur_cents: number
}

export interface FirmaDetay {
  firma: {
    id: string
    code_norm: string
    code_raw: string
    name: string
    segment: string | null
    city: string | null
    phone: string | null
    pazarlamaci_email: string | null
    is_auto_created: boolean
  }
  run_id: string | null
  bakiye: BalanceRow | null
  irsaliyeler: FirmaDetayIrsaliye[]
  taksitler: FirmaDetayTaksit[]
  odemeler: FirmaDetayOdeme[]
  tahsisler: FirmaDetayTahsis[]
  /** 0007: kategori etiketleri, renkleri ve davranışları */
  kategoriler?: KategoriMeta[]
}

/** Firma görünmüyorsa (yok ya da yetki dışı) null. */
export function firmaDetay(supabase: SupabaseClient, firmId: string): Promise<FirmaDetay | null> {
  return rpc<FirmaDetay | null>(supabase, 'rpc_firma_detay', { p_firm_id: firmId })
}

// ---------------------------------------------------------------------------
// Borçlar takvimi (iki taraf birlikte ya da tek taraf)
// ---------------------------------------------------------------------------
/** 0012: süzgeçli görünümün bir tarafı */
export interface TakvimTarafOzeti {
  borc: number
  odenen: number
  kalan: number
  gecikmis: number
  yakin_7: number
  yas_gelmemis: number
  yas_1_30: number
  yas_31_60: number
  yas_61_90: number
  yas_90p: number
  /** açık borcu olan firma sayısı */
  firma: number
}

/** 0012: seçili ayın bir tarafı — alanlar `ay_ozet` ile aynıdır */
export interface TakvimAyTarafOzeti {
  borc: number
  odeme: number
  kalan: number
  gecikmis: number
}

export interface TakvimVerisi {
  run_id: string | null
  /** Tüm aylar (taraf ve kategori süzgeci uygulanmış) */
  ozet: {
    toplam_borc: number
    toplam_odenen: number
    toplam_kalan: number
    /** bugüne göre vadesi geçmiş kalan */
    gecikmis: number
    /** bugün dahil 7 gün içinde vadesi gelen kalan */
    yakin_7: number
    tarihsiz_adet: number
    /** bugün − vade ≤ 30 (vadesi gelmemiş dahil; önceki sürüm için) */
    yas_0_30: number
    yas_31_60: number
    yas_61_90: number
    yas_90p: number
    /** 0008: vadesi gelmemiş (vade ≥ bugün) */
    yas_gelmemis?: number
    /** 0008: 1–30 gün gecikmiş */
    yas_1_30?: number
    /** 0012: taraf kırılımı; satırı olmayan taraf yer almaz */
    taraflar?: Partial<Record<BorcTarafi, TakvimTarafOzeti>>
  } | null
  /** Yalnız seçili ay */
  ay_ozet: { borc: number; odeme: number; kalan: number; gecikmis: number } | null
  /**
   * 0012: seçili ayın taraf kırılımı (ay_ozet ile aynı ay ve aynı süzgeçler). O ayda satırı olmayan
   * taraf yer almaz (eksik taraf = 0); taraf verilmeyen çağrıda iki tarafın toplamı ay_ozet'tir.
   */
  ay_taraflar?: Partial<Record<BorcTarafi, TakvimAyTarafOzeti>>
  /** Verisi olan aylar — ay seçici için */
  aylar: Array<{ ay: string; borc: number; kalan: number }>
  /** Seçili taraftaki tipler (kategori süzgecinden bağımsız) */
  kategoriler: Array<{ kod: string; borc: number; kalan: number; gecikmis: number; firma: number }>
  /** 0012: taraftan ve süzgeçten bağımsız kategori × taraf toplamları — süzgeç düğmeleri için */
  kategoriler_tum?: Array<{ kod: string; taraf: BorcTarafi; borc: number; kalan: number; gecikmis: number; firma: number }>
  firmalar: TakvimFirmaSatiri[]
  /** 0007: kategori etiketleri, renkleri ve süzgeç ayarları */
  kategori_meta?: KategoriMeta[]
  /**
   * 0013: app_settings.pano_acil kaydı olduğu gibi (kayıt yoksa null). Anahtarın YOKLUĞU göçün
   * uygulanmadığını gösterir (=== undefined): satırlarda gecikme_yuku / yakin_7 / son_odeme de yoktur.
   */
  acil_ayar?: unknown
}

/**
 * Borçlar takvimi — tek ağ turu (rpc_takvim; son tanım 0013_pano_acil.sql).
 * `side` null ise Konsinye ve Peşin tarafı birlikte gelir.
 */
export function takvim(
  supabase: SupabaseClient,
  side: BorcTarafi | null,
  ay: string,
  kategori: string | null = null,
  bugun = todayISO(),
): Promise<TakvimVerisi> {
  const { bas, son } = ayAraligiHesapla(ay)
  return rpc<TakvimVerisi>(supabase, 'rpc_takvim', {
    p_side: side,
    p_ay_bas: bas,
    p_ay_son: son,
    p_bugun: bugun,
    p_kategoriler: kategori ? [kategori] : null,
  })
}

/** Gecikmiş borcun vade ayı × firma × taraf dökümü — istek üzerine (0012, rpc_gecikme_dokumu). */
export function gecikmeDokumu(supabase: SupabaseClient, k: DokumKapsami): Promise<GecikmeVerisi> {
  return rpc<GecikmeVerisi>(supabase, 'rpc_gecikme_dokumu', {
    p_bugun: k.bugun,
    p_side: k.taraf,
    p_kategoriler: k.kategoriler,
    p_firm_id: k.firmId,
    p_vade_bas: k.vadeBas,
    p_vade_son: k.vadeSon,
  })
}

/** Bir firmanın bir vade aralığındaki taksit kalemleri — istek üzerine (0012, rpc_taksit_kalemleri). */
export function taksitKalemleri(
  supabase: SupabaseClient,
  k: DokumKapsami & { firmId: string },
  yalnizGecikmis: boolean,
): Promise<KalemVerisi> {
  return rpc<KalemVerisi>(supabase, 'rpc_taksit_kalemleri', {
    p_bugun: k.bugun,
    p_firm_id: k.firmId,
    p_vade_bas: k.vadeBas,
    p_vade_son: k.vadeSon,
    p_side: k.taraf,
    p_kategoriler: k.kategoriler,
    p_yalniz_gecikmis: yalnizGecikmis,
  })
}

// ---------------------------------------------------------------------------
// İnceleme kuyruğu
// ---------------------------------------------------------------------------
export interface IncelemeIrsaliye {
  id: string
  fis_no: string
  firm_id: string
  firm_code: string
  firm_name: string
  invoice_date: string
  belge_no_raw: string
  odeme_plani_raw: string
  plan_override_note: string | null
  amount_eur_cents: number | null
  sale_type: string
  suggested_sale_type: string | null
  classify_reason: string | null
  plan_parse_status: string
  plan_parse_note: string | null
  is_31_12: boolean
  is_cancelled: boolean
  is_excluded_firm: boolean
  excluded_override: boolean | null
  fisno_nonstandard: boolean
  needs_review: boolean
  raw_changed_after_override: boolean
  is_iade: boolean
  turu_raw: string
  sale_type_override: string | null
  is_allocatable: boolean
}

export interface IncelemeTarihsiz {
  installment_id: string
  firm_id: string
  firm_code: string
  firm_name: string
  fis_no: string
  due_date: string
  remaining_eur_cents: number
}

/** 0008: EUR tutarı olmayan (hesaba giremeyen) ya da elle tutarı dosyayla çelişen ödeme */
export interface IncelemeOdeme {
  id: string
  islem_kodu: string
  firm_id: string
  firm_code: string
  firm_name: string
  islem_tarihi: string | null
  sheet_side: string
  gelen_tl: number | null
  kur: number | null
  toplam_tl: number | null
  aciklama: string | null
  is_kdv: boolean
  doviz_eur_cents: number | null
  doviz_eur_cents_override: number | null
  /** eksik: hesapta tutar yok · cakisma: elle girilen tutar dosyadakinden farklı */
  durum: 'eksik' | 'cakisma'
  /** ödemenin kendi kuru; yoksa ±7 gündeki ödemelerin ortalama kuru */
  oneri_kur: number | null
}

export interface IncelemeVerisi {
  irsaliyeler: IncelemeIrsaliye[]
  tarihsiz: IncelemeTarihsiz[]
  /** 0007: atama seçenekleri */
  kategoriler?: KategoriMeta[]
  /** 0008: EUR'suz ve çelişen ödemeler */
  odemeler?: IncelemeOdeme[]
}

export function incelemeVerisi(supabase: SupabaseClient): Promise<IncelemeVerisi> {
  return rpc<IncelemeVerisi>(supabase, 'rpc_inceleme')
}

// ---------------------------------------------------------------------------
// Yönetim paneli (0007)
// ---------------------------------------------------------------------------
export interface YonetimOzeti {
  kullanicilar: { toplam: number; aktif: number; yonetici: number; tahsilat_yoneticisi: number; pazarlamaci: number }
  firmalar: { toplam: number; takip_disi: number; sorumlusuz: number; sorumlu_eslesmeyen: number }
  /** Firmalarda yazılı ama aktif kullanıcıyla eşleşmeyen sorumlu e-postaları */
  eslesmeyen_sorumlular: string[]
  son_kosu: {
    started_at: string
    finished_at: string | null
    triggered_by: string | null
    trigger_kind: string
    kdv_eslesmeyen: number | null
    kdv_eslesen: number | null
  } | null
  saglik: { siniflandirilmamis: number; siniflandirilmamis_tutar: number; inceleme: number; cakisma: number; plan_okunamadi: number }
  tarihsiz_taksit: number
  /** 0008: EUR tutarı olmadığı için hesaba giremeyen ödemeler */
  odeme_eur_eksik?: { adet: number; gelen_tl: number }
  son_aktarimlar: Array<{
    id: string
    kind: string
    filename: string | null
    uploaded_by: string | null
    status: string
    created_at: string
    committed_at: string | null
    stats: Record<string, unknown> | null
  }>
  son_degisiklikler: Array<{
    id: number
    actor_email: string | null
    entity_type: string
    entity_id: string
    action: string
    field: string | null
    created_at: string
  }>
  kategoriler: Array<{ kod: string; ad: string; renk: string; taraf: Taraf; aktif: boolean; acik: number; gecikmis: number }>
}

/** Staff değilse null (fonksiyon içeride denetler). */
export function yonetimOzeti(supabase: SupabaseClient, bugun = todayISO()): Promise<YonetimOzeti | null> {
  return rpc<YonetimOzeti | null>(supabase, 'rpc_yonetim_ozeti', { p_bugun: bugun })
}

export interface KategoriKullanimi extends KategoriMeta {
  updated_at: string | null
  updated_by: string | null
  /** Bu kategorideki (etkin tipi bu olan) irsaliye sayısı */
  irsaliye: number
  /** Bunlardan hesaba/tahsise giren */
  tahsisteki: number
  /** Elle (override) bu kategoriye atanmış olan */
  elle: number
  firma: number
  tutar: number
  /** Elle taksit girilmiş irsaliye sayısı */
  elle_taksitli: number
  /** Açık (ödenmemiş) borç, kuruş */
  acik: number
  /** Bu kategoriyi hedefleyen kural sayısı */
  kural: number
}

export interface KategoriYonetimi {
  kategoriler: KategoriKullanimi[]
  kurallar: Kural[]
}

export function kategoriYonetimi(supabase: SupabaseClient): Promise<KategoriYonetimi> {
  return rpc<KategoriYonetimi>(supabase, 'rpc_kategori_yonetimi')
}

// ---------------------------------------------------------------------------
// Bakiye tablosu, veri tazeliği, sorumlu atama (0009)
// ---------------------------------------------------------------------------
/** Yalnız tarihler — her role açık (0009: veri_tazeligi) */
export interface VeriTazeligi {
  son_irsaliye_yukleme: string | null
  son_odeme_yukleme: string | null
  /** 31/12 kayıtları hariç en son irsaliye tarihi (ISO gün) */
  son_irsaliye_tarihi: string | null
  /** En son ödeme tarihi (Türkiye günü, ISO) */
  son_odeme_tarihi: string | null
  son_hesap: string | null
}

export function veriTazeligi(supabase: SupabaseClient): Promise<VeriTazeligi> {
  return rpc<VeriTazeligi>(supabase, 'veri_tazeligi')
}

export interface BakiyeVerisi {
  run_id: string | null
  tazelik: VeriTazeligi | null
  firmalar: BakiyeFirma[]
  hucreler: BakiyeHucreSatiri[]
  /** yalnız p_dokum = true iken dolu */
  dokum: BakiyeDokumSatiri[] | null
  alacaklar: Array<{ firm_id: string; kod: string; ad: string; sorumlu: string | null; alacak: number }>
  kategoriler: KategoriMeta[]
}

/** Bakiye tablosu verisi — tek tur; RLS: pazarlamacı yalnız kendi firmaları. taraf = null → iki taraf. */
export function bakiyeVerisi(supabase: SupabaseClient, taraf: 'PESIN' | 'VADELI' | null, dokum = false): Promise<BakiyeVerisi> {
  return rpc<BakiyeVerisi>(supabase, 'rpc_bakiye_verisi', { p_side: taraf, p_dokum: dokum })
}

export interface SorumluSecenekleri {
  kullanicilar: Array<{ email: string; ad: string | null; rol: string; aktif: boolean }>
  /** Firmalarda yazılı sorumlu e-postaları ve firma sayıları */
  kullanilan: Array<{ email: string; firma: number }>
}

/** Staff değilse null (fonksiyon içeride denetler). */
export function sorumluSecenekleri(supabase: SupabaseClient): Promise<SorumluSecenekleri | null> {
  return rpc<SorumluSecenekleri | null>(supabase, 'rpc_sorumlu_secenekleri')
}

// ---------------------------------------------------------------------------
// Tahsilat Durum Raporu (0010)
// ---------------------------------------------------------------------------
/** [firma_id, 'YYYY-AA' | null (tarihsiz ödeme), borca işlenen tutar, ayın son ödeme günü] */
export type RaporTahsilatSatiri = [string, string | null, number, string | null]

export interface RaporVerisi {
  /** iki taraf (PESIN + VADELI), dökümsüz */
  bakiye: BakiyeVerisi
  /** güncel hesabın tahsisleri: firma × ödeme ayı */
  tahsilat: RaporTahsilatSatiri[]
  pano: PanoOzeti
  /** yönetim dışındaki rollere null */
  yonetim: YonetimOzeti | null
}

/** PDF raporun bütün verisi — tek tur; RLS: pazarlamacı yalnız kendi firmaları. */
export function raporVerisi(supabase: SupabaseClient, bugun = todayISO()): Promise<RaporVerisi> {
  return rpc<RaporVerisi>(supabase, 'rpc_rapor_verisi', { p_bugun: bugun })
}

// ---------------------------------------------------------------------------
// Günlük yedek ve irsaliye uyarısı (0015)
// ---------------------------------------------------------------------------
/** Pano "Günlük işler" kartı ve uyarı penceresi; yönetim rolü değilse null. Alıcı adresi dönmez. */
export function gunlukIsler(supabase: SupabaseClient, bugun = todayISO()): Promise<GunlukIsler | null> {
  return rpc<GunlukIsler | null>(supabase, 'rpc_gunluk_isler', { p_gun: bugun })
}

/** Yönetim → "Yedek ve hatırlatmalar" ekranı; yönetici değilse null. */
export function yedekYonetimi(supabase: SupabaseClient): Promise<YedekYonetimi | null> {
  return rpc<YedekYonetimi | null>(supabase, 'rpc_yedek_yonetimi')
}
