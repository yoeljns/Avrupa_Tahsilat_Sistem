import { TARAF_ADI, type BorcTarafi } from './adres'

// Borçlar sayfasının (takvim sekmesi) ekran kuralları — SAF modül (sunucu + test).
//   * Başlığın altındaki cümlede "neye bakılıyor" sözü: adres çubuğundaki süzgeci izler.
//   * Özet ve yaşlandırma kutularının Konsinye / Peşin alt satırı: ne zaman yazılır, hangi
//     tutarlarla.
// Tutarlar tam kuruştur; burada hesap yapılmaz, yalnız seçilir.

// ---------------------------------------------------------------------------
// Başlık cümlesi
// ---------------------------------------------------------------------------
/**
 * Başlığın altındaki cümlede kapsamı anlatan söz — süzgeci izler:
 *   süzgeç yok        → "Konsinye ve Peşin birlikte"
 *   taraf             → "yalnız Konsinye tarafı"
 *   kategori          → "yalnız Konsinye Peşin kategorisi"
 *   taraf + kategori  → "yalnız Peşin tarafındaki Peşin kategorisi" (eski yer imleri ikisini
 *                       birlikte taşıyabilir)
 * `kategoriAdi` seçili kategorinin ekrandaki adıdır (kategoriEtiketi); kategori seçili değilse
 * null. "tarafı" / "kategorisi" sözleri bilerek yazılır: "Konsinye" hem bir tarafın hem bir
 * kategorinin adıdır.
 */
export function kapsamSozu(taraf: BorcTarafi | null, kategoriAdi: string | null): string {
  if (taraf && kategoriAdi) return `yalnız ${TARAF_ADI[taraf]} tarafındaki ${kategoriAdi} kategorisi`
  if (taraf) return `yalnız ${TARAF_ADI[taraf]} tarafı`
  if (kategoriAdi) return `yalnız ${kategoriAdi} kategorisi`
  return `${TARAF_ADI.VADELI} ve ${TARAF_ADI.PESIN} birlikte`
}

// ---------------------------------------------------------------------------
// Kutuların Konsinye / Peşin alt satırı
// ---------------------------------------------------------------------------
/**
 * Görünümde iki tarafın da satırı var mı? `taraflar` rpc_takvim'in `ozet.taraflar` anahtarıdır:
 * satırı olmayan taraf orada yer almaz; sayfa tek tarafa süzülmüşse yalnız o taraf gelir.
 */
export function ikiTarafVar(taraflar: Partial<Record<BorcTarafi, object>> | null | undefined): boolean {
  return !!taraflar?.VADELI && !!taraflar?.PESIN
}

/** Bir kutunun alt satırı: taraf başına tutar (kuruş) */
export type KutuKirilimi = Record<BorcTarafi, number>

/**
 * Bir özet / yaşlandırma kutusunun altındaki Konsinye / Peşin satırı; yazılmayacaksa null.
 * Sayfadaki BÜTÜN kutular (tüm aylar, seçili ay, yaşlandırma) aynı kuralı izler:
 *   * Yalnız görünümde iki tarafın da satırı varken yazılır (`ikiTaraf` = ikiTarafVar): sayfa
 *     tek tarafa süzülmüşse ya da veride tek taraf varsa kırılım bilgi taşımaz.
 *   * Kutunun rakamı (`toplam`) 0 ise yazılmaz.
 *   * `taraflar` yoksa yazılmaz: veritabanı bu kırılımı vermiyordur (anahtarı henüz taşımayan
 *     sürüm — ör. `ay_taraflar`). Yokluk `undefined` ile sınanır; boş nesne ({}) yokluk DEĞİLDİR.
 *   * Yazılıyorsa İKİ taraf da yazılır; o rakamda payı olmayan (ör. o ayda satırı olmayan)
 *     taraf 0'dır.
 * `taraflar` kutunun rakamının taraf başına karşılığını taşır (`ozet.taraflar` ya da
 * `ay_taraflar`), `alan` o rakamın oradaki adıdır.
 */
export function kutuKirilimi<T extends { [K in keyof T]: number }>(
  ikiTaraf: boolean,
  toplam: number,
  taraflar: Partial<Record<BorcTarafi, T>> | null | undefined,
  alan: keyof T,
): KutuKirilimi | null {
  if (!ikiTaraf || toplam === 0 || taraflar === undefined || taraflar === null) return null
  return { VADELI: taraflar.VADELI?.[alan] ?? 0, PESIN: taraflar.PESIN?.[alan] ?? 0 }
}
