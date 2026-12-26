/**
 * catiSurumu.ts — gecYanit.ts ile isSirasi.ts'in hangi Next sürümünde, hangi modüllerin yerine geçeceği.
 *
 * Ayrı dosyadır, çünkü next.config.ts da okur: o iki dosya Next'in tarayıcı kodunu içe aktarır,
 * ayar dosyasına giremez.
 */

/**
 * İki düzeltmenin denendiği sürüm. Kurulu sürüm bu DEĞİLSE yerleştirme yapılmaz: Next kendi
 * koduyla çalışır (anlatılan hatalar yine görülebilir, ama gezinme bozulmaz). Next yükseltilince
 * `gecYanit.test.ts` düşer; ne yapılacağı README → "Geç yanıt" bölümündedir.
 */
export const GEC_YANIT_NEXT_SURUMU = '15.5.31'

/**
 * Next'in modülü çağırdığı yazılış → yerine konan dosya (depo köküne göre). Yalnız o yazılış
 * eşleşir: yerine konan dosya aynı modülü tam yoluyla içe aktarır ve eşleşmez.
 */
export const YERINE_KONANLAR = [
  { istek: /^\.\/reducers\/server-patch-reducer$/, modul: 'src/lib/gezinme/gecYanit.ts' },
  { istek: /^\.\/components\/app-router-instance$/, modul: 'src/lib/gezinme/isSirasi.ts' },
]
