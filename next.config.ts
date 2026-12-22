import type { NextConfig } from "next";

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
  // "X-Powered-By: Next.js" başlığı gönderilmez
  poweredByHeader: false,
  // Sayfalar arası gidiş-gelişte istemci yönlendirici önbelleği. Next
  // varsayılanı 0'dır: aynı sayfaya dönmek bile TAM sunucu turu demektir.
  // 30 sn'lik pencere, konsinye ↔ peşin gibi geçişleri anında yapar.
  experimental: {
    staleTimes: { dynamic: 30, static: 180 },
  },
  async headers() {
    return [{ source: "/:path*", headers: GUVENLIK_BASLIKLARI }];
  },
  // exceljs'in zip kütüphanesi (yalnız Excel OKUMA yolunda kullanılır) isteğe bağlı
  // bir bulut depolama paketini tembelce yükler. Uygulama Excel'i yalnız YAZAR; o
  // yol hiç çalışmaz ve paket kurulu değildir. Derleyiciye yerine boş modül gösterilir.
  webpack: (config) => {
    config.resolve.alias = { ...config.resolve.alias, "@aws-sdk/client-s3": false };
    return config;
  },
  turbopack: {
    resolveAlias: { "@aws-sdk/client-s3": "./src/lib/bosModul.ts" },
  },
};

export default nextConfig;
