import { join } from "node:path";
import type { NextConfig } from "next";
import nextPaketi from "next/package.json";
import { CANLI_KOK, ESKI_ALAN, TEMEL_YOL } from "./src/lib/adres";
import { GEC_YANIT_NEXT_SURUMU, YERINE_KONANLAR } from "./src/lib/gezinme/catiSurumu";

// Uygulamanın eski adresi, desen olarak (noktalar kaçışlı). Öneksiz bir adres yalnız
// BURADA bu uygulamanın eski bir adresidir (yer imi). Yeni alan adında öneksiz yollar
// başka projelerindir; oraya gelen istek bu yayına zaten yalnız önekle aktarılır.
const ESKI_ALAN_DESENI = ESKI_ALAN.replace(/\./g, "\\.");

// Önekin altında OLMAYAN her yol; çatının kendi dosyaları (eski sürümden açık kalmış bir
// sekme artık var olmayan dosyaları ister) ve /.well-known (barındırıcının) dışında.
// ".+?": çatının eşleştirmesi sonda tek "/" kabul eder, o dışarıda kalır.
const ESKI_ADRES = `/:path((?!${TEMEL_YOL.slice(1)}(?:/|$)|_next/|\\.well-known/).+?)`;

// Her yanıta eklenen güvenlik başlıkları. İçerik Güvenlik Politikası (CSP) burada
// değil ara katmandadır (src/middleware.ts): her sayfa yanıtına ayrı nonce gerekir.
// HSTS'yi Vercel kendisi ekler.
const GUVENLIK_BASLIKLARI = [
  // Tarayıcı dosya türünü tahmin etmesin (yüklenen/indirilen dosya betik sayılmasın)
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Uygulama başka bir sitenin içinde çerçevelenemez (tıklama tuzağı)
  { key: "X-Frame-Options", value: "DENY" },
  // Başka sitelere adres bilgisi sızmasın
  { key: "Referrer-Policy", value: "same-origin" },
  // Kullanılmayan tarayıcı yetenekleri kapalı
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
  // Başka kökten açılan pencereler bu sayfaya erişemez; kaynaklar başka sitelere gömülemez
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  // Uygulama alan adının "/tahsilat" yolunda yaşar. <Link>, yönlendirici, sayfalardaki
  // redirect() ve statik dosyalar öneki kendiliğinden alır; gerisi: src/lib/adres.ts.
  basePath: TEMEL_YOL,
  // "X-Powered-By: Next.js" başlığı gönderilmez
  poweredByHeader: false,
  // Sayfalar arası gidiş-gelişte istemci yönlendirici önbelleği. Next
  // varsayılanı 0'dır: aynı sayfaya dönmek bile TAM sunucu turu demektir.
  // 30 sn'lik pencere; Pano ↔ Borçlar, Borçlar'da Takvim ↔ Bakiye tablosu ya da
  // Konsinye tarafı ↔ Peşin tarafı süzgeci gibi gidiş-gelişleri anında yapar.
  experimental: {
    staleTimes: { dynamic: 30, static: 180 },
  },
  // Önekin DIŞINDAKİ adresler (`basePath: false`: yol olduğu gibi eşleşir). Hepsi geçicidir
  // (307): kalıcı yönlendirmeyi (308) tarayıcılar süresiz saklar; adres bir gün yeniden
  // değişirse eski yer imleri çalışmayan bir yere kilitlenirdi. Sorgu dizgisi korunur.
  //  - Eski adreste öneksiz yollar yeni adrese gider (kök dahil).
  //  - Başka her adda (önizleme yayını, yerel) yalnız kök, aynı adresteki uygulamaya gider.
  // Alan adının sahibi olan proje bu yayına yalnız "/tahsilat/…" yollarını aktarır;
  // bu kurallar aktarılan isteklerle hiç eşleşmez (döngü olmaz).
  async redirects() {
    const eskiAdreste = [{ type: "host" as const, value: ESKI_ALAN_DESENI }];
    return [
      { source: "/", has: eskiAdreste, destination: `${CANLI_KOK}${TEMEL_YOL}`, basePath: false, permanent: false },
      { source: ESKI_ADRES, has: eskiAdreste, destination: `${CANLI_KOK}${TEMEL_YOL}/:path`, basePath: false, permanent: false },
      { source: "/", destination: TEMEL_YOL, basePath: false, permanent: false },
    ];
  },
  async headers() {
    // `basePath: false`: önekin altında da dışında da (önek dışındaki 404 dahil). Yukarıdaki
    // yönlendirmelerin yanıtları gövdesizdir; "next start" onlara bu başlıkları eklemez.
    return [{ source: "/:path*", headers: GUVENLIK_BASLIKLARI, basePath: false }];
  },
  // exceljs'in zip kütüphanesi (yalnız Excel OKUMA yolunda kullanılır) isteğe bağlı
  // bir bulut depolama paketini tembelce yükler. Uygulama Excel'i yalnız YAZAR; o
  // yol hiç çalışmaz ve paket kurulu değildir. Derleyiciye yerine boş modül gösterilir.
  webpack: (config, { isServer, webpack }) => {
    config.resolve.alias = { ...config.resolve.alias, "@aws-sdk/client-s3": false };
    // Terk edilen sayfanın geç gelen yanıtı ekranı değiştirmesin, dondurmasın: Next'in o iki
    // adımının önüne src/lib/gezinme/{gecYanit,isSirasi}.ts konur. Yalnız denendikleri Next sürümünde.
    if (!isServer) {
      if (nextPaketi.version === GEC_YANIT_NEXT_SURUMU) {
        for (const { istek, modul } of YERINE_KONANLAR) {
          config.plugins.push(
            new webpack.NormalModuleReplacementPlugin(istek, (kaynak: { request: string }) => {
              kaynak.request = join(config.context, modul);
            }),
          );
        }
      } else {
        console.warn(`UYARI: gecYanit.ts ve isSirasi.ts Next ${GEC_YANIT_NEXT_SURUMU} içindir, kurulu olan ${nextPaketi.version}; takılmadı (README → "Geç yanıt").`);
      }
    }
    return config;
  },
  turbopack: {
    resolveAlias: { "@aws-sdk/client-s3": "./src/lib/bosModul.ts" },
  },
};

export default nextConfig;
