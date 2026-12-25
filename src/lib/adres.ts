/**
 * adres.ts — Uygulamanın yayın adresi. Saf modül (Next bağımlılığı yok):
 * next.config.ts, ara katman, tarayıcı bileşenleri ve testler aynı değerleri buradan alır.
 *
 * Uygulama https://www.dayson.tech/tahsilat adresinde çalışır. Alan adı birden çok
 * projenindir; her proje kendi İLK YOLUNUN altındadır (bu uygulamanınki "/tahsilat",
 * bayi sipariş uygulamasınınki "/syonetim"). Alan adı sipariş projesine bağlıdır; o
 * proje "/tahsilat" altındaki her isteği bu projenin yayınına AKTARIR. Bu yüzden
 * sunucu, isteği genel adresle değil kendi vercel.app adresiyle görebilir: hiçbir
 * karar isteğin Host başlığına dayanmaz (bkz. guvenlik/genelKok.ts).
 *
 * Kurallar
 *  - Uygulamanın İÇİNDE adresler öneksizdir ("/firmalar"): <Link href>, router.push,
 *    redirect() (sayfalarda), usePathname(), request.nextUrl.pathname. Öneki çatı (Next)
 *    çıkışta ekler, girişte atar. Elle eklenirse "/tahsilat/tahsilat/…" olur.
 *  - Çatıdan GEÇMEYEN her adres öneki tamYol() ile alır: fetch, window.location,
 *    düz <a href>, çerez yolu.
 *  - Unutulanı __tests__/adres.test.ts yakalar (kaynak dosyaları tarar).
 */

/** Uygulamanın alan adındaki ilk yolu. next.config.ts bunu çatıya `basePath` olarak verir. */
export const TEMEL_YOL = '/tahsilat'

/** Canlı yayının genel kökü (şema + alan adı). */
export const CANLI_KOK = 'https://www.dayson.tech'

/**
 * Uygulamanın taşınmadan önce TEK BAŞINA yaşadığı adres. Canlı yayın hâlâ bu adla da
 * yanıt verir (alan adının sahibi olan proje istekleri buraya aktarır). Öneksiz eski
 * adresler (yer imleri) yalnız burada yeni adrese yönlendirilir.
 */
export const ESKI_ALAN = 'avrupa-tahsilat-sistem.vercel.app'

/**
 * Uygulama içi adresi ("/api/recompute", "/login?durum=cikis") tarayıcının göreceği
 * hale getirir ("/tahsilat/api/recompute"). "/" → "/tahsilat".
 */
export function tamYol(yol: string): string {
  if (!yol.startsWith('/') || yol.startsWith('//')) throw new Error(`Uygulama içi adres değil: ${yol}`)
  // "/" uygulamanın köküdür: sonda bölü olmadan yazılır (çatı "/tahsilat/"yı "/tahsilat"a yönlendirir)
  if (yol === '/' || yol.startsWith('/?') || yol.startsWith('/#')) return TEMEL_YOL + yol.slice(1)
  return TEMEL_YOL + yol
}
