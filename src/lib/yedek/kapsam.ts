/**
 * kapsam.ts — "Tam veri" yedeğine hangi tablolar girer?
 *
 * YENİ TABLO EKLEYEN HER GÖÇ bu iki listeden birine yazılır (yedekVeri.int.test.ts, listelerde
 * olmayan tabloyu yakalar). Sıra, geri yükleme sırasıdır: başvurulan tablo başvurandan önce gelir.
 * Geri yükleme betiği (betikler/geri-yukle.mjs) sırayı ve kuralları dosyanın "Tablolar"
 * sayfasından okur; bu listeyi bilmesi gerekmez.
 */

export type GeriYukleme =
  /** Hedefte boş olmalı; satırlar olduğu gibi eklenir */
  | 'ekle'
  /** Göçler satır ekler: aynı anahtar güncellenir, yedekte olmayan satır kaldırılır */
  | 'degistir'
  /** Hedefin kendi satırları kalır (veritabanının etiketi gibi): aynı anahtar güncellenir */
  | 'guncelle'
  /** Yalnız bilgi: elle yeniden açılır (hesaplar kimlik sunucusuna bağlıdır) */
  | 'bilgi'

export interface YedekTablosu {
  tablo: string
  aciklama: string
  geriYukleme: GeriYukleme
}

export const YEDEK_TABLOLARI: readonly YedekTablosu[] = [
  { tablo: 'profiles', aciklama: 'Kullanıcılar (ad, e-posta, rol)', geriYukleme: 'bilgi' },
  { tablo: 'sale_categories', aciklama: 'Satış kategorileri', geriYukleme: 'degistir' },
  { tablo: 'sale_category_rules', aciklama: 'Tanıma kuralları', geriYukleme: 'degistir' },
  { tablo: 'firms', aciklama: 'Firmalar ve sorumluları', geriYukleme: 'ekle' },
  { tablo: 'excluded_firm_codes', aciklama: 'Takip dışı firmalar', geriYukleme: 'degistir' },
  { tablo: 'import_batches', aciklama: 'İçe aktarımlar', geriYukleme: 'ekle' },
  { tablo: 'invoices', aciklama: 'İrsaliyeler', geriYukleme: 'ekle' },
  { tablo: 'installments', aciklama: 'Taksitler', geriYukleme: 'ekle' },
  { tablo: 'payments', aciklama: 'Ödemeler', geriYukleme: 'ekle' },
  { tablo: 'app_settings', aciklama: 'Uygulama ayarları', geriYukleme: 'guncelle' },
  { tablo: 'gunluk_ayar', aciklama: 'Yedek ve hatırlatma ayarları', geriYukleme: 'degistir' },
  { tablo: 'audit_log', aciklama: 'Denetim kaydı', geriYukleme: 'ekle' },
]

/** Bilerek dışarıda kalan tablolar ve nedenleri */
export const YEDEK_DISI: Readonly<Record<string, string>> = {
  login_attempts: 'giriş denemeleri (güvenlik kaydı)',
  password_resets: 'geçici şifrelerin özetleri',
  recon_runs: 'hesap: "Yeniden Hesapla" ile yeniden oluşur',
  allocations: 'hesap: "Yeniden Hesapla" ile yeniden oluşur',
  firm_balances: 'hesap: "Yeniden Hesapla" ile yeniden oluşur',
  firm_side_balances: 'hesap: "Yeniden Hesapla" ile yeniden oluşur',
  firm_recalc_marks: 'hesap sırasında kullanılan geçici işaretler',
  import_rows: 'içe aktarma önizlemesinin geçici satırları',
  yedekler: 'yedeklerin kendi kaydı (dosyaları bu sunucuda durur)',
  uyari_yanitlari: 'uyarı penceresinde basılan düğmeler',
}

/**
 * app_settings'te veritabanının KENDİSİNE ait kayıtlar: yedeğe girmez. Geri yüklenselerdi yeni
 * veritabanı olmayan bir hesaba bakar, kurulum sihirbazı kapalı kalır ya da test etiketi değişirdi.
 */
export const VERITABANINA_AIT_AYARLAR: readonly string[] = ['current_recon_run', 'nightly_run_day', 'ortam', 'setup_completed']

/** rpc_yedek_verisi çıktısı */
export type YedekVerisi = Record<string, { sutunlar: string[]; satirlar: unknown[][] }>

/** Veritabanına ait ayarları çıkarır (girdi değişmez). */
export function kapsamDisiniCikar(veri: YedekVerisi): YedekVerisi {
  const ayar = veri.app_settings
  if (!ayar) return veri
  const anahtar = ayar.sutunlar.indexOf('key')
  return { ...veri, app_settings: { ...ayar, satirlar: ayar.satirlar.filter((s) => !VERITABANINA_AIT_AYARLAR.includes(String(s[anahtar]))) } }
}

/** Satırları sütun adlı nesnelere çevirir. */
export function nesneler(tablo: { sutunlar: string[]; satirlar: unknown[][] }): Record<string, unknown>[] {
  return tablo.satirlar.map((s) => Object.fromEntries(tablo.sutunlar.map((ad, i) => [ad, s[i]])))
}
