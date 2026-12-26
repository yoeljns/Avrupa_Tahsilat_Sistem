// Saf yardımcı (bileşen dosyasından ayrı): uçlar ve testler JSX yüklemeden kullanır.
// Bileşen tarafı: src/components/MigrationNeeded.tsx (gocEksikMi'yi sayfalar için dışa verir).

/**
 * PostgREST'in "nesne şema önbelleğinde yok" kodları: fonksiyon (PGRST202), tablo / görünüm
 * (PGRST205). PostgreSQL'in 42883 / 42P01 / 42703 kodları bilerek burada değil: aynı kodlar
 * sorgu hatalarını da taşır ("operator does not exist", "missing FROM-clause entry"); o
 * hatalar aşağıdaki ileti biçimleriyle tanınır ("function / relation / column … does not exist").
 */
const EKSIK_NESNE_KODLARI = new Set(['PGRST202', 'PGRST205'])

/** src/lib/queries.ts hata kodunu fırlattığı iletinin SONUNA parantez içinde ekler: "rpc_x: … (PGRST202)". */
const SONDAKI_KOD = /\(([0-9A-Z]+)\)\s*$/

/**
 * Supabase 'tablo / görünüm / fonksiyon / kolon yok' hatası mı? (göç eksik)
 *
 * Kod TAM eşleşmeyle aranır: hata nesnesinin `code` alanı ya da queries.ts'in iletinin sonuna
 * eklediği kod (iletinin içinde rastgele geçen "PGRST202" sayılmaz). Kodu taşımayan iletiler
 * (ör. src/lib/db.ts → fetchAll yalnız metni fırlatır) ileti biçimleriyle tanınır.
 *
 * İletide "schema cache" sözünün geçmesi YETMEZ: PostgREST'in geçici PGRST002 hatası ("Could
 * not query the database for the schema cache. Retrying.") ve başka her sunucu hatası (zaman
 * aşımı, yetki, ağ) olağan hata yoluna düşer. Yoksa göçleri tam bir veritabanında, kısa bir
 * kesintide "veritabanı güncellemesi gerekli" denirdi.
 */
export function isMissingRelationError(e: unknown): boolean {
  const nesne = typeof e === 'object' && e !== null ? (e as { message?: unknown; code?: unknown }) : null
  const msg = typeof nesne?.message === 'string' ? nesne.message : String(e)
  const kodlar = [nesne?.code, SONDAKI_KOD.exec(msg)?.[1]]
  return (
    kodlar.some((k) => typeof k === 'string' && EKSIK_NESNE_KODLARI.has(k)) ||
    /relation .* does not exist/i.test(msg) ||
    /could not find the table/i.test(msg) ||
    /could not find .* in the schema cache/i.test(msg) ||
    /could not find the function/i.test(msg) ||
    /function .* does not exist/i.test(msg) ||
    /column .* does not exist/i.test(msg)
  )
}

/**
 * Fonksiyon VAR ama göçü eksik: 0012 öncesi rpc_takvim iki tarafı birlikte veremez; taraf
 * verilmeyince (NULL) kendi girdi denetimi bu iletiyle reddeder. 0012'de NULL "iki taraf"
 * demektir, ileti yalnız geçersiz bir değerle gelir ("geçersiz taraf HEPSI") — o bir istek
 * hatasıdır, göç eksik sayılmaz. (Eski fonksiyonun gerçek iletisiyle: takvim.int.test.ts)
 */
const ESKI_TAKVIM_ILETISI = /rpc_takvim: geçersiz taraf NULL/

/** Veritabanındaki rpc_takvim 0012 öncesinin sürümü mü? (hatadan anlaşılır) */
export function eskiTakvimFonksiyonuMu(e: unknown): boolean {
  const ileti = typeof e === 'object' && e !== null ? (e as { message?: unknown }).message : e
  return typeof ileti === 'string' && ESKI_TAKVIM_ILETISI.test(ileti)
}

/**
 * Sayfalar ve uçlar için: göç eksikse true döner VE asıl hatayı sunucu günlüğüne yazar.
 * Kullanıcı bu durumda hata yerine "Veritabanı güncellemesi gerekli" kartını (uçlarda 503)
 * görür; asıl ileti başka hiçbir yere düşmez. Günlükte durmazsa hangi nesnenin eksik olduğu,
 * tanının doğru olup olmadığı sonradan anlaşılamaz. `yer` günlük satırının başıdır (sayfa /
 * uç adı). Göç eksik değilse hiçbir şey yazmaz: o hata olağan yolundan (throw / 500) gider.
 */
export function gocEksikMi(yer: string, e: unknown): boolean {
  if (!isMissingRelationError(e) && !eskiTakvimFonksiyonuMu(e)) return false
  console.error(`${yer} (göç eksik):`, e)
  return true
}

/**
 * Sayfanın EK verisi: ana okumanın YANINDA (aynı Promise.all içinde) istenir; alınamaması sayfayı
 * bozmaz. Üç hal birbirinden ayrılır, çünkü ekranda farklı görünür:
 *   * { veri, hata: false }        → bölüm çizilir
 *   * { veri: null, hata: false }  → göçü henüz uygulanmamış: bölüm hiç görünmez
 *   * { veri: null, hata: true }   → o an alınamadı: bölüm yerinde "alınamadı" yazar. Sessizce
 *                                    gizlenseydi kullanıcı "kayıt yok" sanırdı.
 */
export type EkVeri<T> = { veri: T; hata: false } | { veri: null; hata: boolean }

/** Bölüm yerinde gösterilecek yazı (`hata: true` iken) */
export const EK_VERI_ALINAMADI = 'Bu bölüm şu anda alınamadı. Sayfayı yenileyip tekrar deneyin.'

export async function ekVeri<T>(yer: string, istek: Promise<T>): Promise<EkVeri<T>> {
  try {
    return { veri: await istek, hata: false }
  } catch (e) {
    if (gocEksikMi(yer, e)) return { veri: null, hata: false }
    console.error(`${yer} (ek veri alınamadı):`, e)
    return { veri: null, hata: true }
  }
}
