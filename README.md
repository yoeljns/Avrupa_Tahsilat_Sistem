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
  üçlüsü. Üstte özet kutuları ve **yaşlandırma** (vadesi gelmemiş · 1-30 · 31-60 · 61-90 · 90+ gün),
  altlarında Konsinye / Peşin kırılımı. Firma arama, sorumlu / yalnız gecikmiş süzgeçleri,
  sıralama, ay listesi, sabit başlık, yazdırma ve mobil görünüm. Eski `/konsinye` ve `/pesin`
  adresleri (yer imleri) Borçlar'ı ilgili taraf seçili olarak açar.
- **Kalemler ve gecikme dökümü:** bir haftaya tıklayınca o aralığın **kalemleri** açılır (fiş no,
  irsaliye tarihi, vade, kategori, borç, ödenen, kalan, gecikme günü). Sayfadaki her **gecikmiş**
  rakamı da tıklanır (satır, "Önceki / Sonraki aylar", alt toplam, özet ve yaşlandırma kutuları,
  süzgeç düğmeleri): gecikmiş borç **vade ayına göre** dökülür; ay açılınca firmalar (tutara göre),
  firma açılınca kalemler gelir. Dökümün toplamı tıklanan rakama **kuruşu kuruşuna** eşittir;
  sayfadaki süzgeçler (taraf, kategori, sorumlu, arama) dökümde de geçerlidir.
- **Bakiye tablosu ve "Vadeli Bakiyeler" Excel'i:** **Borçlar → Bakiye tablosu** sekmesi, elle
  tutulan "Vadeli ve Peşin Borç Tablosu"nun karşılığıdır: satır = firma; her vade **ayı** için
  **VADELİ BORÇ · PEŞİN BORÇ (ayın başı) · PEŞİN BORÇ (ayın ortası) · ÖDEME · KALAN**
  (VADELİ = Konsinye, PEŞİN = Konsinye Peşin). Aylar dönüşümlü turuncu / sarı; borcu tamamen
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
  kaynaktan gelir (*toplam tahsilat = borca işlenen ödeme + alacak*). Uzun firma unvanları PDF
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
  sorumlu süzgeci, sütun başlığına tıklayarak sıralama ve toplam satırı.
- **Pano'da veri tazeliği uyarısı:** son ödeme kaydı 7 günden eskiyse rakamların hangi tarihe
  kadar yüklenen dosyalara dayandığı yazar. **İçe Aktarım**'da yükleme sırası ipucu, aktarım
  sonrası "İncelemeye git" bağlantısı ve Türkçe yükleme özeti; **irsaliye penceresi**nde elle
  taksit girerken canlı toplam / fark ve "Eşit böl".
- **Sorumlu atama:** **Yönetim → Bayiler ve Sorumlular**'da firmalar işaretlenip sorumlu
  (pazarlamacı) atanır ya da kaldırılır — dosya yüklemeden. Sorumlu; pazarlamacının hangi
  firmaları göreceğini ve tablolardaki / Excel'deki SORUMLU sütununu belirler; borç hesabını
  etkilemez. Bayi listesi yeniden yüklendiğinde dosyadaki **boş** sorumlu hücresi mevcut atamayı silmez.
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
4. **Save** deyin, sonra **Deployments** sekmesinden son deploy'un menüsünden **Redeploy** yapın
   (env değişkenlerinin uygulanması için şart).

### 4) Veritabanı şemasını kurun
1. [supabase.com/dashboard](https://supabase.com/dashboard) → projeniz → sol menüden **SQL Editor**.
2. Bu depodaki migration dosyalarını SIRAYLA çalıştırın: **`supabase/migrations/0001_init.sql`** →
   **`0002_havuz_tahsis.sql`** → **`0003_kdv_eslestirme.sql`** → **`0004_hiz.sql`** →
   **`0005_hiz_rls.sql`** → **`0006_takvim.sql`** → **`0007_kategoriler.sql`** →
   **`0008_duzeltmeler.sql`** → **`0009_bakiye_tablosu.sql`** → **`0010_rapor.sql`** →
   **`0011_guvenlik.sql`** → **`0012_borclar.sql`** (her birinin içeriğini yapıştırıp **Run**).
3. Hepsinde "Success" görmelisiniz. (Dosyalar güvenlidir; yanlışlıkla ikinci kez çalıştırmak sorun çıkarmaz.)

> **Sistemi daha önce kurduysanız (güncelleme):** yalnız henüz çalıştırmadığınız migration
> dosyalarını sırayla çalıştırın, ardından uygulamada **Pano → Yeniden Hesapla**'ya basın.
> Dosyaları yeniden yüklemeniz gerekmez. **Sıra önemlidir: önce migration, sonra yeni uygulama
> sürümü.** Eski sürüm yeni şemayla çalışmaya devam eder; yeni sürüm ise eksik migration'la
> çalışmaz (ör. `0011` uygulanmadan giriş "hizmete ulaşılamıyor" der — bilerek: deneme sayacı
> çalışmıyorken giriş açık bırakılmaz; `0012` uygulanmadan Borçlar sayfası "veritabanı
> güncellemesi gerekli" der).

> **Gece otomatik hesap (0008):** `vercel.json`'daki `crons` kaydı her gece 00:00 UTC'de
> (≈ 03:00 Türkiye) `/tahsilat/api/cron/gece-hesabi` ucunu çağırır; uç o gün henüz tam hesap
> yapılmadıysa bütün sistemi yeniden hesaplar (günde en fazla bir kez). Vercel Cron yalnız
> üretim dağıtımında çalışır. **`CRON_SECRET` tanımlıysa** (önerilir, 3. adım) ucu yalnız
> Vercel'in zamanlayıcısı çağırabilir. **Tanımlı değilse** uç yalnız gece penceresinde
> (00:00–01:15 UTC) ve günde en fazla bir kez çalışır, rakam döndürmez; pencere dışındaki
> her çağrı reddedilir. Hesap o gece başarısız olursa anahtarsız kipte ertesi geceye kalır
> (Pano → **Yeniden Hesapla** ile elle yapılabilir).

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
   eşlemesi). Sorumlular aynı sayfadaki tablodan da atanabilir (firmaları işaretleyin → **Sorumlu ata**).
3. **İçe Aktarım** → sol panelden **irsaliye .xls** dosyasını yükleyin → önizlemeyi kontrol edin →
   **Onayla ve Aktar**.
4. Aynı sayfadan **ödemeler .xlsx** dosyasını yükleyin → önizleme → **Onayla ve Aktar**.
5. Pano açılır; **İnceleme** sayfasında sınıflandırma bekleyen irsaliyeleri (Belge No'su
   tanınamayanlar) onaylayın — bunlar onaylanana kadar borç hesabına katılmaz.

Bundan sonrası rutin: yeni irsaliye/ödeme dosyalarını aynı sayfadan yüklersiniz. Aynı kayıtlar
güncellenir, yeniler eklenir, sizin yaptığınız düzenlemeler korunur ve mutabakat otomatik
yeniden hesaplanır.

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
| Pazarlamacı hiç firma göremiyor | Firmaların sorumlu e-postası ile kullanıcının giriş e-postası birebir aynı olmalı. **Yönetim → Bayiler ve Sorumlular**'da firmaları işaretleyip **Sorumlu ata** deyin (ya da bayi listesini güncelleyip yeniden yükleyin). |
| Excel'de / tablolarda SORUMLU sütunu boş | Firmalara henüz sorumlu atanmamış. **Yönetim → Bayiler ve Sorumlular** → "Sorumlusu olmayanlar" süzgeci → işaretleyip atayın. |
| "Excel'e aktar" ya da "PDF indir" hata veriyor | `https://www.dayson.tech/tahsilat/api/saglik?belge=1` açın: `belge.excel.ok` ve `belge.pdf.ok` **true** olmalı (sunucu örnek birer dosya üretip boyutlarını döndürür). "Veritabanı güncellemesi (0009 / 0010) uygulanmamış" iletisi geliyorsa 4. adımdaki ilgili dosyayı çalıştırın. |
| Giriş "Çok fazla hatalı deneme yapıldı" diyor | Deneme sınırı doldu (bkz. **Güvenlik**). 15 dakika sonra kendiliğinden açılır; beklemeden açmak için Yönetici **Şifre sıfırla** ile yeni geçici şifre verir (sayaç da sıfırlanır). |
| Giriş "Giriş hizmetine şu anda ulaşılamıyor" diyor | Veritabanına ya da kimlik hizmetine ulaşılamadı. Uygulama yeni güncellendiyse 4. adımdaki son migration'ın (`0011_guvenlik.sql`) çalıştırıldığını kontrol edin; `/api/saglik` `durum: ok` vermeli. |
| Giriş sayfasında "Oturumunuz sona erdi ya da hesabınız etkin değil" yazıyor | Şifreniz değişti / sıfırlandı, hesabınız pasifleştirildi ya da oturum süresi doldu. Yeniden giriş yapın; giremiyorsanız Yöneticiye başvurun. |
| Giriş 10–15 saniye sürüyor ("Giriş doğrulanıyor" yazısı) | Hesabın şifresi az önce değiştirilmiş: sistem, eski şifreyle açılmış olabilecek oturumları ayıklamak için bekliyor (bkz. **Güvenlik**). Giriş kendiliğinden tamamlanır. |
| Giriş sayfasında "diğer cihazlardaki oturumlarınızın hemen kapandığı doğrulanamadı" yazıyor | Çıkış sırasında veritabanına ulaşılamadı: o cihazdaki oturum kapandı, diğerleri en çok bir saat açık kalabilir. Yeniden giriş yapıp bir kez daha çıkış yapın; kuşku varsa Yönetici **Şifre sıfırla** kullansın. |
| Sıfırlanan hesap, verilen geçici şifreyle açılmıyor | Hesap yalnız **son** verilen geçici şifreyi kabul eder (arada yeniden sıfırlanmış ya da şifre değiştirilmeye çalışılmış olabilir). Yönetici yeniden **Şifre sıfırla** der. |
| Kural kaydı / önizleme "Düzenli ifade bazı metinlerde çok yavaş çalışıyor" diyor | İfadede iç içe ya da art arda sınırsız yineleme var. Sadeleştirin (sabit önek / sonek, belirli uzunluk) ya da "içerir" / "başlar" koşulu kullanın. |
| İrsaliye önizleme "Dosya makul sürede işlenemedi" diyor | Dosya çok büyük ya da bir tanıma kuralındaki düzenli ifade bu dosyada çok yavaş. **Yönetim → Tanıma Kuralları**'ndaki düzenli ifadeleri sadeleştirin, dosyayı yeniden deneyin. |
| Her girişte "Yeni şifrenizi belirleyin" sayfası açılıyor | Geçici şifreyle giriyorsunuz. Kendi şifrenizi belirleyin; ardından uygulama açılır. |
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
  bakar). Saf modüller: `src/lib/borclar/adres.ts` (adres ↔ süzgeç, eski adresler),
  `gecikmeDokumu.ts` (ay → firma ağacı, kalem durumu), `istek.ts` (uç girdisi). Ekrana yeni bir
  "gecikmiş" rakamı eklerseniz `takvim.int.test.ts` içindeki eşitlik testine de ekleyin: her rakam,
  dökümün bir süzgeciyle kuruşu kuruşuna aynı olmalıdır.
- **Gezinme bekçisi** (`src/components/GezinmeBekcisi.tsx`, `src/lib/gezinme/durtme.ts`,
  `src/instrumentation-client.ts`): Next 15.5'in içindeki React'te, ekranın eski haliyle beklediği
  geçişlerde (süzgeç düğmesi, ay seçimi, aynı bölümdeki sekme, kayıt sonrası `router.refresh()`)
  "veri geldi" haberinin ekran çizimi sırasında kaybolduğu bir yarış var: tıklama hiçbir şey
  yapmamış gibi kalır, kullanıcı başka bir şeye dokununca tamamlanır. Bekçi, bir ağ isteği
  bittiğinde ve bir gezinme başladığında zararsız bir güncelleme yaparak askıdaki geçişi yeniden
  denetir (ayrıntı dosyanın başında). **Kaldırmayın.** Next / React yükseltmesinden sonra hâlâ
  gerekli mi diye şöyle bakılır: kök yerleşimden (`src/app/layout.tsx`) `<GezinmeBekcisi />`
  satırını çıkarın, `npm run build && npm start`, Borçlar'da sayfayı her seferinde yenileyip bir
  kategori düğmesine 20 kez tıklayın. Adres ve tablo her seferinde değişiyorsa bekçi (üç dosya ve
  `gezinme.test.ts`) silinebilir; bir kez bile değişmiyorsa kalır.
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
