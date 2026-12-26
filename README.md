# Avrupa Tahsilat Sistemi

Boya/hırdavat toptan satışı için **alacak ve tahsilat takip sistemi**. Satış irsaliyelerini
(Peşin / Konsinye / Konsinye Peşin ve panelden eklenen diğer satış kategorileri) ve gelen
ödemeleri Excel'den okur, borçları firma ve vade tarihi bazında takvim görünümünde izler,
ödemeleri FIFO kuralıyla borçlardan düşer.

## Ne yapar?

- **İrsaliye içe aktarma (.xls):** Satış kategorisini **tanıma kurallarıyla** (Belge No / Türü
  kolonu), Ödeme Planı'ndan vade tarihlerini otomatik çözer. Desteklenen plan biçimleri: `NAKİT` · `05.03.2026` · `.30` (irsaliye tarihinden 30 gün sonra) · `05/3-4-5` (aylar listesi) ·
  `05/ 4--8--12` (**çift çizgi = aralık**: 4'ten 12'ye tüm aylar) · `05/ 11-12-1` (yıl geçişi) · boş (vade = irsaliye tarihi,
  "tarih girilmedi" işaretiyle). Çok aylı planlarda tutar taksitlere **eşit bölünür**, küsurat son taksite eklenir.
- **31/12 kuralı:** 31 Aralık tarihli irsaliyeler içe aktarılır ama borç hesabına **hiç katılmaz**.
- **Ödeme içe aktarma (.xlsx):** "Bağlanan Kurlar" yedeğinin PEŞİN ve VADELİ sayfalarını okur.
  `ALC-` (eski alacak kayıtları) ve `TAMAMLANMAMIŞ` kayıtlar bilgi olarak saklanır, tahsise girmez.
- **Tek havuz mutabakatı (EUR üzerinden):** Firmanın TÜM ödemeleri (hangi sayfadan gelirse gelsin)
  tek havuzda toplanır; **önce peşin borçlar** (en eski önce), **sonra en yakın vadeli konsinye
  taksitleri** kapatılır. Fazla ödeme **alacak** olur ve bir sonraki borcu otomatik kapatır.
  **KDV 1/5 ödemeleri** havuza girmez: ödemenin yanındaki irsaliye referansı (son 4 hane —
  'KDV FATURA REFERANSI' kolonu veya açıklamadaki `0042-5TE1` deseni) ile **eşleşen irsaliyeden
  tamamı düşülür, kalan tutar taksitlendirilmiş kabul edilir**. Referansı çözülemeyen KDV
  ödemeleri tahsise girmez ve panelde "eşleşmedi" olarak görünür. **DÖVİZ EURO'su boş** ödemeler
  de hesaba giremez: **İnceleme → Ödeme Tutarı**'ndan EUR girilir (öneri: GELEN TL ÷ kur); girilen
  tutar sonraki yüklemelerde korunur. Her gece otomatik tam hesap yapılır (`vercel.json` → `crons`).
- **Borçlar (tek tablo):** Konsinye ve Peşin tarafı **aynı tabloda**; satır = firma, hücre = o
  firmanın o haftadaki (ya da gündeki) bütün borçları. Süzgeç düğmeleri — **Tümü · Konsinye
  tarafı · Peşin tarafı · tek tek kategoriler** — tabloyu ve üstteki rakamları daraltır; seçim
  adres çubuğunda durur (`/borclar?ay=2026-06&taraf=VADELI`). **Sade** görünümde (varsayılan) her
  hafta tek hücre: kalan tutar, **bugüne göre** renkli (vadesi geçti kırmızı · 7 gün içinde
  turuncu · ödendi yeşil). **Excel düzeni** görünümünde her vade için **BORÇ | ÖDEME | KALAN**
  üçlüsü. Üstte özet kutuları ve **yaşlandırma** (vadesi gelmemiş · 1-30 · 31-60 · 61-90 · 90+ gün).
  Görünümde iki tarafın da borcu varken, rakamı sıfır olmayan **her** kutunun altında Konsinye ve
  Peşin tutarı ayrı ayrı yazar (o rakamda payı olmayan taraf "0,00 €" yazılır); görünüm tek
  tarafa indiğinde (taraf süzgeci ya da tek taraflı bir kategori) bu satır yazılmaz. Firma arama,
  sorumlu / yalnız gecikmiş / ödemesiz süzgeçleri, sıralama (gecikme yükü ve 7 günde vadesi gelen
  dahil), ay listesi, sabit başlık, yazdırma ve mobil görünüm. Eski `/konsinye` ve `/pesin`
  adresleri (yer imleri) Borçlar'ı ilgili taraf seçili olarak açar.
- **Kalemler ve gecikme dökümü:** bir haftaya tıklayınca o aralığın **kalemleri** açılır (fiş no,
  irsaliye tarihi, vade, kategori, borç, ödenen, kalan, gecikme günü). Sayfadaki her **gecikmiş**
  rakamı da tıklanır (satır, "Önceki / Sonraki aylar", alt toplam, özet ve yaşlandırma kutuları,
  süzgeç düğmeleri): gecikmiş borç **vade ayına göre** dökülür; ay açılınca firmalar (tutara göre),
  firma açılınca kalemler gelir. Aynı döküm **Pano**'daki "Vadesi Geçmiş" rakamından da açılır
  (bütün firmalar, iki taraf birlikte). Döküm tıklanan rakamın kapsamıyla açılır ve toplamı o
  rakama **kuruşu kuruşuna** eşittir: seçili süzgeç düğmesi (taraf ya da kategori) tablonun ve
  kutuların rakamlarında geçerlidir; tablonun üstündeki arama, sorumlu, "Yalnız gecikmiş",
  "Borcu bitenleri gizle" ve "Ödemesiz" süzgeçleri yalnız tabloyu ve alt toplamı daraltır (alt
  toplamdan açılan döküm de yalnız tablodaki firmaları sayar; kutular etkilenmez); bir süzgeç
  düğmesinin üzerindeki rakam o düğmenin kendi kapsamını, "Gecikmiş" ve yaşlandırma kutularının
  altındaki "Konsinye …" / "Peşin …" tutarları yalnız o tarafı açar. Döküm bir tarafla sınırlı değilse her ay satırında ve
  toplam satırında Konsinye / Peşin kırılımı yazar (iki tutar ya da "tamamı Konsinye" / "tamamı
  Peşin"); tek taraf için açıldıysa yazmaz, taraf pencere başlığının altındadır. Veri sayfa
  açıldıktan sonra değiştiyse pencere iki rakamı yan yana yazar ("Tıklanan rakam …, güncel döküm
  …") ve sayfanın yenilenmesini ister. **Firma kartında gör** bağlantısı firma kartını "Vade
  Takvimi" bölümünde açar.
- **Bakiye tablosu ve "Vadeli Bakiyeler" Excel'i:** **Borçlar → Bakiye tablosu** sekmesi, elle
  tutulan "Vadeli ve Peşin Borç Tablosu"nun karşılığıdır: satır = firma; her vade **ayı** için
  **VADELİ BORÇ · PEŞİN BORÇ (ayın başı) · PEŞİN BORÇ (ayın ortası) · ÖDEME · KALAN**
  (VADELİ = Konsinye, PEŞİN = Konsinye Peşin). Sekme ve Excel dosyası **yalnız Konsinye tarafını**
  kapsar: Peşin tarafındaki borç ikisinde de yoktur; sekmenin üstündeki "Gecikmiş (bugün
  itibarıyla)" kutusu da yalnız Konsinye tarafını sayar (Pano, Firmalar ve Borçlar → Takvim iki
  tarafı birlikte sayar; onların rakamı bu yüzden daha büyük olabilir).
  Aylar dönüşümlü turuncu / sarı; borcu tamamen
  kapanmış geçmiş aylar **gizli** gelir ("Kapanan ayları göster"); camgöbeği sütun **bu aya kadar
  kalan** toplamdır; başlıktaki tarihten farklı vadeler hücre **notu** olur; tıklanan satır sarıya
  boyanır. **Excel'e aktar** aynı tabloyu — ekrandaki süzgeçlerle — renkleri, donmuş başlıkları,
  gizli sütunları, notları ve **formülleriyle** indirir (sayfalar: *Vadeli Bakiyeler*, *ALACAKLILAR*,
  *Taksit Dökümü*, *Bilgi*). Her rol indirebilir; pazarlamacının dosyasında yalnız kendi firmaları
  olur. SENET ÇEK sütunu elle doldurulmak üzere boş gelir.
- **Raporlar sayfası ve PDF "Tahsilat Durum Raporu":** bütün indirmeler **Raporlar** sayfasında
  toplanır. PDF rapor üç türdedir, indirirken seçilir — **Kısa özet** (tek sayfa: ana rakamlar,
  yaşlandırma, en çok geciken 10 firma), **Yönetim özeti** (+ kategori ve sorumlu kırılımı, aylara
  göre vade / tahsilat, dönem tahsilatı, veri uyarıları) ve **Ayrıntılı** (+ her sorumlu için firma
  firma liste, alacaklı firmalar). Sorumluya ve döneme göre süzülür. Her rol indirebilir;
  pazarlamacının raporu yalnız kendi firmalarını içerir. Rapordaki rakamlar Pano ve Excel ile aynı
  kaynaktan gelir (*toplam tahsilat = borca işlenen ödeme + alacak*). Baştaki **Vadesi geçmiş**,
  **7 gün içinde vadesi gelen** ve **30 gün içinde vadesi gelen** kutuları Konsinye ve Peşin borcu
  **birlikte** sayar (sorumlu süzgeci yokken Pano kartlarıyla aynı rakamlar); kutunun altında iki
  tarafın payı ayrı satırlarda yazar ("konsinye 1.234,00" / "peşin 56,00"; tutarın hepsi tek
  taraftaysa "tamamı Konsinye" ya da "tamamı Peşin"). **Borç Raporu** Excel'inin "Bakiyeler ve
  Alacaklar" sayfasında "Vadesi Geçmiş €" sütunu indirme gününe göredir (başlığında tarih yazar)
  ve iki tarafı birlikte sayar; yanındaki "Vadesi Geçmiş Konsinye €" ve "Vadesi Geçmiş Peşin €"
  sütunları bu tutarın iki tarafa dağılımıdır.
  Uzun firma unvanları PDF
  tablolarında tek satıra kısaltılır ("… LİMİTED ŞİRKETİ" → "… LTD. ŞTİ.", sığmazsa "…"); firmayı
  kodu tanımlar, tam unvan uygulamadadır. Hiçbir firmaya sorumlu atanmamışsa "Sorumlu" sütunu ve
  sorumlu kırılımı çizilmez; aylık tabloda 12 aydan eski aylar tek satırda toplanır.
- **Yardım — İş Akış Prosedürü:** kimin ne yapacağı (yükleme sırası, inceleme, düzeltmeler,
  raporlar) ve yazılımın nasıl hesapladığı (kategori tanıma, taksit planı, ödemelerin borca
  işlenmesi) **Yardım** sayfasında durur; aynı içerik PDF olarak indirilir.
- **Üst çubuk ve firma arama:** menü sayfa kayarken yerinde durur; dar ekranda açılır menüye
  dönüşür. Sağdaki **firma arama** kutusu her sayfadan firma kartına götürür: kod ya da ad
  yazılır (Türkçe harf ve büyük-küçük harf fark etmez), ok tuşlarıyla seçilir, Enter açar;
  `/` tuşu kutuya odaklanır. Pazarlamacı yalnız kendi firmalarını bulur. Kullanıcı menüsünde
  Hesabım ve Çıkış vardır.
- **Firmalar listesi:** arama, durum süzgeci (borcu olan / vadesi geçmiş / alacaklı / temiz),
  sorumlu süzgeci, sütun başlığına tıklayarak sıralama ve toplam satırı. **Vadesi geçmiş** ve
  **İlk vade** sütunları Konsinye ve Peşin borcu **birlikte** sayar (durum süzgeci, sıralama ve
  toplam satırı da aynı rakamı kullanır). Gecikmişin içinde Peşin payı varsa rakamın altında kırılım
  yazar: taraf başına bir satır ("Konsinye 1.234,00 €", altında "Peşin 56,00 €") ya da tek satırda
  "tamamı Peşin"; tamamı Konsinye ise satır yazılmaz, söz hücrenin ipucundadır ("tamamı Konsinye").
  Toplam satırı kırılımı, gecikmiş varsa her zaman yazar.
- **Pano'da vade kartları:** "Vadesi Geçmiş", "7 Gün İçinde Vadesi Gelen" ve "30 Gün İçinde Vadesi
  Gelen" kartları Konsinye ve Peşin borcu **birlikte** sayar; rakamın altında kırılım yazar (iki
  tarafta da tutar varsa "Konsinye … · Peşin …", tek taraftaysa "tamamı Konsinye" / "tamamı
  Peşin", rakam sıfırsa hiç). Sıfırdan büyük "Vadesi Geçmiş" rakamı tıklanır ve gecikme dökümünü
  açar. Aynı gün Pano'daki "Vadesi Geçmiş" = Borçlar'daki "Gecikmiş (bugün itibarıyla)" kutusu =
  Firmalar listesinin toplam satırı (ikisinde de süzgeç yokken).
- **Pano'da Acil takip:** özet kartlarının altında "bugün kimi aramalı?" listesi. Üstteki beş düğme
  görünümü seçer, yanlarında firma sayısı yazar; tutarlar Konsinye ve Peşin **birlikte**dir:

  | Düğme | Kim girer | Sıra | Kesim |
  |---|---|---|---|
  | En yüksek gecikmiş | gecikmişi 1.000 € ve üstü | gecikmiş tutar | ilk 5 |
  | Gecikme yükü | gecikmişi 1.000 € ve üstü | tutar × gecikme günü toplamı | ilk 5 |
  | Ödemesiz | gecikmişi 1.000 € ve üstü, son 30 günde borca işlenmiş ödemesi yok | gecikmiş tutar | yok |
  | Bu hafta yüksek vade | bugün dahil 7 günde vadesi gelen 1.000 € ve üstü | o tutar | ilk 5 |

  **Tümü**, en az bir ölçüte giren firmaları gösterir. 1.000 €'nun altı hiçbir ölçütte acil sayılmaz.
  Satırda firma, sorumlu, gecikmiş borç (tıklanınca gecikme dökümü), ortalama gecikme (gün), son
  ödeme, 7 günde vadesi gelen, toplam kalan ve girdiği ölçütler vardır. Bir görünümde en çok 12 firma
  çizilir; **Tümünü Borçlar'da gör** Borçlar'ı aynı sırayla açar. Orada 1.000 € sınırı ve "ilk 5"
  kesimi yoktur, liste daha uzun olabilir; yalnız "Ödemesiz" görünümünün firma sayısı iki ekranda
  aynıdır. Veri eskiyse başlıkta yazar. Pazarlamacı yalnız kendi firmalarını görür. Buradaki sayılar
  (5 firma, 30 gün, 1.000 €) varsayılandır; değiştirilmişse geçerli olan, ölçüt seçilince listenin
  üstünde yazar (aşağıda **Kurulum → Acil takip eşikleri**).
- **Firma kartında vade özeti:** bakiye kartlarının altındaki şerit, açık taksiti olan firmada iki
  tarafın **birlikte** vadesi geçmiş toplamını (kırılımıyla) ve ilk vadeyi gösterir — Firmalar
  listesindeki sütunlarla aynı rakamlar. "Konsinye Açık Borç" kartında ve (Peşin tarafında açık
  taksit varken) "Peşin Açık Borç" kartında o tarafın kendi satırı yazar: "Vadesi geçmiş: …",
  açık taksit varsa ardından "· İlk vade: …". Rakamlar bugüne göre, firmanın taksitlerinden
  hesaplanır.
- **Pano'da veri tazeliği uyarısı:** son ödeme kaydı 7 günden eskiyse rakamların hangi tarihe
  kadar yüklenen dosyalara dayandığı yazar. **İçe Aktarım**'da yükleme sırası ipucu, aktarım
  sonrası "İncelemeye git" bağlantısı ve Türkçe yükleme özeti; **irsaliye penceresi**nde elle
  taksit girerken canlı toplam / fark ve "Eşit böl".
- **Sorumlu atama:** **Yönetim → Bayiler ve Sorumlular**'da firmalar işaretlenip sorumlu
  (pazarlamacı) atanır ya da kaldırılır — dosya yüklemeden. Sorumlu; pazarlamacının hangi
  firmaları göreceğini ve tablolardaki / Excel'deki SORUMLU sütununu belirler; borç hesabını
  etkilemez. Bayi listesi yeniden yüklendiğinde dosyadaki **boş** sorumlu hücresi mevcut atamayı silmez.
- **Listeden toplu ata** (aynı sayfada): firma ve sorumlu yazan iki sütun yapıştırılır ya da Excel
  dosyası (`.xlsx` / `.xlsm`) seçilir; elle tutulan borç tablosu olduğu gibi seçilebilir. Dosya
  **tarayıcıda** okunur, sunucuya yalnız onaylanan atamalar gider. Önizleme zorunludur ve kaynaktaki
  her satır bir durumda sayılır: atanacak · firma seçin · firma bulunamadı · hesap seçin · çelişki ·
  başkasına atanmış · zaten atanmış … Kısa addan bulunan firmalar yalnız öneridir ve "kontrol ettim"
  işareti, başkasına atanmış firmalar satır satır "Üzerine yaz" işareti ister. Atama ya bütünüyle
  yapılır ya hiç yapılmaz; firma başına bir denetim kaydı düşer; aynı liste ikinci kez değişiklik
  yapmaz. Eski ödeme aracının `firma_eslestirme.json` dosyası (kısa ad → cari kodu) kabul edilir,
  ekran da aynı biçimde indirir (yüklediğiniz dosyanın kayıtları yenisinde durur). Sorumlusu olmayan
  firma sayısı **Pano**'da (yönetim rollerine) ve **Yönetim → Genel Bakış**'ta yazar.
- **Günlük yedek:** sistem her gün belirlenen saatlerde (varsayılan 12:00 ve 18:30, Türkiye) üç Excel
  dosyası üretir — *gelen ödemeler* (ödeme aracının yedeğiyle aynı 26 sütun; İçe Aktarım'a yeniden
  verilebilir), *vadeli bakiyeler* ve *tam veri* (bütün kayıtlar) — sunucuda 60 gün saklar ve seçili
  alıcılara e-postayla gönderir. Başarısız yedek en çok 3 kez yeniden denenir; sonuç Pano'da görünür,
  sorun varsa Yönetici sayfanın başında kırmızı bir uyarı görür. Saatler, günler ve alıcılar **Yönetim →
  Yedek ve hatırlatmalar**'dan ayarlanır (yalnız Yönetici); elle yedek de oradan alınır, eski dosyalar
  oradan indirilir. Kurulum: aşağıda **7) Yedek e-postası**.
- **İrsaliye yükleme uyarısı:** aynı saatlerde, o saatten sonra irsaliye dosyası yüklenmediyse
  Tahsilat Yöneticilerinin ekranını kaplayan bir pencere açılır ("Şimdi yükle" / "Yapılıyor"), sesle
  birlikte. "Yapılıyor" pencereyi 15 dakika susturur; dosya **onaylanıp aktarılınca** herkeste kapanır.
  Kural sunucudadır: sayfayı yenilemek uyarıyı atlatmaz. Kimde açılacağı, süresi, sesi ve isteğe bağlı
  hatırlatma e-postası aynı ekrandan ayarlanır. **Pano → Günlük işler** kartı bugünün yedeklerini ve
  yüklemelerini gösterir (yönetim rolleri).
- **Tahsilat Yöneticisi düzenlemeleri:** İrsaliye iptali, tutar/tip/vade değişikliği, taksitleri elle
  düzenleme. Her değişiklik **denetim kaydına** işlenir; aynı dosya yeniden yüklendiğinde
  düzenlemeler **asla ezilmez**.
- **Roller:** `yonetici` (her şey + kullanıcı yönetimi) · `tahsilat_yoneticisi` (düzenleme, içe
  aktarma, Excel raporları) · `pazarlamaci` (yalnız kendi firmalarının borçlarını görür).
- **Hesap güvenliği:** Yöneticinin verdiği **geçici şifre ilk girişte değiştirilmek zorundadır**.
  Şifre sıfırlanan ya da pasifleştirilen kullanıcının açık oturumları **o anda** kapanır. Art arda
  hatalı girişler 15 dakikalığına durdurulur. Ayrıntı: aşağıda **Güvenlik** bölümü.
- **Takip dışı firmalar:** Tanımlı kodların (42 adet kurulumla gelir) verileri hesaplara katılmaz;
  liste panelden yönetilir. Eşleşme Türkçe karakter duyarsızdır (`54 C03` ↔ `54 Ç03`).
- **Satış kategorileri ve tanıma kuralları (Yönetim paneli):** Peşin / Konsinye / Konsinye Peşin
  dışında yeni kategoriler oluşturulur; her kategorinin **davranışı** seçilir — *Peşin gibi*
  (Borçlar'da Peşin tarafı), *Vadeli gibi* (Borçlar'da Konsinye tarafı) ya da *Hesaba katılmaz*
  (yalnız bilgi).
  Ad, renk, sayfadaki süzgeç düğmesi ve panodaki kart ayarlanır. İrsaliyeler kategorilere
  sıralı **tanıma kurallarıyla** (Belge No / Türü: içerir, ile başlar, ile biter, tam olarak,
  düzenli ifade) atanır; kural kaydı önce **etkisini gösterir**, onaydan sonra mevcut irsaliyeler de
  yeniden sınıflandırılır. Elle seçilmiş kategoriler asla değişmez. Ayarları yalnız **Yönetici**
  değiştirir; Tahsilat Yöneticisi görür.

---

## Adres

Uygulama **`https://www.dayson.tech/tahsilat`** adresinde çalışır. `www.dayson.tech` alan adı başka
bir Vercel projesine (bayi sipariş uygulaması, `/syonetim`) bağlıdır; o proje `/tahsilat` ile
başlayan istekleri bu projenin yayınına **aktarır**. Bu projeye alan adı eklenmez. Bu belgede
`/setup`, `/api/saglik` gibi yazılan yollar uygulamanın kendi yollarıdır; tam adres için başlarına
`https://www.dayson.tech/tahsilat` gelir.

- **Önek tek yerde yazılır:** `src/lib/adres.ts` (`TEMEL_YOL`, `CANLI_KOK`, `ESKI_ALAN`).
  `next.config.ts`'teki `basePath`, çerez yolları ve yönlendirmeler oradan türer;
  `vercel.json`'daki zamanlayıcı adresi testle ona bağlıdır.
- **Kod kuralı:** uygulama içi adresler **öneksiz** yazılır (`<Link href="/firmalar">`,
  `router.push`, `redirect`); öneki çatı ekler. Çatının bilmediği yerler — `fetch`,
  `window.location`, düz `<a>` / `<form>`, çerez yolu — adresi `tamYol()` ile kurar.
  `src/lib/__tests__/adres.test.ts` kaynakları tarar: kuralı çiğneyen satır testi kırar.
- **Eski adres** (`https://avrupa-tahsilat-sistem.vercel.app/…`) yeni adrese yönlendirir; eski yer
  imleri çalışmaya devam eder. Aktarımın hedefi olduğu için yayın
  `avrupa-tahsilat-sistem.vercel.app/tahsilat/…` adresinden doğrudan da açılır (kapatılamaz: aktarılan
  istek de oraya gelir); orada da aynı korumalar geçerlidir.
- **Çerezler yalnız bu uygulamanın yoluna gider:** oturum çerezi `ats-oturum` (`Path=/tahsilat`),
  cihaz çerezi `ats-cihaz` (`Path=/tahsilat/api/auth`). Alan adındaki diğer projenin sunucusu bu
  çerezleri görmez; başka adla gelen çerez oturum sayılmaz.
- **Yönlendirmeler ve köken denetimi** yayının genel köküne göre çalışır
  (`src/lib/guvenlik/genelKok.ts`): üretimde `https://www.dayson.tech`. Aktarılan istekte sunucunun
  gördüğü alan adı kullanıcının adres çubuğundaki ad olmayabilir; kod buna güvenmez. Önizleme ve
  yerel çalışmada her şey isteğin kendi adresiyle çalışır (`http://localhost:3000/tahsilat`).
  Uygulama başka bir alan adında yayınlanacaksa `APP_URL=https://<alan-adı>/tahsilat` ortam
  değişkeni verilir (isteğe bağlı; biçimi tutmayan değer yok sayılır).
- **Alan adının sahibi projede gereken** (o projenin `next.config.ts` dosyası, `rewrites()`):
  `/tahsilat` ile altındaki her yolu, yol ve sorgu **olduğu gibi** kalacak şekilde
  `https://avrupa-tahsilat-sistem.vercel.app/tahsilat…` adresine aktaran kural (`basePath: false`).
  Sondaki `/` de aktarılmalıdır: sayfalar `redirect('/')` ile `/tahsilat/` adresine yollar, onu
  `/tahsilat` yapan yönlendirmeyi bu uygulama kendisi verir. O projenin bütün yollara yazdığı
  güvenlik başlıkları `/tahsilat` altını kapsamamalıdır (bu uygulama kendi başlıklarını, CSP dahil,
  kendisi yazar) ve aktarılan yanıtlar o projenin önbelleğinde tutulmamalıdır
  (`x-vercel-enable-rewrite-caching: 0`).
- **Yayından sonra denetim:** `https://www.dayson.tech/tahsilat/api/saglik?istek=1` ile
  `https://avrupa-tahsilat-sistem.vercel.app/tahsilat/api/saglik?istek=1` aynı `adres` değerini
  (kendi internet adresiniz) göstermelidir. Farklıysa aktarım ziyaretçi adresini gizliyordur:
  giriş deneme sınırı bütün kullanıcıları tek adres sayar. Düzeltilene kadar önceki sürüme dönün.
  Adresin açıldığı gün (25 Aralık 2026) canlıda böyle doğrulandı: Vercel, projeler arası aktarımda
  ziyaretçi adresini korudu; istekle gönderilen uydurma `X-Forwarded-For` / `X-Real-IP` başlıkları
  uygulamanın gördüğü adresi değiştirmedi. Aktarılan yanıtlarda yalnız bu uygulamanın başlıkları
  vardı (her biri bir kez) ve çerezler iki yönde de geçti.

---

## Kurulum (adım adım)

Gerekenler: [GitHub](https://github.com) hesabı (bu repo), [Vercel](https://vercel.com) hesabı,
[Supabase](https://supabase.com) hesabı (Vercel üzerinden otomatik açılır). Kredi kartı gerekmez,
ücretsiz planlar yeterlidir.

### 1) Vercel'e bağlayın
1. [vercel.com](https://vercel.com) → **Add New… → Project**.
2. GitHub hesabınızı bağlayın ve bu depoyu (**Avrupa_Tahsilat_Sistem**) seçin → **Import**.
3. Ayarları değiştirmeden **Deploy**'a basın. (İlk deploy'da site açılır ama veritabanı
   bağlanmadığı için henüz çalışmaz — normaldir.)

### 2) Supabase'i Vercel üzerinden ekleyin
1. Vercel'de projenizin sayfasında **Storage** sekmesine gidin.
2. **Create Database → Supabase**'i seçin, yönergeleri izleyin (bölge seçin, isim verin).
3. Bağlantı bitince Vercel, gerekli ortam değişkenlerini projeye **otomatik ekler**
   (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).

### 3) SETUP_SECRET ve CRON_SECRET ekleyin
1. Vercel → proje → **Settings → Environment Variables**.
2. İsim: `SETUP_SECRET`, değer: uzun rastgele bir şifre yazın (örn. bir şifre üreticisinden).
   Bu anahtar yalnız ilk kurulum sihirbazını korur.
3. İsim: `CRON_SECRET`, değer: başka bir uzun rastgele değer (en az 16 karakter). Gece otomatik
   hesabını yalnız Vercel'in zamanlayıcısının başlatabilmesini sağlar (aşağıdaki nota bakın).
   **Günlük yedek bu değer olmadan hiç çalışmaz.**
4. **Save** deyin, sonra **Deployments** sekmesinden son deploy'un menüsünden **Redeploy** yapın
   (env değişkenlerinin uygulanması için şart).

### 4) Veritabanı şemasını kurun
1. [supabase.com/dashboard](https://supabase.com/dashboard) → projeniz → sol menüden **SQL Editor**.
2. Bu depodaki migration dosyalarını SIRAYLA çalıştırın: **`supabase/migrations/0001_init.sql`** →
   **`0002_havuz_tahsis.sql`** → **`0003_kdv_eslestirme.sql`** → **`0004_hiz.sql`** →
   **`0005_hiz_rls.sql`** → **`0006_takvim.sql`** → **`0007_kategoriler.sql`** →
   **`0008_duzeltmeler.sql`** → **`0009_bakiye_tablosu.sql`** → **`0010_rapor.sql`** →
   **`0011_guvenlik.sql`** → **`0012_borclar.sql`** → **`0013_pano_acil.sql`** →
   **`0014_sorumlu_toplu.sql`** → **`0015_yedek_uyari.sql`** (her birinin içeriğini yapıştırıp **Run**).
3. Hepsinde "Success" görmelisiniz. Verileriniz silinmez. **Eski bir dosyayı tek başına yeniden
   çalıştırmayın:** her dosya, içindeki fonksiyonları o dosyadaki haliyle yeniden yazar; sonraki
   dosyaların aynı fonksiyonlara getirdiği yenilikler kaybolur (ör. `0005`, `0006`, `0007` ya da
   `0008` tek başına çalıştırılırsa `0012`'nin Pano, Firmalar ya da Borçlar'a eklediği rakamlar,
   bunlardan biri ya da `0012` tek başına çalıştırılırsa `0013`'ün **Acil takip** verisi ve Pano'daki
   "… firmanın sorumlusu yok" satırı gider).
   Böyle olduysa o dosyadan sonraki bütün dosyaları sırayla, **son dosyaya kadar**
   yeniden çalıştırın: `0003` ve sonrası için bu güvenlidir. `0001` ve `0002`, sonraki dosyalar
   uygulandıktan sonra yeniden çalıştırılırsa `cannot drop columns from view` hatası verir: zaten
   uygulanmışlardır, hiçbir şey değişmez, sıradaki dosyayla devam edin. Kural: migration dosyaları
   her zaman numara sırasıyla ve **en büyük numaralı dosyaya kadar** çalıştırılır.

> **Sistemi daha önce kurduysanız (güncelleme):** yalnız henüz çalıştırmadığınız migration
> dosyalarını sırayla, **son dosyaya kadar** çalıştırın, ardından uygulamada **Pano → Yeniden
> Hesapla**'ya basın. Dosyaları yeniden yüklemeniz gerekmez. **Sıra önemlidir: önce migration,
> sonra yeni uygulama sürümü.** Eski sürüm yeni şemayla çalışmaya devam eder; yeni sürüm ise
> eksik migration'la tam çalışmaz (ör. `0011` uygulanmadan giriş "hizmete ulaşılamıyor" der —
> bilerek: deneme sayacı çalışmıyorken giriş açık bırakılmaz).
>
> **`0012` uygulanmamış veritabanında yeni sürüm ne gösterir?** Çökmez; eksik olanı söyler:
> - **Pano** açılır ama vade kartları yalnız Konsinye tarafını sayar ve bunu yazar: kartın başlığı
>   "Vadesi Geçmiş (Konsinye)" olur, 7 ve 30 gün kartlarının altında "Konsinye · bugün dahil"
>   yazar; kırılım satırı yoktur ve "Vadesi Geçmiş" rakamı tıklanmaz.
> - **Firmalar** listesi açılır; vadesi geçmiş ve ilk vade yalnız Konsinye tarafına bakar ve onları
>   anan her yazı bunu söyler: "Vadesi geçmiş (Konsinye)" ve "İlk vade (Konsinye)" başlıkları,
>   üstteki "vadesi geçmiş (Konsinye)" düğmesi, durum süzgecindeki seçenek. Kırılım yazılmaz.
> - **Borçlar** sayfası tablo yerine "Veritabanı güncellemesi gerekli" kartını gösterir.
> - **Firma kartı** etkilenmez (vade özetini firmanın taksitlerinden kendisi hesaplar).
>
> `0012` uygulanınca sayfalar bir sonraki açılışta iki taraflı rakamları gösterir; uygulamayı
> yeniden yayınlamak gerekmez (dosyanın sonundaki `notify pgrst` Supabase'in şema önbelleğini
> yeniler).
>
> **`0013` uygulanmamışsa** Pano'da **Acil takip** eksik kalır: yerine yönetim rollerine "Acil takip
> için veritabanı güncellemesi gerekli (0013)." yazar, pazarlamacıya hiçbir şey yazılmaz. Pano'daki
> "… firmanın sorumlusu yok" satırı da çıkmaz (sayı **Yönetim → Genel Bakış**'ta yine yazar).
> Borçlar'da "Gecikme yükü" ve "7 günde vadesi gelen" sıralamaları ile "Ödemesiz" kutusu görünmez.
> Diğer her şey olağan çalışır.
>
> **`0014` uygulanmamışsa** yalnız **Listeden toplu ata**'nın son adımı çalışmaz: liste okunur,
> önizleme gelir, "… firmaya sorumlu ata" düğmesi "Toplu atama için veritabanı güncellemesi gerekli
> (0014)." iletisini verir ve hiçbir firma değişmez. Tablodan tek tek atama olağan çalışır.
>
> **`0015` uygulanmamışsa** yedek alınmaz ve irsaliye uyarısı açılmaz; Pano'da **Günlük işler** kartı
> görünmez, **Yönetim → Yedek ve hatırlatmalar** "Veritabanı güncellemesi gerekli" der. Diğer her şey
> olağan çalışır.

> **Acil takip eşikleri:** ekrandan ayarlanmaz; hiçbir şey yapmazsanız varsayılanlar geçerlidir (ilk 5
> firma, 30 gün, 1.000 €). Değiştirmek için Supabase → **SQL Editor**'de:
>
> ```sql
> insert into public.app_settings (key, value)
> values ('pano_acil', '{"n": 5, "odemesiz_gun": 30, "alt_sinir_eur": 1000}'::jsonb)
> on conflict (key) do update set value = excluded.value;
> ```
>
> | Alan | Anlamı | Aralık (tam sayı) |
> |---|---|---|
> | `n` | kesimli ölçütlerde kaç firma alınır | 1 – 50 |
> | `odemesiz_gun` | son ödeme en az bu kadar gün önceyse firma "Ödemesiz"dir | 1 – 365 |
> | `alt_sinir_eur` | bunun altındaki tutar acil sayılmaz (avro); `0` = sınır yok | 0 – 1.000.000 |
>
> Yazılmayan, tam sayı olmayan ya da aralık dışındaki alan için o alanın varsayılanı kullanılır; sayılar
> tırnaksız yazılır. Değişiklik sayfanın bir sonraki açılışında geçerlidir. Varsayılana dönmek için:
> `delete from public.app_settings where key = 'pano_acil';`

> **Gece otomatik hesap (0008):** `vercel.json`'daki `crons` kaydı her gece 00:00 UTC'de
> (≈ 03:00 Türkiye) `/tahsilat/api/cron/gece-hesabi` ucunu çağırır; uç o gün henüz tam hesap
> yapılmadıysa bütün sistemi yeniden hesaplar (günde en fazla bir kez). Vercel Cron yalnız
> üretim dağıtımında çalışır. **`CRON_SECRET` tanımlıysa** (önerilir, 3. adım) ucu yalnız
> Vercel'in zamanlayıcısı çağırabilir. **Tanımlı değilse** uç yalnız gece penceresinde
> (00:00–01:15 UTC) ve günde en fazla bir kez çalışır, rakam döndürmez; pencere dışındaki
> her çağrı reddedilir. Hesap o gece başarısız olursa anahtarsız kipte ertesi geceye kalır
> (Pano → **Yeniden Hesapla** ile elle yapılabilir).

> **Günlük işler (0015):** `vercel.json`'daki `schedules` kaydı 5 dakikada bir
> `/tahsilat/api/cron/gunluk-isler` ucunu çağırır. Uç, ayarlardaki saatlerden sonuncusunun yedeği
> alınmış mı diye bakar; çoğu çağrı hiçbir iş yapmadan döner. Çağrının geç ya da iki kez gelmesi zarar
> vermez (saat başına tek yedek). Yalnız üretim dağıtımında çalışır ve `CRON_SECRET` **zorunludur**.
> Kontrol: Vercel → proje → **Logs**'ta `/api/cron/gunluk-isler` çağrıları; elle bir çağrı:
> `vercel schedules invoke gunluk-isler`.

> **Sürüm geri alma notu (0007):** Migration'lar geri uyumludur — eski uygulama sürümü yeni
> şemayla çalışmaya devam eder. **Ancak** panelden yeni bir satış kategorisi oluşturup
> irsaliyelere atadıktan sonra 0007 öncesi bir uygulama sürümüne dönmek güvenli değildir
> (eski kod yalnız Peşin / Konsinye / Konsinye Peşin'i tanır). Geri dönmeniz gerekirse önce
> yeni kategorilerdeki irsaliyeleri bu üç kategoriden birine taşıyın.

> **Bölge:** `vercel.json` uygulama sunucusunu Frankfurt'a (`fra1`) sabitler; Supabase
> projesi de Frankfurt'tadır (`eu-central-1`). İkisi farklı kıtalarda olursa her sorgu
> ~90 ms yol alır ve sayfalar saniyeler sürer. Supabase'i başka bölgede kurarsanız
> `regions` değerini ona en yakın Vercel bölgesiyle değiştirin. Kontrol: `/tahsilat/api/saglik`.

### 5) Kurulum sihirbazını çalıştırın
1. Tarayıcıda `https://www.dayson.tech/tahsilat/setup` sayfasını açın.
2. 3. adımda belirlediğiniz `SETUP_SECRET` değerini girin → **Kurulumu Başlat**.
3. Sihirbaz şu kullanıcıları oluşturur ve **geçici şifrelerini bir kez** gösterir —
   hepsini kopyalayıp güvenle saklayın:
   - `yy@avrupagroup.com` → **Yönetici**
   - `vedat@ / ercan@ / enis@ / mehmethan@ / levent@avrupagroup.com` → **Pazarlamacı**
4. Herkes **ilk girişinde kendi şifresini belirlemek zorundadır** (sistem başka sayfa açmaz).
   Şifre daha sonra sağ üstteki **Hesabım** sayfasından değiştirilebilir.
5. Kurulum bittikten sonra Supabase tarafındaki iki ayarı yapın: aşağıda **Güvenlik → Supabase
   ayarları**.
6. **Tahsilat Yöneticisi** atamak için: `yy@` ile girin → **Yönetim → Kullanıcılar** → ilgili
   kullanıcının rolünü değiştirin (veya yeni kullanıcı oluşturun).

### 6) Verileri yükleyin (sıra önemli)
1. `yy@avrupagroup.com` ile giriş yapın.
2. **Yönetim → Bayiler ve Sorumlular** → bayi Excel'ini yükleyin (firma adları + pazarlamacı
   eşlemesi). Sorumlular aynı sayfadaki tablodan (firmaları işaretleyin → **Sorumlu ata**) ya da bir
   listeden (**Listeden ata**) da atanabilir.
3. **İçe Aktarım** → sol panelden **irsaliye .xls** dosyasını yükleyin → önizlemeyi kontrol edin →
   **Onayla ve Aktar**.
4. Aynı sayfadan **ödemeler .xlsx** dosyasını yükleyin → önizleme → **Onayla ve Aktar**.
5. Pano açılır; **İnceleme** sayfasında sınıflandırma bekleyen irsaliyeleri (Belge No'su
   tanınamayanlar) onaylayın — bunlar onaylanana kadar borç hesabına katılmaz.

Bundan sonrası rutin: yeni irsaliye/ödeme dosyalarını aynı sayfadan yüklersiniz. Aynı kayıtlar
güncellenir, yeniler eklenir, sizin yaptığınız düzenlemeler korunur ve mutabakat otomatik
yeniden hesaplanır.

### 7) Yedek e-postası (bir kez)

Bu adım yapılana kadar e-posta gitmez; `CRON_SECRET` tanımlıysa yedek yine alınır ve sunucuda saklanır,
tanımlı değilse saatli yedek de alınmaz. E-postalar [Resend](https://resend.com) ile gönderilir; ücretsiz
planı (günde 100 e-posta) yeterlidir.

1. Resend'de hesap açın → **Domains → Add Domain**: gönderen adresin alan adını olduğu gibi ekleyin
   (gönderen `ornek@sirket.com` ise `sirket.com`; yalnız bir alt alan adını eklemek yetmez). Bölge:
   İrlanda (`eu-west-1`). **Receiving** kapalı kalsın.
2. Resend'in gösterdiği DNS kayıtlarını, alan adını yöneten kişi **aynen** ekler. Kayıtlar `send` ve
   `resend._domainkey` gibi ayrı adlara yazılır; şirketin var olan e-postasını etkilemez. Doğrulama
   çoğu zaman 15 dakika, en çok 72 saat sürer.
3. **API Keys → Create**: yetki **Sending access**, alan adı yalnız bu alan adı. Anahtar bir kez
   gösterilir; doğrudan Vercel'e yapıştırın, yazışmada paylaşmayın.
4. Vercel → proje → **Settings → Environment Variables**, ortam olarak **yalnız Production**:

   | Ad | Değer |
   |---|---|
   | `RESEND_API_KEY` | 3. adımdaki anahtar |
   | `YEDEK_GONDEREN` | gönderen: `Avrupa Tahsilat <ornek@sirket.com>` ya da yalın adres |
   | `CRON_SECRET` | 3) numaralı kurulum adımında girdiyseniz dokunmayın |

5. **Deployments** → son üretim dağıtımı → **Redeploy** (değerler ancak yeni dağıtımda geçerli olur).
6. Uygulamada **Yönetim → Yedek ve hatırlatmalar**: alıcıları seçip **Kaydet**, sonra **Şimdi yedek
   gönder**. Sayfanın üstündeki kutu eksik kalan ayarı yazar. İlk e-posta istenmeyen klasörüne
   düşebilir; göndereni güvenli listeye ekleyin.

Bilmeniz gerekenler:

- Yedek **bütün firmaların** kayıtlarını taşır ve Resend'den geçer; Resend hesap ve gönderim
  kayıtlarını ABD'de tutar. Alıcı listesini kısa tutun. Kapatılan ya da Pazarlamacı yapılan hesap
  listeden kendiliğinden çıkar; hesabı olmayan alıcıyı listeden siz çıkarırsınız.
- Ekler toplam 18 MB'ı aşarsa e-posta yalnız özetle gider; dosyaları Yönetici uygulamadan indirir.
- Yedek saatinde bir dosya içe aktarılıyorsa sistem bitmesini en çok bir dakika bekler. Bitmezse yedek
  yine alınır ve eksik olabileceği e-postanın başında, **Son yedekler** listesinde ve dosyada yazar.
- Yedek dosyaları Supabase'de `yedekler` adlı **özel** alanda 60 gün durur (Supabase → Storage).
  Süresi dolan dosyayı uygulama kendisi siler; yedeğin kaydı kalır.

### Yedekten geri yükleme

*Tam veri* dosyası (`tam-veri_….xlsx`) **boş** bir veritabanına yüklenir. Betik, hedefte tek bir firma,
irsaliye ya da ödeme varsa hiçbir şey yazmadan durur: çalışan sistemin üzerine yükleme yapılamaz.
Gerekenler: bu depo, Node.js 20 ya da üstü (bir kez `npm ci`) ve dosyanın değiştirilmemiş hali.

1. **Yeni veritabanı:** Supabase'de boş bir proje açın ve 4. adımdaki migration dosyalarının hepsini
   sırayla çalıştırın.
2. **Bağlantı adresi:** Supabase → **Connect** → *Session pooler* adresini alın, `[YOUR-PASSWORD]`
   yerine veritabanı şifresini yazın (şifredeki `#`, `?`, `&` gibi işaretler yüzde koduyla: `#` → `%23`).
   Aynı projede **Database Settings → SSL Configuration → Download Certificate** ile sertifikayı bu
   deponun klasörüne indirin ve adresin sonuna ekleyin:
   `?sslmode=verify-full&sslrootcert=prod-ca-2021.crt` (dosyanın adı neyse o). Betik, uzak sunucuya
   şifrelenmemiş bağlantı kurmaz. Adres şifreyi içerir; kimseyle paylaşmayın.
3. **Yükleme** (kendi bilgisayarınızda, deponun klasöründe). Adres sorulduğunda yapıştırılır; böylece
   komut geçmişinde kalmaz:

   ```powershell
   # Windows (PowerShell)
   $env:GERI_YUKLE_URL = Read-Host "Adres"
   node betikler/geri-yukle.mjs "tam-veri_2026-12-26_1200.xlsx"
   ```
   ```bash
   # macOS / Linux
   read -rs GERI_YUKLE_URL && export GERI_YUKLE_URL
   node betikler/geri-yukle.mjs "tam-veri_2026-12-26_1200.xlsx"
   ```

   Betik önce dosyayı denetler: içeriği yedek alındığı günkü gibi değilse (bozulmuş ya da elle
   değiştirilmişse) hiçbir şey yüklemez; başka bir kopyayla deneyin. Bütün yükleme tek işlemdir: her
   tablonun kayıt sayısı dosyadakiyle karşılaştırılır; biri tutmazsa ya da bağlantı koparsa veritabanı
   boş kalır, baştan denersiniz. Betik sonunda sayıları yan yana yazar.
4. **Uygulamayı bağlayın:** Vercel'deki Supabase değişkenlerini yeni projeye çevirip **Redeploy** yapın.
5. **Hesaplar:** `/setup` sayfasında kurulumu çalıştırın, sonra **Yönetim → Kullanıcılar**'dan eksik
   hesapları açın. Şifreler yedekte yoktur; kimlerin hangi rolde olduğu dosyanın `profiles` sayfasında
   yazar. Hesap aynı e-posta ile açılınca firmaların sorumlu eşlemesi kendiliğinden geri gelir.
6. **Yönetim → Genel Bakış → Yeniden Hesapla.** Ödemelerin borçlara dağılımı ve bakiyeler yedekte tutulmaz, bu adımda
   yeniden hesaplanır. Pano'daki toplam kalan borcu yedeğin e-postasındaki rakamla karşılaştırın.

Yedekte **olmayanlar**: şifreler ve oturumlar, giriş denemeleri, hesap sonuçları (6. adımda yeniden
oluşur), içe aktarma önizlemelerinin geçici satırları, eski yedek dosyaları.

### Test ortamı (önizleme)

Dala gönderilen her sürüm için Vercel ayrı bir **önizleme adresi** açar (Vercel girişi ister).
Bir ortamın hangi veriye baktığını ekranın en üstündeki şerit söyler:

| Üstteki şerit | Anlamı | Kayıt / değişiklik |
|---|---|---|
| *(şerit yok)* | Canlı site | açık |
| **ÖNİZLEME** | Deneme sürümü, **canlı veriyi** gösteriyor | **kapalı** |
| **TEST VERİSİ** | Ayrı test veritabanı; firmalar ve tutarlar gerçek değil | açık |
| **YAPILANDIRMA HATASI** | Ortam ayarı tutarsız: "test verisi" denmiş ama bağlı veritabanı test olarak işaretli değil, ya da önizleme kilidinin çalıştığı doğrulanamadı | uygulama açılmaz |

**Bugünkü düzen: ayrı test veritabanı yok.** Önizleme canlı veritabanına bağlıdır ve onu
**yalnız okur**: içe aktarma, düzeltme, kullanıcı işlemleri, yeniden hesaplama ve şifre değiştirme
önizlemede reddedilir (`403`, `kod: "yazma_kilitli"`); gece hesabı da orada çalışmaz. Giriş ve çıkış
çalışır (giriş, canlı veritabanına yalnız bir giriş denemesi kaydı yazar). Yeni bir sürümü
önizlemede gerçek rakamlarla gözden geçirir, kayıt gerektiren adımları sürüm canlıya alındıktan
sonra denersiniz. Kontrol: `/tahsilat/api/saglik` yanıtındaki `ortam` alanı (`yayin`, `veri`, `yazma`).

**İleride ayrı bir test veritabanı açmak için** (kod değişikliği gerekmez):

1. Vercel → proje → **Storage → Create Database → Supabase** ile **ikinci** bir veritabanı açın.
   Bağlarken ortam olarak **yalnız Preview ve Development** işaretli olsun (Production işaretsiz):
   önizlemeler yeni veritabanına bağlanır, canlı site eskisinde kalır.
2. Vercel → **Settings → Environment Variables**, üçü de **yalnız Preview ve Development** için:
   `VERI_ORTAMI` = `test`; `SETUP_SECRET` ve `CRON_SECRET` (canlıdakilerden **farklı** değerler).
   Değerleri depoya ya da yazışmalara yazmayın.
3. Yeni veritabanında 4. adımdaki migration dosyalarının hepsini sırayla çalıştırın. Bundan sonra
   her yeni migration **önce test veritabanına, sonra canlıya** uygulanır.
4. Önizleme adresinde `/tahsilat/setup` sayfasını açıp kurulumu çalıştırın. Sihirbaz bu boş
   veritabanını **test veritabanı** olarak işaretler; şerit "TEST VERİSİ" olur. Kurulumu
   tamamlanmış bir veritabanı (canlı dahil) uygulama içinden hiçbir yolla işaretlenemez.
5. Yönetici olarak girin → **Yönetim → Genel Bakış → Test ortamı → Uydurma veriyi yükle.**
   36 örnek firma ("Örnek Bayi 01" …), 320'den fazla irsaliye, taksitler ve ödemeler yüklenir:
   düzenli ödeyen, geciken, hiç ödemeyen ve alacaklı firmalar; KDV 1/5, alacak ve tamamlanmamış
   ödeme kayıtları; birkaç iptal ve iade. Gerçek müşteri adı yoktur. Düğme yalnız test
   veritabanında görünür; yeniden basmak kayıtları çoğaltmaz, tarihleri bugüne göre yeniler ve
   hiçbir kaydı silmez.

Güvenlik ağı (iki ayrı denetim, ikisinde de uygulama "YAPILANDIRMA HATASI" şeridiyle kapanır;
hiçbir sayfa açılmaz, hiçbir uç çalışmaz):

- `VERI_ORTAMI=test` yazılmış bir önizleme yanlışlıkla canlı veritabanına bağlıysa: veritabanı
  "test" etiketi taşımadığı için yayın çalışmaz.
- Yazma kilidini ara katman uygular. Sunucu her istekte ara katmanın da yayını "önizleme" olarak
  gördüğünü doğrular; göremiyorsa (kilit uygulanmıyor olabilir) önizleme çalışmaz.

Zamanlanmış işler yalnız canlıda çalışır; test ortamında **Yeniden Hesapla** ile elle yapılır.

---

## Güvenlik

**Hesaplar ve oturumlar**
- **Geçici şifre:** Yeni kullanıcıya ya da "Şifre sıfırla" ile verilen şifre (`Tahsilat-XXXX-XXXX`)
  yalnız ilk giriş içindir; kullanıcı kendi şifresini belirlemeden hiçbir sayfa ve veri açılmaz.
- **Şifre kuralı:** en az 10 karakter, en az bir harf ve bir rakam; e-posta adını, şirket adını ya
  da "şifre / parola" gibi tahmin edilebilir sözcükleri içeremez. Şifre değiştirirken **mevcut
  şifre** sorulur; değişince kullanıcının **başka cihazlardaki** oturumları kapanır ve o cihazların
  "tanınan cihaz" kaydı silinir.
- **Şifre değişimiyle yarışan girişler:** değişimi izleyen 10 saniye içinde **açılan** oturumlar da
  (değişimi yapan oturum dışında) geçersizdir — eski şifreyi bilen biri tam değişim anında giriş
  yapsa bile veri göremez. Bu sürede yapılan giriş bekletilir ve şifre **yeniden** doğrulanır;
  kullanıcı girişin 10–15 saniye sürdüğünü görebilir.
- **Şifre sıfırlama / pasifleştirme:** kullanıcının bütün oturumları o anda kapanır (açık sekmesi
  bir sonraki tıklamada giriş sayfasına düşer). Pasif hesap doğru şifreyle de giremez. "Şifre
  sıfırla" ayrıca hesabın deneme sayacını ve tanınan cihaz / adres kayıtlarını sıfırlar.
  Sıfırlanan hesap **yalnız son verilen geçici şifreyle** açılır: o şifrenin özeti sunucuda
  tutulur; şifre arada başka bir yoldan değiştirilmiş olsa da geçici şifreyi bilmeyen veri göremez.
- **Çıkış:** kullanıcının **bütün cihazlardaki** oturumlarını o anda kapatır (yalnız o tarayıcıyı
  değil). Ortak bilgisayarda çıkış yapmak, başka yerde açık kalmış oturumu da kapatır. Kapanma
  doğrulanamazsa (sunucuya ulaşılamadı) giriş sayfası bunu açıkça söyler.
- **Giriş deneme sınırı (15 dakikalık pencere):** aynı hesap + aynı adresten 5, aynı adresten 30,
  aynı hesaba (her adresten) 20 hatalı deneme. Sınır dolunca doğru şifre de kabul edilmez; süre
  dolunca kendiliğinden açılır. Yanıt, hesabın var olup olmadığını ya da pasif olduğunu belli etmez.
  Etkin hesabı olmayan e-posta için kimlik sunucusuna hiç gidilmez (yanıt ve süre aynıdır); kimlik
  sunucusu kendi istek sınırına takıldığında yapılan denemeler de sayılır.
- **Tanınan cihaz / adres:** biri dışarıdan art arda yanlış şifre deneyerek hesabın sahibini
  kilitleyemesin diye, hesabın daha önce **başarıyla girdiği** tarayıcı (girişte verilen, betiklerin
  okuyamadığı bir çerezle tanınır) ve adres, hesap geneli (20) ve adres geneli (30) sınırdan
  etkilenmez; yalnız kendi 5 denemelik sınırına tabidir. Yalnız son 10 başarılı girişin cihazı /
  adresi tanınır; çerez her girişte yenilenir, eski değeri geçersizdir. Kalan durum: hesabına saldırı
  sürerken **hiç girmediği** bir cihaz ve adresten giren kullanıcı pencere boyunca giremeyebilir.
- **Deneme sayacı çalışmıyorsa giriş kapalı kalır** ("hizmete ulaşılamıyor"); sınırsız denemeye
  açılmaz.
- **Oturum çerezi** tarayıcıdaki betiklerden okunamaz (`HttpOnly`), yalnız HTTPS ile ve yalnız
  uygulamanın kendi yoluna (`/tahsilat`) gönderilir.

**Uygulama**
- Durum değiştiren bütün istekler (yolu ne olursa olsun, GET / HEAD dışındaki her istek) yalnız
  uygulamanın kendi adresinden kabul edilir; başka bir siteden gönderilen istek 403 alır. Sayfalar
  başka sitelerde çerçeve içine alınamaz. (Aynı alan adındaki diğer proje "başka site" sayılmaz:
  bkz. Bilinen sınırlar.)
- Uç yanıtları (JSON, Excel, PDF) ve sayfalar önbelleğe alınmaz (`Cache-Control: private, no-store`):
  aradaki hiçbir katman bir kullanıcının yanıtını saklayıp başkasına sunamaz.
- **Tanıma kurallarındaki düzenli ifadeler** süre denetiminden geçer: bazı metinlerde aşırı yavaş
  çalışan ifade (iç içe / art arda sınırsız yineleme) kaydedilemez; ifadeler metnin ilk 256
  karakterinde sınanır; sınıflandırma ve dosya çözümleme sabit süre bütçesiyle çalışır. Böylece
  hatalı ya da kötü niyetli bir kural sunucuyu kilitleyemez.
- Her sayfa, yalnız uygulamanın kendi betiklerine izin veren bir içerik güvenlik politikasıyla
  (CSP, istek başına tek kullanımlık anahtar) sunulur; sayfaya sızan yabancı betik çalışmaz ve
  dış adrese veri gönderemez.
- `/api/tani` yalnız Yöneticiye açıktır. `/api/saglik` herkese açıktır ama veri döndürmez.
- Kurulum sihirbazı kurulum bittikten sonra kapanır; kurulum anahtarı denemeleri sınırlıdır.

**Veritabanı**
- Giriş yapmamış (anonim) erişimin hiçbir tabloda yetkisi yoktur. Giriş yapmış kullanıcı yalnız
  **okur** ve yalnız **aktif profili** varsa; pazarlamacı yalnız kendi firmalarının satırlarını görür.
- Bu kurallar uygulamadan bağımsız olarak **veritabanında** da geçerlidir: oturumu kapatılmış,
  pasifleştirilmiş, profili olmayan, geçici şifresini henüz değiştirmemiş ya da şifre değişiminin
  hemen ardından açılmış bir oturumun jetonu, uygulama atlanıp veritabanı kapısına doğrudan gidilse
  de hiçbir satır okuyamaz.
- Bütün yazmalar, rolü denetleyen sunucu uçlarından geçer. Yalnız sunucunun kullandığı işlevler
  (deneme sayacı, giriş doğrulaması, oturum kapatma, sıfırlama işareti, gece hesabı kilidi)
  çağıranın servis rolü olduğunu kendi içinde de denetler.

**Yedekler**
- Yedek bütün firmaların verisini taşır. Alıcıları yalnız Yönetici görür ve değiştirir; her değişiklik
  denetim kaydına yazılır (adresleri orada da yalnız Yönetici görür). Uygulamadaki hiçbir hesapta geçmeyen
  bir alan adına alıcı eklenirken ayrıca sorulur.
- Kapalı hesap ve Pazarlamacı hesabı yedek alamaz: listeye eklenemez, hesap kapatılınca ya da rolü
  değişince listeden çıkar, her gönderimden önce yeniden denetlenir (`rpc_yedek_alamayanlar`).
- Dosyalar özel bir depolama alanındadır: herkese açık adresleri yoktur, yalnız Yönetici, uygulamanın
  yetki denetleyen ucundan indirir. Şifre, oturum ve giriş denemesi hiçbir dosyada yoktur.
- Zamanlanmış uç yalnız `CRON_SECRET` ile çalışır (tanımlı değilse kapalıdır); canlı veriye bağlı
  önizlemede hiç çalışmaz. Gönderim anahtarı (`RESEND_API_KEY`) tarayıcıya, ekrana ya da günlüğe yazılmaz.

**Supabase ayarları (panelden, bir kez)**
1. **Authentication → Sign In / Providers →** "Allow new users to sign up" → **kapalı**. Kullanıcıları
   yalnız Yönetici oluşturur; dışarıdan hesap açılması gerekmez. (Açık kalsa da böyle bir hesap
   hiçbir veri göremez; kapatmak gereksiz kayıtları da engeller.)
2. **Authentication →** şifre güvenliği: "Require current password when changing password" →
   **açık**. Ele geçirilmiş açık bir oturumla, mevcut şifre bilinmeden kimlik sunucusu üzerinden
   şifre değiştirilmesini engeller (uygulama mevcut şifreyi zaten sorar; bu ayar aynı kuralı kimlik
   sunucusunda da zorunlu kılar). **Yalnız `0011` ve bu uygulama sürümü yayındayken açın:** önceki
   sürümler mevcut şifreyi kimlik sunucusuna göndermez, ayar açıkken şifre değiştiremez.
3. **Authentication →** şifre güvenliği: "Leaked password protection" → **açık** (planınız
   destekliyorsa). Bilinen sızıntılarda geçen şifreleri reddeder.

**Bilinen sınırlar**
- **Alan adı paylaşımlıdır.** `www.dayson.tech` üzerindeki diğer proje (bayi sipariş uygulaması)
  tarayıcı için bu uygulamayla **aynı sitedir**. Çerez yolu çerezin o projenin sunucusuna gitmesini
  engeller, ama iki projeyi tarayıcının içinde birbirinden ayırmaz: o projede bir betik açığı (XSS)
  olursa, oturumu açık bir kullanıcının tarayıcısından bu uygulamaya onun adına istek gönderilebilir.
  Bu yüzden alan adına yalnız güvenilen projeler konur. Tam ayrım için uygulama ayrı bir alt alan
  adına (ör. `tahsilat.dayson.tech`) taşınır.
- İki adımlı doğrulama (MFA) yoktur; hesap güvenliği şifreye ve deneme sınırına dayanır.
- Kimlik sunucusuna uygulama atlanarak yapılan doğrudan denemeleri Supabase'in kendi istek sınırı
  karşılar (herkese açık anahtar tarayıcıya gönderilmez, ama gizli de sayılmaz).
- Kullanıcı **mevcut şifresini bilen** ve o anda açık oturumu olan birine karşı şifresini
  değiştirerek kurtulamayabilir (saldırgan aynı anda şifreyi geri değiştirebilir). Kuşku varsa
  Yönetici **Şifre sıfırla** ya da **Pasifleştir** kullanmalıdır: ikisi de hesabı o anda kapatır ve
  hesap yalnız yeni geçici şifreyle açılır.

---

## Sorun giderme

| Belirti | Çözüm |
|---|---|
| Site `404: NOT_FOUND` veriyor (deployment "Ready" olduğu halde) | Repo boşken import edildiyse Vercel framework'ü algılayamaz ve sayfaları servis etmez. Bu repodaki `vercel.json` bunu otomatik düzeltir — son kodu çekip yeniden deploy edin. Alternatif: Vercel → Settings → **Build and Deployment** → Framework Preset = **Next.js** → Redeploy. |
| "Eksik ortam değişkeni" hatası veya site sizi sürekli `/setup`'a atıyor | Vercel → Settings → Environment Variables'da Supabase anahtarlarının ve `SETUP_SECRET`'ın olduğundan emin olun (README adım 2–3), sonra **Redeploy** yapın. |
| `/setup` "Veritabanına ulaşılamadı" diyor | 4. adımdaki SQL henüz çalıştırılmamış. `0001_init.sql`'i Supabase SQL Editor'de çalıştırın. |
| `/setup` "Kurulum daha önce tamamlanmış" diyor | Normal — kullanıcılar zaten oluşturulmuş. Yeni kullanıcı/şifre işlemleri **Yönetim → Kullanıcılar**'dan yapılır. |
| Pazarlamacı hiç firma göremiyor | Firmaların sorumlu e-postası ile kullanıcının giriş e-postası birebir aynı olmalı. **Yönetim → Bayiler ve Sorumlular**'da firmaları işaretleyip **Sorumlu ata** deyin, **Listeden ata** ile hepsini bir kerede atayın ya da bayi listesini güncelleyip yeniden yükleyin. |
| Excel'de / tablolarda SORUMLU sütunu boş | Firmalara henüz sorumlu atanmamış. **Yönetim → Bayiler ve Sorumlular** → "Sorumlusu olmayanlar" süzgeci → işaretleyip atayın ya da **Listeden ata**'yı kullanın. |
| **Listeden ata** "Toplu atama için veritabanı güncellemesi gerekli (0014)" diyor | `0014_sorumlu_toplu.sql` henüz çalıştırılmamış. 4. adımdaki dosyaları sırayla, **son dosyaya kadar** çalıştırın. Önizleme bu dosya olmadan da çalışır; yalnız atama yapılamaz. |
| "Excel'e aktar" ya da "PDF indir" hata veriyor | `https://www.dayson.tech/tahsilat/api/saglik?belge=1` açın: `belge.excel.ok` ve `belge.pdf.ok` **true** olmalı (sunucu örnek birer dosya üretip boyutlarını döndürür). "Veritabanı güncellemesi (0009 / 0010) uygulanmamış" iletisi geliyorsa 4. adımdaki ilgili dosyayı çalıştırın. |
| Pano'da kart başlığı "Vadesi Geçmiş (Konsinye)", Firmalar'da sütun başlığı "Vadesi geçmiş (Konsinye)" yazıyor ya da Borçlar "Veritabanı güncellemesi gerekli" diyor | `0012_borclar.sql` henüz çalıştırılmamış ya da ondan sonra eski bir migration dosyası tek başına yeniden çalıştırılmış. 4. adımdaki dosyaları sırayla, **son dosyaya kadar** çalıştırın; sayfalar bir sonraki açılışta düzelir. |
| Pano'da "Acil takip için veritabanı güncellemesi gerekli (0013)." yazıyor | `0013_pano_acil.sql` henüz çalıştırılmamış ya da ondan sonra eski bir migration dosyası tek başına yeniden çalıştırılmış. 4. adımdaki dosyaları sırayla, **son dosyaya kadar** çalıştırın. |
| Pano'da **Acil takip** → "Ödemesiz" neredeyse bütün borçlu firmaları gösteriyor | Ödeme dosyası uzun süredir yüklenmemiş: son ödemeler 30 günden eski kalmış. Güncel ödeme dosyasını yükleyin (**İçe Aktarım**). |
| Giriş "Çok fazla hatalı deneme yapıldı" diyor | Deneme sınırı doldu (bkz. **Güvenlik**). 15 dakika sonra kendiliğinden açılır; beklemeden açmak için Yönetici **Şifre sıfırla** ile yeni geçici şifre verir (sayaç da sıfırlanır). |
| Giriş "Giriş hizmetine şu anda ulaşılamıyor" diyor | Veritabanına ya da kimlik hizmetine ulaşılamadı. Uygulama yeni güncellendiyse 4. adımdaki migration'ların — giriş için özellikle `0011_guvenlik.sql` — son dosyaya kadar çalıştırıldığını kontrol edin; `/api/saglik` `durum: ok` vermeli. |
| Giriş sayfasında "Oturumunuz sona erdi ya da hesabınız etkin değil" yazıyor | Şifreniz değişti / sıfırlandı, hesabınız pasifleştirildi ya da oturum süresi doldu. Yeniden giriş yapın; giremiyorsanız Yöneticiye başvurun. |
| Giriş 10–15 saniye sürüyor ("Giriş doğrulanıyor" yazısı) | Hesabın şifresi az önce değiştirilmiş: sistem, eski şifreyle açılmış olabilecek oturumları ayıklamak için bekliyor (bkz. **Güvenlik**). Giriş kendiliğinden tamamlanır. |
| Giriş sayfasında "diğer cihazlardaki oturumlarınızın hemen kapandığı doğrulanamadı" yazıyor | Çıkış sırasında veritabanına ulaşılamadı: o cihazdaki oturum kapandı, diğerleri en çok bir saat açık kalabilir. Yeniden giriş yapıp bir kez daha çıkış yapın; kuşku varsa Yönetici **Şifre sıfırla** kullansın. |
| Sıfırlanan hesap, verilen geçici şifreyle açılmıyor | Hesap yalnız **son** verilen geçici şifreyi kabul eder (arada yeniden sıfırlanmış ya da şifre değiştirilmeye çalışılmış olabilir). Yönetici yeniden **Şifre sıfırla** der. |
| Kural kaydı / önizleme "Düzenli ifade bazı metinlerde çok yavaş çalışıyor" diyor | İfadede iç içe ya da art arda sınırsız yineleme var. Sadeleştirin (sabit önek / sonek, belirli uzunluk) ya da "içerir" / "başlar" koşulu kullanın. |
| İrsaliye önizleme "Dosya makul sürede işlenemedi" diyor | Dosya çok büyük ya da bir tanıma kuralındaki düzenli ifade bu dosyada çok yavaş. **Yönetim → Tanıma Kuralları**'ndaki düzenli ifadeleri sadeleştirin, dosyayı yeniden deneyin. |
| Her girişte "Yeni şifrenizi belirleyin" sayfası açılıyor | Geçici şifreyle giriyorsunuz. Kendi şifrenizi belirleyin; ardından uygulama açılır. |
| Pano'da "Yedek (…) alınmadı: zamanlayıcı çalışmadı." yazıyor | `CRON_SECRET` tanımlı değil ya da değişken girildikten sonra yeniden dağıtım yapılmamış. Vercel → **Settings → Environment Variables** sayfasına bakın; düzeltince **Redeploy** yapın. Bu arada **Şimdi yedek gönder** ile elle yedek alınabilir. |
| Pano'da "Yedek (…) tamamlanamadı." yazıyor | Neden aynı satırda yazar: *anahtar geçersiz* → `RESEND_API_KEY`; *göndereni kabul etmedi* → alan adı Resend'de doğrulanmamış ya da `YEDEK_GONDEREN` başka bir alan adından; *sunucuya yazılamadı* → Supabase → Storage. Dosyalar üretildiyse **Son yedekler** listesinden indirilebilir. |
| Yedeğin e-postasında ya da listede "tamamlanmamış bir içe aktarmanın kayıtlarını da taşıyor" yazıyor | Yedek alınırken bir içe aktarma sürüyordu ya da yarıda kaldı. Aynı dosyayı İçe Aktarım'dan yeniden yükleyip onaylayın, sonra **Şimdi yedek gönder** deyin. Geri yükleme için bu yedeği değil, uyarısız olanı kullanın. |
| Yedek e-postası gelmiyor, listede "Yalnız saklandı" yazıyor | Alıcı seçilmemiş ya da e-posta gönderimi kurulmamış (bkz. **7) Yedek e-postası**). "Gönderildi" yazıyorsa ileti istenmeyen klasöründe olabilir. |
| İçe aktarma "yetkiniz yok" diyor | İçe aktarmayı yalnız Yönetici ve Tahsilat Yöneticisi yapabilir. |
| Rakamlar beklediğinizden farklı | **İnceleme** sayfasını kontrol edin: sınıflandırma bekleyenler, iadeler ve 31/12 kayıtları hesaplara katılmaz. Panodaki **Yeniden Hesapla** ile mutabakatı hemen tazeleyebilirsiniz (her gece kendiliğinden de yapılır). EUR tutarı boş ödemeler hiçbir borca yazılmaz: **İnceleme → Ödeme Tutarı**'ndan EUR girin. **Yönetim → Genel Bakış** veri sağlığını tek ekranda gösterir. |
| Çok sayıda irsaliye "Sınıflandırılmadı" | **Yönetim → Tanıma Kuralları**: sağdaki "Tanınmayan Belge No kalıpları"na tıklayın, deneme kutusunda sonucu görün, uygun kuralı ekleyip **Etkiyi önizle → Kaydet ve uygula**. |
| İçe aktarma "kurallar önizlemeden sonra değişti" diyor | Önizleme ile onay arasında tanıma kuralları değişmiş. Dosyayı yeniden önizleyip onaylayın. |
| Sayfalar yavaş açılıyor | `https://www.dayson.tech/tahsilat/api/saglik` açın: `sunucu_bolgesi` `fra1` ve `en_hizli_tur_ms` 60'ın altında olmalı (normalde ~35). Değilse Vercel'de son dağıtımın üretimde olduğunu ve `vercel.json`'daki bölgeyi kontrol edin. |

## Geliştiriciler için

```bash
npm install          # bağımlılıklar
npm test             # birim testleri (motor, parserlar, kategoriler, kurallar)
npm run dev          # geliştirme sunucusu → http://localhost:3000/tahsilat
npm run build        # üretim derlemesi
```

- Kimlik doğrulama tamamen sunucu tarafındadır (`@supabase/ssr`); tarayıcıya ne service-role ne de
  anon anahtarı gider. Oturumun tek kaynağı `rpc_oturum_profilim()`'dir (`src/lib/auth.ts`).
- RLS: istemci **salt okunur**; hiçbir tabloda istemci yazma politikası yoktur. Tüm yazmalar rol
  kontrolü yapan route handler'lardan geçer.
- **Yeni kod yazarken (güvenlik kuralları):**
  - Sayfa: `requireUser()` / `requireRole([...])`. API ucu: ilk satırda `apiSession([...roller])`;
    `null` dönerse 401/403. Geçici şifreyle giren kullanıcı için `apiSession` da `null` döner.
    `src/lib/__tests__/uclar.test.ts` bütün uçları tarar: ilk deyimi `apiSession` olmayan uç
    (açık muaf listesi dışında) ve rol saymayan yazma ucu testi düşürür.
  - Önizleme yayını canlı veriye yazamaz (`src/lib/ortam.ts`, ara katmanda "yazma kilidi"): GET /
    HEAD / OPTIONS dışındaki her istek reddedilir. Bu yüzden de durum değiştiren iş GET ile
    yapılmaz; zamanlayıcının GET ile çağırdığı uç kilidi kendisi denetler (`ortamDurumu()`).
  - GET / HEAD dışındaki bütün istekler (yol ne olursa olsun) ara katmanda (`src/middleware.ts`)
    köken denetiminden geçer; durum değiştiren işi **GET ile yapmayın**. Ara katmanın dışında
    kalan yalnız çatının kendi dosyaları ve `public/` altındaki tek parçalı resim adresleridir
    (`/logo.svg`); alt yolu olan hiçbir adres uzantısıyla kapsam dışına çıkamaz. `public/` altına
    alt klasör açmayın (`adres.test.ts` denetler).
  - Yeni tablo / fonksiyon API rollerine **kapalı doğar** (0011). Gereken hibeyi göçte açıkça verin:
    `grant select on public.<tablo> to authenticated;` ·
    `grant execute on function public.<f>(...) to authenticated, service_role;` — ve tabloya RLS +
    `my_role()` / `is_staff()` / `my_firm_ids()` kullanan bir SELECT politikası ekleyin.
  - `SECURITY DEFINER` fonksiyonlarda `set search_path = public, pg_temp` ve içeride rol denetimi şart.
  - Yalnız sunucunun (servis rolü) çağıracağı fonksiyon: gövdenin ilk satırı
    `perform public.yalniz_servis();` olsun ve hibe yalnız `service_role`'e verilsin (hibe bir gün
    yanlışlıkla genişlese de fonksiyon başka rolü reddeder).
  - Veri döndüren her şey `my_role()` üzerinden karar verir: `my_role()` pasif, profilsiz, oturumu
    kapatılmış ve geçici şifresini değiştirmemiş hesap için `NULL` döner. Yeni politikada / fonksiyonda
    yalnız `auth.uid()` ya da `auth.role() = 'authenticated'` ile yetinmeyin.
  - Bir kullanıcının oturumlarını kapatmak için `rpc_oturumlari_kapat` kullanın (kimlik sunucusundaki
    oturumu silmek tek başına yetmez: verilmiş erişim jetonu süresi dolana dek geçerli kalır).
  - Oturum geçerliliği tek yerde hesaplanır (`oturum_gecerli`): muaf oturum **ya da** (jeton,
    `sessions_valid_after` sınırından sonra verilmiş **ve** oturum, `sessions_created_after`
    sınırından sonra açılmış). Şifre doğrulayan yeni bir uç yazarsanız giriş ucundaki sırayı
    izleyin: `denemeBaslat` → şifre doğrulaması → `girisDogrula` (deneme, hesabın son oturum
    sınırından önce başladıysa oturum kapatılır ve şifre yeniden doğrulanır).
  - Kullanıcının yazdığı düzenli ifadeyi çalıştıran kod `src/lib/guvenlik/kuralSuresi.ts`
    üzerinden gider: kayıt / önizlemede `yavasKuralBul`, toplu çalıştırmada `sureliCalistir`
    (yalnız saf, eşzamanlı hesaplar için: kesilen işin `finally` blokları çalışmaz).
  - Sayfaya satır içi `<script>` / `onclick="..."` / `eval` eklemeyin (CSP engeller); dış kaynak
    (yazı tipi, betik, görsel) gerekiyorsa `src/lib/guvenlik/csp.ts` güncellenir.
  - Kullanıcıya dönen hata iletilerinde veritabanı / kimlik sunucusu ayrıntısı vermeyin; ayrıntı
    `console.error` ile sunucu günlüğüne yazılır.
- **Borçlar sayfası** (`src/components/takvim/`, `src/lib/borclar/`): sayfa TEK ağ turuyla açılır
  (`rpc_takvim`; `p_side` NULL = iki taraf). Kalemler ve gecikme dökümü istek üzerine gelir
  (`GET /api/borclar/kalemler`, `GET /api/borclar/gecikme` → `rpc_taksit_kalemleri`,
  `rpc_gecikme_dokumu`; kullanıcının oturumuyla, RLS altında). **Gecikmiş tanımı tektir:**
  `vade < bugün` ve `kalan > 0`; "bugün" sayfadan parametre olarak gider (rakam ile döküm aynı güne
  bakar). Koşul `rpc_takvim`, `rpc_gecikme_dokumu` ve `rpc_taksit_kalemleri`'nde harfiyen aynı
  yazılır; `rpc_pano_ozeti` (`vade_tum`) ve `rpc_firma_listesi` (`gecikmis_tum`) da aynı koşulu
  kullanır. **Değişmez:** `installments.remaining_eur_cents` hiçbir zaman eksi değildir; bunu hesap
  motoru sağlar (`src/lib/engine/reconcile.ts`), veritabanında CHECK yoktur. `kalan > 0` koşulu
  sayesinde elle bozulmuş (eksi kalanlı) bir satır da gecikmiş rakamlarını dökümden ayırmaz; testler
  bunu da sınar. Saf modüller: `src/lib/borclar/adres.ts` (adres ↔ süzgeç, eski adresler),
  `gecikmeDokumu.ts` (ay → firma ağacı, kalem durumu, gecikme metni, istek hatası iletileri ve
  **Konsinye / Peşin kırılımının tek kuralı ve sözü:** `tarafKirilimi` / `tarafKirilimiMetni`),
  `istek.ts` (uç girdisi), `ekran.ts` (başlığın altındaki kapsam cümlesi `kapsamSozu`; kutuların
  Konsinye / Peşin alt satırı `kutuKirilimi` — sayfadaki bütün kutular bu tek kuralı izler).
  **Ekrana yeni bir "gecikmiş" rakamı eklerseniz eşitlik testine de ekleyin:** Borçlar sayfasındaki
  rakam `takvim.int.test.ts` içindeki `gecikmisEsitlikleri` yardımcısına (süzgeç düğmesi rakamıysa
  `dugmeEsitlikleri`), Pano ya da Firmalar listesindeki rakam `vadeTum.int.test.ts`'e, Acil takip
  satırındaki rakam `panoAcil.int.test.ts`'e. Her rakam,
  dökümün (`rpc_gecikme_dokumu`) bir süzgeciyle kuruşu kuruşuna aynı olmalıdır. Dökümdeki "Firma
  kartında gör" bağlantısı `/firmalar/<id>#taksitler` adresine gider; firma kartı akarak geldiği
  için çatı o bölüme kendiliğinden kaydıramaz, kaydırmayı içerik gelince `BolumeKaydir`
  (`src/components/firmalar/`) yapar (geri / ileri ile gelindiyse tarayıcının konumuna dokunmaz).
- **"Vadesi geçmiş" iki tarafı birlikte sayar (0012).** Pano kartları, Firmalar listesi, firma
  kartı, Tahsilat Durum Raporu ve Borç Raporu vadesi geçmişi — gösterdikleri yerde 7 / 30 gün
  pencerelerini ve ilk vadeyi de — Konsinye + Peşin **birlikte** sayar; pencereler bugün dahildir
  (7 gün = bugün … bugün+6, 30 gün = bugün … bugün+29). **Bilerek yalnız Konsinye kalan iki yer:**
  Borçlar → Bakiye tablosu (`bakiyeVerisi(…, 'VADELI')`; üstündeki "Gecikmiş" kutusu dahil) ve
  "Vadeli Bakiyeler" Excel'i.
  - Göç yalnız **yeni anahtar** ekler; eski anahtarların anlamı ve değeri değişmez:
    `rpc_pano_ozeti` → `vade_tum`; `rpc_firma_listesi` satırında `gecikmis_tum`, `gecikmis_pesin`,
    `ilk_vade_tum`; `rpc_takvim` → `ozet.taraflar`, `ay_taraflar`, `kategoriler_tum` ve firma
    satırında `once_gecikmis`, `sonra_gecikmis`, `kalan_vadeli`, `kalan_pesin`, `gecikmis_vadeli`,
    `gecikmis_pesin`.
  - Uygulama anahtarın **yokluğunu** `=== undefined` ile sınar (0 ve `null` geçerli değerdir) ve
    anahtar yoksa eski, yalnız Konsinye rakamını **adını söyleyerek** gösterir ("Vadesi Geçmiş
    (Konsinye)", "İlk vade (Konsinye)"). Kural: iki tarafı sayan bir başlık (düğme, süzgeç
    seçeneği), yalnız Konsinye'yi sayan bir rakamın üstünde **asla** durmaz. Yeni bir isteğe bağlı
    anahtar eklerseniz aynı yolu izleyin.
  - Kararlar saf modüllerdedir, sayfalar yalnız çizer: `src/lib/pano/vadeKartlari.ts`
    (`panoVadeKartlari`: başlık, rakam, alt satır, tıklanırlık), `src/lib/firmaListe.ts`
    (`firmaGecikmisi`, `firmaIlkVadesi`, `firmaGecikmeHucresi`, `firmaToplamKirilimi`,
    `kapsamliAd`), `src/lib/firma/vadeOzeti.ts` (`firmaVadeOzeti`, `firmaGecikmeKirilimi`,
    `taksitDurumu`), `src/lib/rapor/tahsilatDurumuPdf.ts` (`kutuKirilimSatirlari`),
    `src/lib/export/vadesiGecmis.ts` (Borç Raporu'nun "Bakiyeler ve Alacaklar" sayfası).
  - Kırılım yazısını elle kurmayın: `tarafKirilimi` / `tarafKirilimiMetni` kullanın (iki tarafta da
    tutar varsa "Konsinye … · Peşin …", yalnız birindeyse "tamamı Konsinye" / "tamamı Peşin",
    tutar yoksa hiç). " · " ile ayrılmış satırı ekranda bölünmeden `ParcaliSatir`
    (`src/components/pano/`) çizer. Tek satırın sığmadığı yerde (Firmalar tablosunun hücresi, PDF
    kutuları) aynı yazı `kirilimSatirlari` ile taraf başına bir satıra bölünür: tek satırda yazılsa
    Firmalar tablosu 1366 px ekrana sığmaz. Borçlar kutuları ayrı kuralı izler (`kutuKirilimi`:
    yazılıyorsa iki taraf da yazılır, "tamamı …" denmez).
  - Testler: `gecikmeKurali.test.ts` (gecikmişi hesaplayan bütün saf işlevler aynı taksitlerle aynı
    sonucu verir; yeni bir hesap yazarsanız buraya ekleyin), `panoVadeKartlari.test.ts`, `firmaListe.test.ts`, `firmaVadeOzeti.test.ts`,
    `borclarEkran.test.ts`, `tahsilatDurumu.test.ts`, `duzeltmeYardimcilari.test.ts`; veritabanıyla
    `vadeTum.int.test.ts` (Pano = Borçlar özeti = döküm = Firmalar toplamı; eski bir göçü tek
    başına yeniden çalıştırmanın yeni anahtarları sildiği; dosya başındaki geri alma adımları) ve
    `rapor.int.test.ts`.
- **Acil takip (0013)** (`src/lib/pano/acilTakip.ts`, `src/components/pano/AcilTakip.tsx`): veritabanı
  firma başına **ham tutarı** verir (`rpc_pano_ozeti` → `acil`; aynı alanlar `rpc_takvim`'in firma
  satırında), kimin hangi ölçüte gireceğine, sıraya, kesime ve rozete yalnız saf modül karar verir.
  Yeni ölçüt = `AcilOlcut`'a bir ad + `OLCUTLER` tablosuna bir satır; eksik etiketi ve bağlantıyı
  TypeScript gösterir.
  - **`siralamaTutari`** ölçütlerin baktığı gecikmiş tutarı veren tek işlevdir: gecikmişten düşülecek
    bir kalem (ör. bekleyen tahsilat) yalnız orada eklenir. Satırda görünen rakam ve gecikme dökümü
    bundan etkilenmez; ikisi `vadeTum.int.test.ts` / `panoAcil.int.test.ts` ile birbirine bağlıdır.
  - **Gecikme yükü** = Σ (kalan × gecikme günü), kuruş × gün; ekranda **ortalama gecikme** olarak
    okunur (yük ÷ gecikmiş tutar). **Son ödeme** = firmanın borcuna işlenmiş son ödemenin günü; alacağa
    kalan ya da tarihi okunamamış ödeme sayılmaz. Gün, kaydın UTC günüdür: içe aktarma dosyadaki tarih
    ve saati olduğu gibi UTC etiketiyle yazar (`excelSerialToTimestamp`), firma kartı da böyle okur.
  - Pano ile Borçlar **aynı kuralı** çağırır (`odemesizMi`): "Ödemesiz" görünümünün firma sayısı
    Borçlar'daki "Ödemesiz" kutusunun gösterdiği sayıdır (taraf ve kategori seçili değilken; seçiliyken
    alt sınır o seçimin gecikmişine uygulanır).
  - **Borçlar'ın açılış adresi:** `/borclar?sirala=yuk&gecikmis=1&odemesiz=1` tablonun yalnız **ilk**
    sırasını ve süzgecini söyler (`src/lib/borclar/adres.ts` → `borclarAcilisiOku`). Parametreler adreste
    durur: firmaya girip "Geri" diyen ya da sayfayı yenileyen, listeyi bağlantının açtığı haliyle bulur
    (elle yapılan sıralama ve süzgeç saklanmaz; ay ve süzgeç düğmeleri parametreleri düşürür). **Adresi
    sayfa açılırken `window.history.replaceState` ile temizlemeyin:** çatı bu çağrıyı "geri yükleme" sayıp
    bekleyen gezinmeyi atar; tablo kurulurken tıklanmış menü bağlantısı kaybolur (yavaş sunucu
    taklidiyle denendi: 8 tıklamanın 8'i kayboldu; adrese dokunulmayınca hiçbiri).
- **Listeden toplu ata (0014)** (`src/lib/sorumlu/`, `src/components/yonetim/ListedenAta.tsx`): liste
  **tarayıcıda** okunur ve eşleştirilir; sunucuya yalnız onaylanan `{firmId, email, eski}` satırları
  gider. Modüller saftır: `liste.ts` (metin / sayfa → satırlar; atlanan her satır nedeniyle),
  `kitap.ts` + `dosya.ts` (Excel; SheetJS yalnız dosya seçilince yüklenir), `eslestir.ts` (eşleşme
  sırası, satır durumları, atanacaklar), `takmaAd.ts` (`firma_eslestirme.json`), `yazilar.ts`.
  - **Her kaynak satırı tam bir durumda sayılır** (`SATIR_DURUMLARI`); yeni bir durum eklerseniz
    ekranda bir bölümü de olmalıdır, yoksa satır sessizce kaybolur.
  - Kesin sayılan eşleşmeler: kod, eşleştirme dosyası, tam ad ve unvan (yazılan **her** sözcüğün
    karşılığı var, unvanın kalanı yalnız LTD / SAN / TİC gibi ekler, aynı sözcükle başlayan başka firma
    yok). **Yazılan ek atılmaz:** "ÖZ-SAN BOYA" için "ÖZ BOYA" yalnız adaydır, kullanıcı seçer. Harf
    benzerliği tahmini yoktur.
  - Kısa ad **öneridir**, "kontrol ettim" işareti olmadan atanmaz; satır "zaten atanmış" ya da
    "yinelenen" çıksa da bakılacaklar arasında görünür (tahmin yanlışsa asıl firma sorumlusuz
    kalırdı). Onaylar **görülene** verilir: `kisaAdAnahtari` (firma + yazı) ve `uzerineAnahtari`
    (firma + şimdiki sorumlu + hedef) değişirse işaret düşer; onay penceresi açıldığı andaki listeyi
    gösterir ve onu gönderir.
  - Satır kalkınca sonraki satır imlecin altına kayar: önizleme bölümü çift tıklamanın ikinci tıkını
    yok sayar (`src/lib/tekrarTik.ts`). Düğmesi satırı kaldıran yeni listelerde de kullanın.
  - `rpc_sorumlu_toplu_ata` tek işlemdir: `eski` tutmuyorsa, firma yoksa ya da hedef etkin pazarlamacı
    değilse **hiçbir şey yazmaz** ve nedeni döner (uç `409` verir, ekran yenilenir).
  - `firms.pazarlamaci_email` hangi yoldan yazılırsa yazılsın veritabanı tetikleyicisi kenar boşluğunu
    atar ve harfleri küçültür (`sorumlu_eposta_duzle`): görünürlük kuralı `my_firm_ids()` boşluk
    kırpmadan karşılaştırır. Tetikleyici hiçbir yazmayı reddetmez.
- **Günlük yedek ve irsaliye uyarısı (0015)** (`src/lib/gunluk/`, `src/lib/yedek/`): saatler ("dilim")
  ayardır; zamanlayıcı onları bilmez, 5 dakikada bir `api/cron/gunluk-isler`'i çağırır.
  - **Kural tek yerdedir:** hangi dilimin geçtiği ve uyarının açık olup olmadığı `gunluk/dilim.ts`'te
    (saf). Zamanlayıcı, durum ucu (`api/uyari/durum`), Pano kartı (`gunluk/kart.ts` + `yazilar.ts`) ve
    ayar ekranı oradan okur; tarayıcıda kural yoktur.
  - **Yedeğin işi** `yedek/calistir.ts`: `rpc_yedek_al` dilimi atomik alır (iki çağrıdan biri), üç dosya
    üretilir (`topla.ts`), özel kovaya yazılır (`depo.ts`), gönderilir (`eposta.ts`). Her adım bitince
    kaydedilir; yeniden deneme yalnız eksik kalanı yapar. Gönderim aynı ileti için aynı
    `Idempotency-Key`'i taşır: ileti metnine o anın saatini yazmayın, yoksa yeniden deneme ikinci bir
    e-posta gönderir.
  - İçe aktarma tek veritabanı işlemi değildir. Yedek, bitmemiş bir aktarmanın kayıtlarını görürse
    (`topla.ts` → `bitmemisAktarma`) bekleyip yeniden okur; bitmezse uyarısıyla gider.
  - **Yeni tablo ekleyen her göç** tabloyu `yedek/kapsam.ts`'teki iki listeden birine yazar:
    `YEDEK_TABLOLARI` (geri yükleme sırası ve kuralıyla) ya da `YEDEK_DISI` (nedeniyle).
    `yedekVeri.int.test.ts` eksik tabloyu yakalar, dosyayı boş bir veritabanına geri yükler ve hesabın
    aynı çıktığını sınar. Kitabın biçimi `tamVeriKitabi.ts`'tedir ve `betikler/geri-yukle.mjs` ona
    dayanır: ikisi birlikte değişir. Tablo başına içerik özeti de ikisinde aynı hesaplanır.
  - *Gelen ödemeler* dosyası içe aktarmadan geçtiğinde hiçbir kaydı değiştirmemelidir (aynı test).
    HEDEF FİŞ NO / HEDEF AÇIK EUR sütunları bu biçimde yoktur: dosyada olmayan sütun kayıtlı değeri
    silmez (`odemelerHedef.test.ts`).
  - **Uyarı penceresi** (`src/components/IrsaliyeUyarisi.tsx`) tarayıcının kendi `<dialog>`'udur ve açık
    başka pencerenin üstünde açılır. Kullanıcının yazdığını kaybettirebilecek ekranlar
    `useKaydedilmemis(değişti)`, dosya aktaran ekranlar `useAktarimSuruyor(sürüyor)` ile haber verir
    (`gunluk/mesgul.ts`); yeni bir form yazarsanız siz de çağırın. Kaydedildikten sonra da yazısı
    ekranda duran form köküne `data-kendi-bildirir` alır; yoksa kayıtlı yazı "kaydedilmemiş" sayılır.
  - Ses `public/uyari.wav`'dır; `node betikler/uyari-sesi.mjs` üretir (dışarıdan alınmış ses yok).
  - **Yerel deneme:** `RESEND_BASE_URL` gönderimi sahte bir uca çevirir; yalnız yerelde dikkate alınır.
- **Sayfanın ek verisi:** bir sayfaya yeni göçe bağlı bir bölüm eklerken onu ana okumanın **yanında**
  (`Promise.all`) `ekVeri(yer, istek)` ile isteyin (`src/lib/gocEksik.ts`): göç yoksa bölüm görünmez, o an
  alınamadıysa yerinde "alınamadı" yazar, sayfanın gerisi her durumda çalışır.
- **Pencereler** (`src/components/ui/Modal.tsx`; onay pencereleri `ConfirmDialog`): pencere sayfanın
  en üst katmanında, `document.body`'nin altında çizilir. Açan satırın yarı saydamlığını, üst
  çubuğun altında kalmayı ve **yazı boyutunu** devralmaz: içeriğin yazı boyutunu pencerenin içinde
  verin. Açılıştan sonraki ilk 400 ms'deki tıklar ve basılı tutulan Enter pencereye hiç ulaşmaz
  (`src/lib/acilisKorumasi.ts`): pencereyi açan çift tıklama ya da Enter, içindeki düğmeyi
  çalıştırmaz. Tarayıcı denemesi yazarken pencere açıldıktan sonra en az 450 ms bekleyin.
- **Göç eksik tanısı** (`src/lib/gocEksik.ts`): "Veritabanı güncellemesi gerekli" kartını gösterirken
  ya da bir uçtan `503` dönerken **`gocEksikMi(yer, e)` kullanın** (`yer` = sayfa / uç adı). Tanıyı
  koyar **ve** asıl hatayı sunucu günlüğüne yazar (`<yer> (göç eksik):`); kart kullanıcıya nedeni
  söylemediği için günlükte durmayan hata sonradan bulunamaz. Göç eksik değilse `false` döner ve
  hiçbir şey yazmaz: o hata olağan yolundan gider (`throw` / `500`), yutmayın. Tanı
  `isMissingRelationError`'dadır ve yalnız "nesne yok" hatalarını sayar: PostgREST'in `PGRST202` /
  `PGRST205` kodları (tam eşleşme: hata nesnesinin `code` alanı ya da `src/lib/queries.ts`'in
  iletinin **sonuna** eklediği kod — `rpc_x: … (PGRST202)`) ve "relation / function / column … does
  not exist", "could not find the table / function", "could not find … in the schema cache"
  iletileri. İletide "schema cache" sözünün geçmesi **yetmez**: PostgREST'in geçici `PGRST002`
  hatası ve başka her sunucu hatası (zaman aşımı, yetki, ağ) göç eksik **değildir**.
  `queries.ts`'teki ileti biçimini değiştirirseniz `gocEksik.test.ts` düşer. Uçlar tanıdan sonra
  `503` ve `kod: "goc_gerekli"` döner (`/api/borclar/gecikme`, `/api/borclar/kalemler`).
  `gocEksikMi` "fonksiyon var ama eski" durumunu da tanır (`eskiTakvimFonksiyonuMu`): 0012 öncesi
  `rpc_takvim`, taraf verilmeyince `rpc_takvim: geçersiz taraf NULL` diye reddeder. Taraf
  verildiğinde eski fonksiyon yanıt verir; Borçlar sayfası onu yanıtta `kategoriler_tum` anahtarının
  yokluğundan tanır ve günlüğe yazar.
- **Gezinme bekçisi** (`src/components/GezinmeBekcisi.tsx`, `src/lib/gezinme/durtme.ts`,
  `src/lib/gezinme/yenile.ts`, `src/instrumentation-client.ts`): Next 15.5'in içindeki React'te,
  ekranın eski haliyle beklediği geçişlerde (süzgeç düğmesi, ay seçimi, aynı bölümdeki sekme, kayıt
  sonrası sayfa yenilemesi) "veri geldi" haberinin ekran çizimi sırasında kaybolduğu bir yarış var:
  tıklama hiçbir şey yapmamış gibi kalır, kullanıcı başka bir şeye dokununca tamamlanır. Bekçi,
  takılmanın doğabileceği anların ardından hiçbir şey çizmeyen boş bir güncelleme ("dürtme")
  yaparak askıdaki geçişi yeniden denetir (ayrıntı `durtme.ts`'in başında). **Kaldırmayın.**
  - **İki işaret.** (1) Pencere olayı `GEZINME_BASLADI`: bağlantı tıklaması, `router.push` /
    `router.replace` ve tarayıcının geri / ileri düğmesi için Next'in `onRouterTransitionStart`
    kancası gönderir (`src/instrumentation-client.ts`). Next bu kancayı sayfa yenilemesi için
    **çağırmaz**; yenilemede olayı `useYenile()` gönderir. (2) Uygulamanın kendi kökünden bir
    `fetch` isteği ya da betik dosyası tamamlandı (tarayıcının kaynak zamanlaması kayıtları).
  - **Kural: bileşenlerde `router.refresh()` yazılmaz.** `const yenile = useYenile()`
    (`src/lib/gezinme/yenile.ts`), sonra `yenile()`: önce bekçiye işaret verir, sonra sayfayı
    yeniler. `gezinme.test.ts` `src/` altındaki bütün kaynakları (testler dışında) tarar;
    `refresh` adlı üye `yenile.ts` dışında herhangi bir biçimde kullanılırsa test düşer
    (`router.refresh()`, `router?.refresh()`, `router['refresh']()`, `onClick={router.refresh}`,
    `const { refresh } = useRouter()`). Yönlendiriciyle ilgisi olmayan bir `refresh` üyesi
    gerekirse testte açıkça, gerekçesiyle muaf tutulur.
  - **Dürtme dizisi.** Her işaretten sonra `DURTME_GECIKMELERI_MS` anlarında dürtülür: 0, 60, 200,
    500, 1200, 3000 ms (yeni işaret bekleyen dürtmeleri iptal eder; dizi baştan kurulur). **İlk
    dürtme hemen yapılır; sonrakiler, gecikmeleri dolduktan sonra tarayıcı boş kaldığında**
    yapılır (`requestIdleCallback`; tarayıcı hiç boş kalmazsa en geç `BOSTA_ZAMAN_ASIMI_MS` =
    10.000 ms sonra). **Boşta bekleyen dürtmeler birikmez:** hepsi tek istekte birleşir, tarayıcı
    boş kalınca bir kez dürtülür. `requestIdleCallback` olmayan tarayıcıda (Safari) bütün dürtmeler
    düz zamanlayıcıyla, vaktinde yapılır: koruma aynıdır, aşağıdaki gecikme orada sürer.
  - **Neden boşta.** Dürtme geçiş önceliğinde boş bir güncellemedir. Aynı ya da daha yüksek
    öncelikte süren çizimi (tıklama, yazı girişi, süren bir geçiş) kesmez — istisnası: React geçiş
    şeritlerini sırayla dağıtır, sıra başa döndüğünde süren bir geçiş çizimi bir kez baştan
    başlar. Daha **düşük** öncelikli işi ise yarıda kesip baştan başlatabilir: "yükleniyor"
    iskeletinin ardından sayfa içeriğinin çizimi, tam sayfa yüklemesinden sonra içeriğin
    etkileşime açılması (hydration), çizimi bitmiş ama React'in 300 ms'lik gösterme beklemesinde
    duran içerik. Bunlarda hiçbir şey takılmaz ve kaybolmaz; bedel yinelenen çizim ve yavaş
    cihazda gecikmedir. Askıda kalmış geçişte tarayıcı zaten boştur: dürtme vaktinde gelir;
    içerik çizilirken ise çizimin bitmesini bekler.
  - **Ölçüm** (26.12.2026; yerel üretim derlemesi; 180 firmalık uydurma veri; başsız Chromium,
    işlemci 4×, 6× ve 20× yavaşlatılmış; kol başına 14 deneme, kollar sırayla dönüşümlü; Pano →
    Borçlar; sayfa verisine 300 ms yapay gecikme; tıklamadan tablonun görünmesine kadar geçen
    süre, medyan):

    | | düz zamanlayıcı (eski) | boşta dürtme (yeni) | bekçi kapalı |
    |---|---|---|---|
    | 4× yavaş | 724 ms | 689 ms | 678 ms |
    | 6× yavaş | 996 ms | 851 ms | 858 ms |
    | 20× yavaş | 2768 ms | 2746 ms | 2750 ms |

    Bu ölçümde düz zamanlayıcıyla tablo, bekçisiz derlemeye göre 4×'te 46 ms (%7), 6×'da 138 ms
    (%16) geç görünüyordu; boşta dürtmeyle fark gürültünün içindedir (4×: +11 ms, 6×: −7 ms). 20×'te
    üç kol aynıdır. Yapay gecikme olmadan aynı üç kol: 4×: 477 / 453 / 470 ms; 6×: 827 / 654 / 624 ms.
    Fark ölçümden ölçüme oynar (bir önceki turda 4×'te %21, 6×'da %12 çıkmıştı); kural değişmez:
    düz zamanlayıcı yavaş cihazda geciktirir, boşta dürtme geciktirmez.
  - **Çok uzun çizim denemesi.** Dürtmeler neden tek istekte birleşir ve üst sınır neden 10 sn:
    uygulamanın sayfasıyla değil, Next'in kendi React'iyle kurulan ve çizimi kesintisiz 2,5 sn süren
    yapay bir sayfayla, gerçek Chromium'da denendi. İçerik bekçisiz 2,83–2,86 sn'de, dürtmelerin
    ayrı ayrı bekleyip 2 sn'de zorlandığı önceki sürümde 7,84–7,85 sn'de (çizim beş kez baştan
    başladı), şimdiki sürümde 2,82–2,85 sn'de göründü.
  - **Takılma denemesi** (aynı gün, aynı veri, boşta dürtmeli derleme): her deneme yeni bir
    sekmede yapılır; sayfa tam yüklendikten 1,2 sn sonra bağlantıya tıklanır; adres 3 sn içinde
    değişmezse "takıldı" sayılır. Beş senaryo (Borçlar → "Konsinye tarafı" süzgeci · Borçlar →
    "Peşin tarafı" süzgeci · Borçlar → "Önceki ay" · Borçlar → "Bakiye tablosu" sekmesi · Pano →
    Borçlar) × sayfa verisine üç yapay gecikme (0, 120, 400 ms) × 20 = **300 deneme, 0 takılma**.
    Tek işaretle kontrol (yalnız gezinme işareti, sonra yalnız ağ işareti; 120 ms gecikme; her
    biri iki senaryo × 12): **48 deneme, 0 takılma**. Aynı veriyle bekçi **kapalıyken** "Konsinye
    tarafı" süzgeci senaryosunda **16 denemenin 14'ü takıldı** (Pano → Borçlar'da 16 denemenin
    hiçbiri): deneme takılmayı üretebiliyor.
  - **Bilinen sınır.** Tarayıcı kaynak zamanlaması kayıtlarını vermiyorsa (gizlilik ayarı
    sıkılaştırılmış tarayıcılar) yalnız 1. işaret kalır; onun son dürtmesi başlangıçtan 3 sn
    sonradır. Takılan geçişin yanıtı o 3 sn içinde tamamlandıysa sıradaki dürtme kurtarır (en çok
    1,8 sn bekler); daha geç tamamlandıysa bekçi o geçişi kurtaramaz (eskisi gibi, kullanıcının
    bir sonraki dokunuşuna kalır).
  - **Ölçümler ne zaman yinelenir.** Diziyi ya da zaman aşımını değiştiren, **hem ölçümü hem
    takılma denemesini** yineler; değerler ölçmeden değiştirilmez. Ölçüm ve deneme betikleri depoda
    değildir: yöntem yukarıdaki gibidir (180 firma, depodaki 36 firmalık uydurma setin yerelde
    çoğaltılmış halidir).
  - **Ne zaman kaldırılır.** Next / React yükseltmesinden sonra hâlâ gerekli mi diye şöyle bakılır:
    kök yerleşimden (`src/app/layout.tsx`) `<GezinmeBekcisi />` satırını çıkarın,
    `npm run build && npm start`, Borçlar'da sayfayı her seferinde yenileyip bir kategori düğmesine
    20 kez tıklayın. Deneme **gerçeğe yakın hacimde veri yüklüyken** yapılır (canlıya yakın bir
    kopya ya da en az uydurma veri seti; bkz. Kurulum → Test ortamı): boş ya da birkaç satırlık
    veritabanında sayfa az parçayla gelir, yarış seyrek kaybedilir ve deneme "bekçiye gerek yok"
    diye yanıltır. Adres ve tablo her seferinde değişiyorsa bekçi silinebilir; bir kez bile
    değişmiyorsa kalır. Silinecekler: `GezinmeBekcisi` bileşeni (kök yerleşimdeki satırıyla),
    `src/instrumentation-client.ts`, `src/lib/gezinme/durtme.ts` ve `gezinme.test.ts`.
    `yenile.ts` **kalır**: içinden yalnız olay satırı (ve `durtme` içe aktarması) çıkarılır,
    yardımcıda `router.refresh()` kalır; bileşenler `useYenile()` kullanmayı sürdürür.
- **Geç yanıt** (`src/lib/gezinme/gecYanit.ts`, `isSirasi.ts`, `catiSurumu.ts`; `next.config.ts`): bir
  bağlantıya tıklanınca Next önce iskeleti gösterir, sayfanın verisini ayrıca ister. O veri, kullanıcı
  başka yere geçtikten ya da sayfa yenilendikten **sonra** gelebilir; üst üste gelen işleri de Next bir
  kuyrukta yürütür. Next 15.5.31 bu iki yerde hata yapıyor; iki küçük dosya önlerine geçer.
  **Kaldırmayın.**
  - **Dört belirtisi vardı.** (1) *Yanlış sayfa:* menüde ikinci tıklamadan, "Geri"den ya da Borçlar'da
    ikinci süzgeçten sonra gelen yanıt, açık olan sayfanın yerine eskisini koyuyordu: adres
    `/borclar`, ekranda Firmalar; ya da "Peşin tarafı" seçiliyken tabloda Konsinye rakamları.
    (2) *Açılmayan sayfa:* yarıda bırakılan bir firma kartına 30 sn içinde dönülünce kart iskelette
    kalıyor, sunucuya istek bile gitmiyordu. (3) *Donan ekran:* yavaş sayfa beklenirken üst üste iki
    yere daha tıklanırsa, ya da aramadan bir firma seçilip vazgeçilirse ekran iskelette kalabiliyor,
    yeni bir tıklamaya kadar düzelmiyordu. (4) *Eski rakam:* kayıttan hemen sonra başka sayfaya
    geçilirse kayıt sonrası yenileme iptal oluyor, ilk sayfaya 30 sn içinde dönülünce kayıttan önceki
    hali görünüyordu (sorumlu atanmış, listede "atanmadı"); kayıt sürerken açılan sayfada da kayıttan
    önce okunmuş veri, yenisinin üstüne yazılabiliyordu.
  - **Ne yaparlar.** `gecYanit.ts`: yanıt açık olan sayfa için istendiyse ve sayfada ondan sonra
    istenmiş veri yoksa iş olduğu gibi Next'in kendi koduna bırakılır; yoksa yanıt **atılır**: ekran,
    adres ve geçmiş değişmez. Terk edilen sayfaya dönülürse verisi yeniden istenir. `isSirasi.ts`: yeni
    tıklama süren işi iptal edince kuyruğun sonunu gösteren kaydı düzeltir (ardından gelen yanıt
    kaybolmaz), önüne geçilen işlerin sonucunu ekrana ayrıca verir, iptal edilen yenilemeyi yeni sayfa
    içeriğiyle göründükten sonra yeniden yaptırır (daha erken verilse o sayfanın gelmiş verisi
    yenilemenin arkasında beklerdi; bu yenileme başarısız olursa yok sayılır, açık sayfa baştan
    yüklenmez). İşlerin sırasına ve içeriğine karışmaz.
  - **İskeletlerde (`loading.tsx`) `aria-busy="true"` bulunmalı:** sayfanın içeriğiyle göründüğü,
    iskeletin kalkmasından ve adres çubuğundan anlaşılır (`gecYanit.test.ts` denetler).
  - **Atılan yanıtı "dönülürse hazır olsun" diye belleğe koymayın.** Denendi: sayfanın bellekteki yeri
    bu arada silinmişse (firma kartına tıkla → hemen Geri → süzgeç → Pano) Next veriyi bir üst bölüme
    yazdı, Pano'nun yerinde firma kartı durdu.
  - **Nasıl takılır.** Next'in dosyalarına dokunulmaz: `next.config.ts` tarayıcı paketi derlenirken iki
    modülün yerine bu dosyaları koyar (`YERINE_KONANLAR`); dosyalar da Next'inkini çağırır. Yalnız
    denendikleri sürümde takılırlar (`GEC_YANIT_NEXT_SURUMU`): kurulu Next başka bir sürümse
    yerleştirme **yapılmaz**, derleme günlüğüne `UYARI: gecYanit.ts …` yazılır, gezinme Next'in kendi
    koduyla (eski kusurlarıyla) çalışır. `npm run dev` (Turbopack) da takmaz; Next geliştirmede
    sayfaları önden yüklemez.
  - **Ölçüm** (26.12.2026; yerel üretim derlemesi, uydurma veri, başsız Chromium). İlk dört satırda ilk
    sayfanın yanıtı 1,5 sn, ikincininki 0,2 sn; sonraki üçte araya giren isteklerin yanıtı 1–4 sn
    geciktirildi. Son satırda her tur 5–9 rastgele harekettir (menü, firma kartı, süzgeç, Geri, İleri,
    yenileme; 0–1,3 sn arayla), yanıtlar 0,05–2,8 sn geciktirildi; her turun sonunda adres, ekrandaki
    sayfa ve seçili süzgeç karşılaştırıldı:

    | deneme | düzeltmesiz | düzeltmeli |
    |---|---|---|
    | menüde art arda iki tıklama: yanlış sayfa | 24 denemede 24 | 24 denemede 0 |
    | menü, hemen ardından "Geri": yanlış sayfa | 24 denemede 24 | 24 denemede 0 |
    | Borçlar'da art arda iki süzgeç: yanlış tablo | 6 denemede 6 | 6 denemede 0 |
    | yarıda bırakılan firma kartına dönüş: açılmıyor | 4 denemede 4 | 4 denemede 0 |
    | aramadan firma seçip vazgeçme: ekran donuyor | 6 denemede 6 | 6 denemede 0 |
    | sorumlu ata → hemen başka sayfa → dön: eski liste | 6 denemede 6 | 6 denemede 0 |
    | sorumlu atanırken Firmalar'ı aç: eski liste | 6 denemede 6 | 6 denemede 0 |
    | rastgele gezinme: yanlış sayfa ya da donan ekran | 92 turda 27 | 294 turda 0 |

  - **Bunun yerine her sayfaya ayrı `loading.tsx` koymayın:** Next o zaman başka sayfaya ait geç yanıtı
    atar ama o sayfayı "verisi istendi" diye bırakır; ikinci belirti (ayrı `loading.tsx`'i olan firma
    kartında görülen) bütün sayfalara yayılırdı. Aynı sayfanın iki süzgeci arasında ise yanıtı yine
    atmaz: yanlış tablo gelmeyi sürdürürdü.
  - **Next yükseltilince** `gecYanit.test.ts` iki yerden konuşur. *Sürüm testi* her yükseltmede düşer.
    Adı *"Next'in kendi …"* diye başlayan testler ise Next o hatayı düzelttiyse düşer: *indirgeyicisi*
    testlerinin hepsi düşerse `gecYanit.ts`, *kuyruğu* testlerinin hepsi düşerse `isSirasi.ts` silinir
    (`YERINE_KONANLAR`'daki satırı ve testleriyle); ikisi de silindiyse `catiSurumu.ts` ve
    `next.config.ts`'teki yerleştirme de gider. Düşmeyen test varsa o düzeltme gereklidir:
    `GEC_YANIT_NEXT_SURUMU` yeni sürüme çekilir, `npx next build` ile yukarıdaki denemeler (sayfa verisi
    istekleri, `_rsc=`, geciktirilerek) yinelenir.
- Para hesapları EUR **tam kuruş (cent) tamsayısıyla** yapılır; TL tutarlar bilgi amaçlıdır.
- Mutabakat sürümlüdür: her hesap yeni `recon_run` altına yazılır, sonra işaretçi çevrilir —
  yarım sonuç asla görünmez. Motor deterministiktir (aynı veri → aynı tahsis).
- Biçimli Excel (`exceljs`): sayfanın bütün hücreleri, biçimleri ve formülleri saf bir **sayfa
  planı** olarak kurulur (`src/lib/bakiye/sayfaPlani.ts`, exceljs içe aktarmaz — birim testli);
  `src/lib/export/exceljsYaz.ts` yalnız dosyaya aktarır. Ekrandaki tablo, Excel ve raporlar aynı
  modelden (`src/lib/bakiye/model.ts`) beslenir. `exceljs` derlemeye gömülür; `next.config`'te
  `serverExternalPackages`e **eklemeyin** (dosya izleme bir alt bağımlılığı kaçırır, canlıda 500 verir).
- PDF (`pdfmake`): `src/lib/pdf/pdf.ts` (yazı tipi bellekten, adres ve dosya erişimi kapalı) ve
  `src/lib/pdf/parcalar.ts` (ortak parçalar). Rapor sayıları saf `src/lib/rapor/tahsilatDurumu.ts`
  içinde kurulur; belge kurucu yalnız dizer. Prosedürün içeriği tek kaynaktadır
  (`src/lib/yardim/icerik.ts`); Yardım sayfası ve PDF ondan üretilir. `pdfmake` de derlemeye gömülür.
  pdfmake taşan metni kesmez (alt satıra indirir); tek satırda kalması gereken hücreler
  `src/lib/pdf/olcu.ts` (Roboto harf genişlikleri, `sigdir`) ve `src/lib/rapor/unvan.ts`
  (`kisaUnvan`) ile sütun genişliğine sığdırılır. Yazı tipinde olmayan karakterler (→ gibi)
  `src/lib/pdf/karakter.ts` içinde eşdeğeriyle değiştirilir; testler belgedeki bütün metinleri denetler.
- **Depo herkese açıktır.** Müşteri adı ya da tutarı taşıyan dosya (Excel tabloları, eski ödeme
  aracının dosyaları, ekran görüntüleri) depoya girmez; çalışma dosyalarını `/calisma/` altında
  tutun (`.gitignore`'dadır). `src/lib/__tests__/depo.test.ts` izlenen dosyaları denetler.
  Testler uydurma veriyle çalışır; gerçek dosya isteyen testler `*.real.test.ts` adını taşır ve
  ortam değişkeni verilmedikçe atlanır.
- Uydurma veri (`src/lib/tohum/`): `uret.ts` saf ve tekrarlanabilir üreticidir (bütün tarihler
  "bugün"e göre kayar, kayıt kimlikleri sabittir); `yukle.ts` üretilen veriyi gerçek içe aktarma
  adımlarından (ayrıştırıcılar → önizleme satırları → onay → hesap) geçirir. Yalnız ekler ve
  günceller, silmez. Uç: `POST /api/admin/tohum` (yalnız test veritabanı; bkz. Kurulum → Test ortamı).
- Veritabanı entegrasyon testleri (yerel PostgreSQL; tüm migration'lar sırayla kurulur — RLS,
  sayfa fonksiyonları, kategori/kural akışları): `PG_TEST_SOCKET=/tmp/pgs npm test`
- Gerçek dosyalarla entegrasyon testleri: `PG_TEST_SOCKET=... IRSALIYE_FILE=... ODEMELER_FILE=... BAYILER_FILE=... npm test`
