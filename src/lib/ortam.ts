/**
 * ortam.ts — Bu yayın NEREDE çalışıyor ve HANGİ veriye bağlı olduğunu söylüyor?
 * Saf fonksiyonlar: ara katmanda (Edge) da çalışır, veritabanına gitmez.
 *
 * NEDEN: önizleme yayınları (her gönderimde Vercel'in kurduğu deneme adresleri) ayrı bir
 * test veritabanı bağlanmadıkça CANLI veritabanını kullanır. Denenmemiş bir sürümün canlı
 * veriye yazması istenmez: önizleme canlı veriyi yalnız OKUR.
 *
 *  - Yayın `canli`    : Vercel'in üretim yayını. Kilit yok.
 *  - Yayın `onizleme` : Vercel'deki diğer her yayın. Veri "test" olarak beyan edilmedikçe
 *                       durum değiştiren her istek reddedilir (bkz. src/middleware.ts).
 *  - Yayın `yerel`    : Vercel dışı (geliştiricinin bilgisayarı, test düzeneği). Kilit yok.
 *
 * Beyan tek başına yetmez: `VERI_ORTAMI=test` yazılmış bir önizleme yanlışlıkla canlı
 * veritabanına bağlıysa onu veritabanının KENDİ etiketi ele verir (bkz. ortamDogrula.ts).
 */

export type Yayin = 'canli' | 'onizleme' | 'yerel'
export type Veri = 'canli' | 'test'

export interface OrtamDegiskenleri {
  VERCEL?: string
  VERCEL_ENV?: string
  VERI_ORTAMI?: string
}

/**
 * Sürecin ortam değişkenleri. Adlar AÇIK yazılır: ara katman derlenirken yalnız böyle
 * okunan adlar yerine konur (`process.env` nesnesinin tamamına güvenilmez).
 */
function surecOrtami(): OrtamDegiskenleri {
  return { VERCEL: process.env.VERCEL, VERCEL_ENV: process.env.VERCEL_ENV, VERI_ORTAMI: process.env.VERI_ORTAMI }
}

/**
 * Yayının türü. KAPALIYA DÜŞER: Vercel'de çalışıp "production" olduğu kesin olmayan her
 * yayın (preview, development, boş ya da tanınmayan değer) önizleme sayılır.
 */
export function yayinOrtami(env: OrtamDegiskenleri = surecOrtami()): Yayin {
  const vercelOrtami = (env.VERCEL_ENV ?? '').trim().toLowerCase()
  if (vercelOrtami === 'production') return 'canli'
  if (vercelOrtami !== '' || (env.VERCEL ?? '').trim() !== '') return 'onizleme'
  return 'yerel'
}

/** Yayının bağlı olduğunu SÖYLEDİĞİ veri. Üretim yayını her zaman canlı veridir. */
export function veriBeyani(env: OrtamDegiskenleri = surecOrtami()): Veri {
  if (yayinOrtami(env) === 'canli') return 'canli'
  return (env.VERI_ORTAMI ?? '').trim().toLowerCase() === 'test' ? 'test' : 'canli'
}

/**
 * Ara katmanın, isteği sayfaya / uca iletirken yazdığı başlık: KENDİ gördüğü yayın türü.
 * İstemcinin gönderdiği değer ara katmanda ezilir. Sunucu bu değeri kendi gördüğüyle
 * karşılaştırır (bkz. ortamDurumuHesapla): yazma kilidini uygulayan ara katmandır ve
 * ayrı bir çalışma ortamında (Edge) koşar; "önizleme" olduğunu göremiyorsa kilit de
 * çalışmıyordur.
 */
export const YAYIN_BASLIGI = 'x-ats-yayin'

const GUVENLI_YONTEMLER = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Kilit altında da çalışan uçlar: oturum açma ve kapama. Yollar öneksiz ve ÇÖZÜLMEMİŞ
 * haliyle, TAM eşleşmeyle karşılaştırılır: yüzde-kodlu ya da sonu "/" ile biten bir
 * yazım muaf sayılmaz (kapalıya düşer).
 */
export const KILIT_MUAF_YOLLAR: readonly string[] = ['/api/auth/login', '/api/auth/logout']

export interface KilitGirdisi {
  method: string
  /** Öneksiz yol ("/api/…") */
  yol: string
  yayin: Yayin
  beyan: Veri
}

/** Bu istek, canlı veriye bağlı bir önizlemede durum değiştirmeye mi çalışıyor? */
export function yazmaKilitli(g: KilitGirdisi): boolean {
  if (g.yayin !== 'onizleme' || g.beyan === 'test') return false
  if (GUVENLI_YONTEMLER.has(g.method.toUpperCase())) return false
  return !KILIT_MUAF_YOLLAR.includes(g.yol)
}

export const KILIT_ILETISI =
  'Bu bir önizleme: canlı veriye bağlı olduğu için kayıt, değişiklik ve içe aktarma kapalıdır. İşlemi canlı adreste yapın.'

/**
 * Yayını çalışamaz kılan tutarsızlık:
 *  - 'kilit'  : sunucu bu yayını önizleme olarak görüyor ama ara katman görmüyor → yazma
 *               kilidi uygulanmıyor olabilir;
 *  - 'etiket' : yayın "test verisi" diyor ama veritabanı test etiketi taşımıyor.
 */
export type OrtamSorunu = 'kilit' | 'etiket'

/** Ortamın, ara katman ve veritabanı etiketi de hesaba katılmış son hali (bkz. ortamDogrula.ts) */
export interface OrtamDurumu {
  yayin: Yayin
  /** Yayının GERÇEKTEN bağlı olduğu veri */
  veri: Veri
  yazma: 'acik' | 'kilitli'
  /** false → uygulama kapalı: sayfalar ve uçlar çalışmaz (bkz. auth.ts) */
  tutarli: boolean
  sorun: OrtamSorunu | null
}

/**
 * Sunucunun gördüğü yayın, ara katmanın gördüğü yayın (istek başlığından; yoksa null),
 * beyan ve veritabanının kendi etiketinden ortamın durumu.
 * `etiket` yalnız beyan "test" iken okunur; okunamadıysa null verilir (tutarsız sayılır).
 * Ara katmanın görüşü yalnız önizlemede aranır: kilidin koruduğu tek yer orasıdır;
 * üretim yayını bu denetim yüzünden kapanamaz.
 */
export function ortamDurumuHesapla(yayin: Yayin, beyan: Veri, etiket: Veri | null, araKatmanYayini: Yayin | null = yayin): OrtamDurumu {
  if (yayin === 'onizleme' && araKatmanYayini !== 'onizleme') {
    return { yayin, veri: 'canli', yazma: 'kilitli', tutarli: false, sorun: 'kilit' }
  }
  if (beyan !== 'test') {
    return { yayin, veri: 'canli', yazma: yayin === 'onizleme' ? 'kilitli' : 'acik', tutarli: true, sorun: null }
  }
  if (etiket === 'test') return { yayin, veri: 'test', yazma: 'acik', tutarli: true, sorun: null }
  return { yayin, veri: 'canli', yazma: 'kilitli', tutarli: false, sorun: 'etiket' }
}

export interface Serit {
  ton: 'uyari' | 'bilgi' | 'hata'
  baslik: string
  aciklama: string
}

/** Ekranın üstündeki ortam şeridi; canlıda ve sıradan yerel çalışmada yoktur. */
export function seritMetni(d: OrtamDurumu): Serit | null {
  if (d.sorun === 'kilit') {
    return {
      ton: 'hata',
      baslik: 'YAPILANDIRMA HATASI',
      aciklama:
        'Bu bir önizleme, ama yazma kilidinin çalıştığı doğrulanamadı. Canlı veriyi korumak için uygulama kapalıdır; kayıtlarınız için canlı adresi kullanın.',
    }
  }
  if (!d.tutarli) {
    return {
      ton: 'hata',
      baslik: 'YAPILANDIRMA HATASI',
      aciklama:
        'Bu yayın test verisine bağlı olduğunu bildiriyor ama veritabanı test olarak işaretli değil. Yeni kurulan bir test veritabanıysa kurulum sihirbazını çalıştırın; değilse veritabanı bağlantısını düzeltin. O zamana kadar uygulama kapalıdır.',
    }
  }
  if (d.veri === 'test') {
    return { ton: 'bilgi', baslik: 'TEST VERİSİ', aciklama: 'Bu ortamdaki firmalar, irsaliyeler ve ödemeler gerçek değildir.' }
  }
  if (d.yayin === 'onizleme') {
    return { ton: 'uyari', baslik: 'ÖNİZLEME', aciklama: 'Canlı veri gösteriliyor. Kayıt, değişiklik ve içe aktarma kapalıdır.' }
  }
  return null
}

export const TUTARSIZ_ORTAM_ILETISI =
  'Bu yayının ortam ayarları tutarsız (ayrıntı ekranın üstündeki uyarıda): önizleme kilidi doğrulanamadı ya da yayın test verisi bildirdiği halde veritabanı test olarak işaretli değil. Düzeltilene kadar uygulama kapalıdır.'
