import type { Prosedur } from './bloklar'

// İŞ AKIŞ PROSEDÜRÜ — içerik (tek kaynak).
// /yardim sayfası ve /api/rapor/prosedur (PDF) bu veriden üretilir.
//
// YAZIM KURALI: buradaki her cümle kodun gerçekte yaptığını anlatır. Bir kural ya da
// ekran etiketi değiştiğinde bu dosya da güncellenir (ilgili kaynaklar: src/lib/engine/*,
// src/lib/tahsisGirdisi.ts, src/lib/recompute.ts, src/lib/import/*, sayfa bileşenleri).
// Metinlerde yalnız **kalın** işareti kullanılır.

export const PROSEDUR: Prosedur = {
  baslik: 'İş Akış Prosedürü',
  altBaslik: 'Avrupa Tahsilat Sistemi — kim ne yapar, yazılım nasıl hesaplar',
  guncelleme: '2026-12-26',
  bolumler: [
    // -----------------------------------------------------------------------
    {
      id: 'amac',
      baslik: 'Amaç ve kapsam',
      ozet: 'Sistem neyi takip eder, veriyi nereden alır, neyi yapmaz.',
      bloklar: [
        {
          tur: 'paragraf',
          metin:
            'Sistem, satış irsaliyelerinden doğan alacakları ve gelen ödemeleri tek yerde izler: hangi firmanın ne kadar borcu var, borç hangi vadede, ne kadarı ödendi, ne kadarı gecikti.',
        },
        {
          tur: 'paragraf',
          metin:
            'Veri iki Excel dosyasından gelir: **satış irsaliyeleri** ve **gelen ödemeler**. Sistem bu dosyaları okur, borçları vadelere böler ve ödemeleri sabit bir kurala göre borçlara işler. Bütün hesap **avro (EUR)** üzerindendir; TL tutarlar yalnız bilgi içindir.',
        },
        {
          tur: 'liste',
          ogeler: [
            'İrsaliyeleri satış kategorisine ayırır: Peşin, Konsinye, Konsinye Peşin ve panelden eklenen kategoriler.',
            'Ödeme planından vade tarihlerini çıkarır ve tutarı taksitlere böler.',
            'Ödemeleri borçlara işler; fazla ödemeyi firmanın alacağı olarak tutar.',
            'Takvim, bakiye tablosu, firma kartı, Excel ve PDF raporları üretir.',
            'Elle yapılan her düzeltmeyi denetim kaydına yazar.',
            'Her gün belirlenen saatlerde yedek alıp e-postayla gönderir ve irsaliye dosyasını yükleme zamanını hatırlatır.',
          ],
        },
        {
          tur: 'kutu',
          ton: 'uyari',
          baslik: 'Kapsam dışı',
          satirlar: [
            'Senet, çek ve teminat takibi sistemde yoktur; Excel çıktısındaki SENET ÇEK sütunu elle doldurulmak üzere boş gelir.',
            'Sistem resmi muhasebe kaydı değildir. Kaynağı yüklenen dosyalardır: dosyalar yüklenmedikçe rakamlar güncellenmez.',
          ],
        },
      ],
    },

    // -----------------------------------------------------------------------
    {
      id: 'roller',
      baslik: 'Kim ne yapar',
      ozet: 'Üç rol vardır. Veriyi yalnız Yönetici ve Tahsilat Yöneticisi değiştirebilir.',
      bloklar: [
        {
          tur: 'tablo',
          genislikler: [2, 4, 5],
          basliklar: ['Rol', 'Neyi görür', 'Ne yapar'],
          satirlar: [
            [
              '**Yönetici**',
              'Bütün firmalar ve bütün ekranlar.',
              'Tahsilat Yöneticisinin yaptığı her şey. Ayrıca kullanıcı açar, rol verir, şifre sıfırlar; satış kategorilerini ve tanıma kurallarını değiştirir; yedek saatlerini ve alıcılarını, irsaliye uyarısını ayarlar.',
            ],
            [
              '**Tahsilat Yöneticisi**',
              'Bütün firmalar. Yönetim panelinde kategori ve kuralları görür ama değiştiremez.',
              'Dosya yükler, inceleme kuyruğunu boşaltır, irsaliye düzeltir, ödemeye EUR girer, sorumlu atar, takip dışı firmaları yönetir, yeniden hesap başlatır, bütün raporları alır.',
            ],
            [
              '**Pazarlamacı**',
              'Yalnız kendisine atanmış firmalar: Pano, Borçlar, Firmalar, Raporlar, Yardım.',
              'Takip eder. Vadeli Bakiyeler Excel\'ini ve Tahsilat Durum Raporu\'nu kendi firmaları için indirir. Veri değiştiremez.',
            ],
          ],
        },
        {
          tur: 'paragraf',
          metin:
            'Pazarlamacının bir firmayı görebilmesi için firmanın **sorumlu e-postası**, pazarlamacının giriş e-postasıyla aynı olmalıdır. Atama **Yönetim → Bayiler ve Sorumlular** sayfasından yapılır. E-postası hiçbir aktif kullanıcıyla eşleşmeyen firmaları hiçbir pazarlamacı göremez; bu durum Yönetim → Genel Bakış\'ta uyarı olarak görünür.',
        },
        {
          tur: 'kutu',
          ton: 'bilgi',
          satirlar: [
            'Veri Sıfırlama yalnız sistem sahibinin hesabına açıktır.',
            'Hiçbir yönetici kendi hesabını pasifleştiremez ya da kendi rolünü düşüremez.',
          ],
        },
        { tur: 'altbaslik', metin: 'Hesap, şifre ve oturum' },
        {
          tur: 'liste',
          ogeler: [
            'Yöneticinin verdiği **geçici şifre** yalnız ilk giriş içindir: sistem önce kendi şifrenizi belirletir, sonra açılır.',
            'Şifre en az 10 karakter olmalı, harf ve rakam içermelidir; e-posta adınızı, şirket adını ya da kolay tahmin edilen sözcükleri içeremez.',
            'Şifrenizi sağ üstteki menüden **Hesabım** sayfasında değiştirirsiniz. Mevcut şifreniz sorulur; değişince başka cihazlardaki oturumlarınız kapanır. Değişimi izleyen yaklaşık 10 saniye içinde başka bir cihazdan yapılan giriş, olağandan uzun sürebilir.',
            '**Çıkış**, hesabınızın bütün cihazlardaki oturumlarını o anda kapatır. Bunun doğrulanamadığı seyrek durumda giriş sayfasında bir uyarı görürsünüz.',
            'Bir hesaba aynı yerden art arda **5 hatalı şifre** girilirse o hesaba oradan giriş 15 dakika kapanır; süre dolunca kendiliğinden açılır.',
            'Şifresini unutan kullanıcıya Yönetici, **Yönetim → Kullanıcılar** sayfasında "Şifre sıfırla" ile yeni bir geçici şifre verir. Sıfırlama ve pasifleştirme, kullanıcının açık oturumlarını da o anda kapatır. Sıfırlanan hesap yalnız **son verilen geçici şifreyle** açılır.',
            'Hesabınızın başkasının eline geçtiğinden kuşkulanırsanız hemen Yöneticiye haber verin: "Şifre sıfırla" ya da "Pasifleştir", hesabı o anda bütün cihazlarda kapatır.',
          ],
        },
      ],
    },

    // -----------------------------------------------------------------------
    {
      id: 'is-akisi',
      baslik: 'İnsan tarafı: iş akışı',
      ozet: 'Sıra önemlidir: önce veri yüklenir, sonra inceleme kuyruğu boşaltılır, sonra takip edilir ve rapor alınır.',
      bloklar: [
        { tur: 'altbaslik', metin: 'Veri yükleme' },
        {
          tur: 'adimlar',
          ogeler: [
            '**Gerektiğinde bayi listesi.** Yeni bayi ya da ad, şehir değişikliği varsa **Yönetim → Bayiler ve Sorumlular** sayfasındaki "Bayi Listesi (.xlsx)" kutusundan yükleyin. Sütunlar: logo_kodu, bayi_adi, segment, sehir, telefon, pazarlamaci_email.',
            '**İrsaliyeler.** **İçe Aktarım** sayfasında "Satış İrsaliyeleri (.xls)" kutusundan dosyayı seçin ve **Önizle** deyin.',
            '**Önizlemeyi okuyun.** Yeni, Güncellenecek, Değişmeyen, İnceleme Bekleyecek, 31/12 (hariç) ve Geçersiz sayılarına bakın. Beklemediğiniz bir sayı varsa (örneğin çok sayıda Geçersiz satır) **Vazgeç** deyin; onaylamadıkça hiçbir veri değişmez.',
            '**Onayla ve Aktar.** Sistem kayıtları yazar ve bütün hesabı yeniden yapar.',
            '**Ödemeler.** Aynı sayfadaki "Gelen Ödemeler (.xlsx)" kutusu için 2–4. adımları yineleyin.',
          ],
        },
        {
          tur: 'kutu',
          ton: 'bilgi',
          baslik: 'Aynı dosyayı yeniden yüklemek güvenlidir',
          satirlar: [
            'Aynı kayıtlar güncellenir, yeniler eklenir; hiçbir kayıt silinmez.',
            'Elle yaptığınız düzeltmeler korunur: kategori, tutar, vade planı, elle girilen taksitler, iptal, ödemeye elle girilen EUR. Atadığınız sorumlu da korunur, ama yalnız bayi listesinde o firmanın sorumlu hücresi boşsa; doluysa listedeki geçerli olur.',
            'Düzelttiğiniz bir kaydın dosyadaki hâli sonradan değişirse kayıt İnceleme → **Çakışmalar** sekmesine düşer.',
          ],
        },
        {
          tur: 'paragraf',
          metin:
            'Dosyada olup sistemde olmayan firma kodları kendiliğinden firma olarak açılır ve Firmalar listesinde "oto" etiketiyle görünür. Adlarını bayi listesini yükleyerek tamamlayabilirsiniz.',
        },

        { tur: 'altbaslik', metin: 'İnceleme kuyruğu' },
        {
          tur: 'paragraf',
          metin:
            'Her yüklemeden sonra **İnceleme** sayfasına bakın. Sekmelerdeki sayılar bekleyen işi gösterir; amaç bu sayıları sıfıra indirmektir. Sınıflandırma ve Ödeme Tutarı sekmelerindeki kayıtlar çözülene kadar hesaba hiç girmez.',
        },
        {
          tur: 'tablo',
          genislikler: [2, 4, 4],
          basliklar: ['Sekme', 'Neyi gösterir', 'Ne yapılır'],
          satirlar: [
            [
              '**Sınıflandırma**',
              'Kategorisi tanınamayan irsaliyeler. Sınıflandırılana kadar borç hesabına girmez.',
              'Kategoriyi seçip "Seçilenleri Onayla" deyin. Çok sayıdaysa Yönetim → Tanıma Kuralları ile toplu çözün.',
            ],
            [
              '**Plan Çözülemedi**',
              'Ödeme planı okunamayan irsaliyeler. Vadeleri irsaliye tarihi sayılmıştır.',
              '"Düzenle" ile firma kartını açıp vade planını yazın.',
            ],
            [
              '**Diğer Uyarılar**',
              'Şüpheli vade (irsaliye tarihinden 30 günden fazla önce) ya da okunamayan EUR tutarı gibi uyarılar.',
              'Yanlışsa düzeltin; doğruysa "Kontrol edildi" deyin. Tutarı düzeltmek uyarıyı kendiliğinden kapatmaz.',
            ],
            [
              '**İadeler**',
              'İade irsaliyeleri. Kendiliğinden borca eklenmez.',
              'Borca eklenecekse firma kartında "Düzenle" → "Bu iadeyi borca ekle". Eklenmeyecekse "Kontrol edildi".',
            ],
            [
              '**Çakışmalar**',
              'Elle düzeltilmiş ama dosyadaki hâli sonradan değişmiş kayıtlar.',
              'Düzeltmenizin hâlâ doğru olduğunu görüp "Kontrol edildi" deyin.',
            ],
            ['**31/12 Hariçler**', '31 Aralık tarihli irsaliyeler. Borç hesabına hiç katılmaz.', 'Yalnız bilgi; işlem gerekmez.'],
            [
              '**Tarih Girilmedi**',
              'Ödeme planı boş olduğu için vadesi irsaliye tarihi sayılan açık konsinye taksitleri.',
              '"Düzenle" ile gerçek vadeyi girin.',
            ],
            [
              '**Ödeme Tutarı**',
              'EUR tutarı olmayan ödemeler. Hiçbir borca işlenemez.',
              'EUR tutarını yazıp "Kaydet" deyin. Öneri, GELEN TL ÷ kur ile hesaplanır.',
            ],
          ],
        },

        { tur: 'altbaslik', metin: 'Takip' },
        {
          tur: 'liste',
          ogeler: [
            '**Pano:** açık borç, vadesi geçmiş, 7 ve 30 gün içinde vadesi gelen, alacak ve toplam tahsilat. Vadesi geçmiş ile 7 ve 30 gün kartları Konsinye ve Peşin borcu birlikte sayar; rakamın altında Konsinye / Peşin ayrımı yazar.',
            '**Pano → Acil takip:** hemen ilgilenilmesi gereken firmalar, nedeniyle birlikte: en yüksek gecikmiş, gecikme yükü (tutar × gün), ödemesiz, bu hafta yüksek vade.',
            '**Borçlar → Takvim:** Konsinye ve Peşin borçlar tek tabloda; seçilen ayın vadeleri, firma firma. Kırmızı vadesi geçmiş, turuncu 7 gün içinde, yeşil ödenmiş. Üstte açık borcun kaç gündür beklediği (yaşlandırma) yazar.',
            '**Gecikme dökümü:** Borçlar sayfasında altı noktalı çizgili her "gecikmiş" rakamına ya da Pano\'da "Vadesi Geçmiş" kartındaki rakama tıklayınca gecikmiş borç ay ay, kalem kalem açılır.',
            '**Borçlar → Bakiye tablosu:** yalnız Konsinye tarafı; bütün aylar tek tabloda, her ay için vadeli borç, peşin borç (Konsinye Peşin), ödeme ve kalan. Peşin tarafındaki borç bu tabloda yoktur.',
            '**Firma kartı:** firmanın irsaliyeleri, vade takvimi ve ödemeleri; üstte vadesi geçmiş toplamı (Konsinye / Peşin ayrımıyla) ve ilk vade. Bir rakamın nereden geldiğini görmek için buraya bakılır.',
          ],
        },

        { tur: 'altbaslik', metin: 'Düzeltmeler' },
        {
          tur: 'paragraf',
          metin:
            'Bir irsaliyeyi düzeltmek için firma kartında irsaliyenin yanındaki **Düzenle** düğmesini kullanın. Değiştirebilecekleriniz: satış kategorisi, EUR tutarı, vade planı, taksitler (elle; toplamı irsaliye tutarına eşit olmalıdır) ve iptal. Taksitleri elle düzenlerken pencere toplamı ve irsaliye tutarıyla farkını gösterir; **Eşit böl** tutarı taksitlere eşit paylaştırır. Fark sıfır olmadan kaydedilmez.',
        },
        {
          tur: 'liste',
          ogeler: [
            'İptal için **sebep zorunludur**. Diğer düzeltmelerde sebep isteğe bağlıdır ama yazmanız önerilir; denetim kaydına geçer.',
            'Yeni vade planı yazarsanız, elle girilmiş taksitler dahil bütün taksitler yeni plana göre yeniden kurulur.',
            'Tutarı değiştirirseniz elle girilmiş taksitler tarihleri korunarak yeni tutara oranlanır.',
            'Kaydettiğiniz anda yalnız o firmanın hesabı yenilenir; sonuç hemen ekrana yansır.',
          ],
        },

        { tur: 'altbaslik', metin: 'Sorumlu atama' },
        {
          tur: 'paragraf',
          metin:
            '**Yönetim → Bayiler ve Sorumlular** sayfasındaki tabloda firmaları işaretleyin, sorumluyu seçin ve "Sorumlu ata" deyin. Sorumlu; pazarlamacının hangi firmaları göreceğini, tablolardaki ve Excel\'deki SORUMLU sütununu ve raporlardaki sorumlu kırılımını belirler. Borç hesabını etkilemez.',
        },
        {
          tur: 'paragraf',
          metin:
            'Çok sayıda firmayı bir kerede atamak için aynı sayfadaki **Listeden ata** bölümünü kullanın (Yönetici ya da Tahsilat Yöneticisi):',
        },
        {
          tur: 'adimlar',
          ogeler: [
            'Firma ve sorumlu yazan iki sütunu Excel\'den kopyalayıp yapıştırın ya da dosyanın kendisini seçin (.xlsx, .xlsm). Borç tablosu olduğu gibi seçilebilir: "Vadeli Bakiyeler" sayfası ve sütunlar kendiliğinden bulunur; okunan sayfanın adı ekranda yazar, değiştirebilirsiniz. Dosya bilgisayarınızda okunur, sunucuya gönderilmez.',
            'Önizlemeye bakın: her satır bir bölümdedir, hiçbir satır sessizce atlanmaz. Firma koddan, tam addan ya da unvandan bulunduysa kesin sayılır. **Kısa addan eşleşenler** yalnız öneridir: satırlara bakıp "kontrol ettim" kutusunu işaretleyin. Aynı ada benzeyen başka firma varsa altında yazar; yanlışsa "Firmayı değiştir" deyin. Sonradan yeni bir kısa ad çıkarsa işaret kalkar, yeniden bakmanız gerekir.',
            'Eşleşmeyen ya da hangi firma olduğu kesin olmayan adlarda doğru firmayı seçin (neden sorulduğu satırda yazar); o satırı istemiyorsanız "Listeden çıkar" deyin. Aynı ad listede birden çok kez geçiyorsa her satır ayrı sorulur. Listedeki her sorumlu adı için hesabı bir kez seçersiniz; yalnız etkin pazarlamacı hesapları seçilebilir.',
            'Başkasına atanmış bir firma, satırında **Üzerine yaz** işaretlenmeden değişmez. Listede olmayan firmalara dokunulmaz.',
            '"… firmaya sorumlu ata" düğmesine basın ve onaylayın. Ya hepsi atanır ya hiçbiri: o sırada bir firmanın sorumlusu değiştiyse atama yapılmaz, önizleme yenilenir. Her firma için denetim kaydı düşer.',
          ],
        },
        {
          tur: 'paragraf',
          metin:
            'Aynı listeyi yeniden yüklemek zararsızdır: zaten atanmış satırlar "Zaten atanmış" görünür. **Eşleştirmeyi indir** düğmesi, bulunan ve sizin seçtiğiniz kısa ad – cari kodu eşlerini bilgisayarınıza kaydeder (kısa addan eşleşenler yalnız "kontrol ettim" kutusu işaretliyse yazılır); bir sonraki listede bu dosyayı seçerseniz aynı adlar yeniden sorulmaz. Eski eşleştirme dosyanızı seçtiyseniz içindeki kayıtlar yeni dosyada da durur.',
        },

        { tur: 'altbaslik', metin: 'Raporlar' },
        {
          tur: 'liste',
          ogeler: [
            '**Vadeli Bakiyeler (Excel):** bakiye tablosunun renkli, formüllü Excel hâli. Sorumluya göre ayrı ayrı indirilebilir. Bakiye tablosu gibi yalnız Konsinye tarafını kapsar; Peşin tarafındaki borç bu dosyada yoktur.',
            '**Tahsilat Durum Raporu (PDF):** Kısa özet, Yönetim özeti ya da Ayrıntılı. Toplantı ve paylaşım için. Baştaki "Vadesi geçmiş", "7 gün içinde vadesi gelen" ve "30 gün içinde vadesi gelen" kutuları Konsinye ve Peşin borcu birlikte sayar; kutunun altında iki tarafın payı yazar (tutarın hepsi tek taraftaysa "tamamı Konsinye" ya da "tamamı Peşin").',
            '**Borç Raporu ve Tahsilat Detayı (Excel):** düz listeler; yalnız yönetim. Borç Raporu\'nun "Bakiyeler ve Alacaklar" sayfasındaki "Vadesi Geçmiş €" sütunu bugüne göredir ve Konsinye ile Peşin borcu birlikte sayar; yanındaki "Vadesi Geçmiş Konsinye €" ve "Vadesi Geçmiş Peşin €" sütunları bu tutarın iki tarafa dağılımıdır.',
            'Hepsi **Raporlar** sayfasındadır. Dosyalar düğmeye basıldığı anda, o andaki veriyle üretilir.',
          ],
        },

        { tur: 'altbaslik', metin: 'Ne zaman ne yapılır' },
        {
          tur: 'tablo',
          genislikler: [2, 5, 3],
          basliklar: ['Sıklık', 'İş', 'Kim'],
          satirlar: [
            ['Günde iki kez (12:00 ve 18:30)', 'Ekranda uyarı açılınca irsaliye dosyasını yüklemek. Saatler ayarlanabilir; ayrıntı "Yedek ve hatırlatmalar" bölümündedir.', 'Tahsilat Yöneticisi'],
            ['Her veri geldiğinde', 'Ödeme dosyasını yüklemek; inceleme kuyruğunu boşaltmak.', 'Tahsilat Yöneticisi'],
            ['Her gün', 'Pano\'da **Acil takip** listesine, ardından Borçlar takvimine bakmak: öne çıkan firmalar, vadesi geçenler ve 7 gün içinde vadesi gelenler.', 'Tahsilat Yöneticisi, Pazarlamacı'],
            ['Haftalık', 'Tahsilat Durum Raporu (Kısa özet ya da Yönetim özeti) almak; en çok geciken firmaları aramak.', 'Tahsilat Yöneticisi'],
            ['Aylık', 'Vadeli Bakiyeler Excel\'ini almak; Yönetim → Genel Bakış\'taki veri sağlığı satırlarını sıfırlamak.', 'Tahsilat Yöneticisi'],
            ['Gerektiğinde', 'Yeni bayi, sorumlu değişikliği, yeni kullanıcı, yeni kategori ya da tanıma kuralı.', 'Yönetici'],
          ],
        },
      ],
    },

    // -----------------------------------------------------------------------
    {
      id: 'hesap',
      baslik: 'Yazılım tarafı: hesap kuralları',
      ozet: 'Yazılım her seferinde aynı kuralları uygular; aynı veri her zaman aynı sonucu verir.',
      bloklar: [
        { tur: 'altbaslik', metin: 'İrsaliyenin kategorisi' },
        {
          tur: 'paragraf',
          metin:
            'Her irsaliye, **tanıma kuralları** ile bir satış kategorisine atanır. Kurallar irsaliyenin Belge No ya da Türü alanına bakar ve sırayla denenir; ilk uyan kural geçerlidir. Kurulumla gelen kurallar şunlardır:',
        },
        {
          tur: 'tablo',
          genislikler: [5, 3],
          basliklar: ['Belge No', 'Kategori'],
          satirlar: [
            ['"KONSİNYE PEŞİN" içeriyor', 'Konsinye Peşin'],
            ['"KONSİNYE" içeriyor', 'Konsinye'],
            ['"+" ile başlıyor', 'Peşin'],
            ['Yalnız rakam (sipariş numarası gibi)', 'Sınıflandırılmadı; öneri Peşin'],
            ['"AVI…", "REVİZE" ya da "IRS" içeriyor', 'Sınıflandırılmadı; öneri Konsinye'],
          ],
        },
        {
          tur: 'paragraf',
          metin:
            'Hiçbir atama kuralına uymayan irsaliye **Sınıflandırılmadı** olur: taksiti oluşmaz, borç hesabına girmez ve İnceleme → Sınıflandırma sekmesinde bekler. Her kategorinin bir **davranışı** vardır: "Peşin gibi" (Borçlar sayfasında Peşin tarafı), "Vadeli gibi" (Borçlar sayfasında Konsinye tarafı) ya da "Hesaba katılmaz". Kategorileri ve kuralları Yönetici değiştirir; elle seçilmiş kategoriler kural değişse de aynı kalır.',
        },

        { tur: 'altbaslik', metin: 'Hesaba katılmayan kayıtlar' },
        {
          tur: 'tablo',
          genislikler: [3, 6],
          basliklar: ['Kayıt', 'Ne olur'],
          satirlar: [
            ['31 Aralık tarihli irsaliye', 'İçe aktarılır ama borç hesabına hiç katılmaz.'],
            ['İptal edilen irsaliye', 'Borç hesabından çıkar; kayıt silinmez, iptal geri alınabilir.'],
            ['Sınıflandırılmamış irsaliye', 'Kategori seçilene kadar borç hesabına girmez.'],
            ['İade irsaliyesi', 'Borca eklenmez. Yalnız "Bu iadeyi borca ekle" işaretlenirse ya da kategorisi elle seçilirse eklenir.'],
            ['Takip dışı firma', 'İrsaliyeleri de ödemeleri de hesaba katılmaz. Liste: Yönetim → Takip Dışı Firmalar.'],
            ['"ALC" ile başlayan ödeme kaydı', 'Eski alacak kaydıdır; bilgi olarak saklanır, borca işlenmez.'],
            ['Kayıt durumu tamamlanmamış ödeme', 'Bilgi olarak saklanır, borca işlenmez.'],
            ['EUR tutarı olmayan ödeme', 'İnceleme → Ödeme Tutarı\'nda EUR girilene kadar borca işlenmez.'],
            ['İrsaliyesi bulunamayan KDV ödemesi', 'Borca işlenmez; Yönetim → Genel Bakış\'ta "Eşleşmeyen KDV ödemesi" olarak sayılır.'],
          ],
        },

        { tur: 'altbaslik', metin: 'Ödeme planı ve taksitler' },
        {
          tur: 'paragraf',
          metin: 'İrsaliyenin Ödeme Planı alanı vade tarihlerine çevrilir. Tanınan yazımlar:',
        },
        {
          tur: 'tablo',
          genislikler: [3, 6],
          basliklar: ['Yazım', 'Anlamı'],
          satirlar: [
            ['NAKİT', 'Vade, irsaliye tarihidir.'],
            ['05.03.2026', 'Tek vade: 5 Mart 2026.'],
            ['.30', 'İrsaliye tarihinden 30 gün sonra.'],
            ['05/3-4-5', 'Ayın 5\'i; Mart, Nisan ve Mayıs (tek çizgi: sayılan aylar).'],
            ['05/ 4--8', 'Ayın 5\'i; Nisan\'dan Ağustos\'a bütün aylar (çift çizgi: aralık).'],
            ['05/ 11-12-1-2', 'Aylar geriye dönünce yıl atlar: Kasım, Aralık, ertesi yılın Ocak ve Şubat ayları.'],
            ['(boş)', 'Vade, irsaliye tarihi sayılır. Konsinye taksitleri "tarih girilmedi" işaretiyle İnceleme\'ye düşer.'],
          ],
        },
        {
          tur: 'liste',
          ogeler: [
            'Tutar, vade sayısına **eşit bölünür**; kuruş farkı son taksite eklenir.',
            'Ay 31 çekmiyorsa gün, ayın son gününe çekilir (31 Şubat yazılmışsa 28 ya da 29 Şubat).',
            'Okunamayan plan: vade irsaliye tarihi sayılır ve kayıt Plan Çözülemedi sekmesine düşer.',
            'Vadelerden biri irsaliye tarihinden 30 günden fazla önceyse plan şüpheli sayılır ve Diğer Uyarılar sekmesine düşer.',
          ],
        },

        { tur: 'altbaslik', metin: 'Ödemelerin borca işlenmesi' },
        {
          tur: 'paragraf',
          metin:
            'Ödeme dosyasının yalnız PEŞİN ve VADELİ sayfaları okunur. Ödemenin hangi sayfada yazıldığı hesabı etkilemez: firmanın bütün ödemeleri **tek havuzda** toplanır ve şu sırayla borca işlenir:',
        },
        {
          tur: 'adimlar',
          ogeler: [
            '**KDV 1/5 ödemeleri** havuza girmez. Her biri, yanındaki irsaliye referansının (fiş numarasının son 4 hanesi) gösterdiği irsaliyeden düşülür; irsaliyenin taksitlerine kalanlarıyla orantılı dağıtılır.',
            'Diğer ödemeler tarih sırasıyla havuza girer. Havuz **önce peşin borçları**, en eskisinden başlayarak kapatır.',
            'Peşin borç kalmayınca **konsinye taksitleri**, en yakın vadeden ileriye doğru kapatılır.',
            'Borç bittikten sonra artan tutar firmanın **alacağıdır**. Yeni bir borç geldiğinde alacak onu kendiliğinden kapatır.',
          ],
        },
        {
          tur: 'kutu',
          ton: 'ornek',
          satirlar: [
            'Firmanın 1.000 € peşin borcu ve iki konsinye taksiti var: 5 Mart vadeli 2.000 € ve 5 Nisan vadeli 2.000 €.',
            'Firma 2.500 € öder. Önce peşin borcun 1.000 €\'su kapanır; kalan 1.500 € en yakın vadeye, 5 Mart taksitine işlenir.',
            'Sonuç: peşin borç 0 €; 5 Mart taksitinden 500 € kalır; 5 Nisan taksiti 2.000 € olarak durur. Toplam kalan 2.500 €.',
          ],
        },
        {
          tur: 'paragraf',
          metin:
            'Bir firmanın ödemesi başka bir firmanın borcunu asla kapatmaz. Hesap her seferinde baştan yapılır; bu yüzden geriye dönük bir düzeltme (örneğin eski bir irsaliyenin iptali) sonraki bütün işlemeleri de kendiliğinden düzeltir.',
        },

        { tur: 'altbaslik', metin: 'Tanımlar' },
        {
          tur: 'tablo',
          genislikler: [3, 6],
          basliklar: ['Terim', 'Nasıl hesaplanır'],
          satirlar: [
            [
              'Vadesi geçmiş',
              'Vadesi bugünden önce olan ve henüz kapanmamış tutar. Konsinye ve Peşin borç birlikte sayılır (iki istisna bu tablonun altındaki kutuda). Ödeme planı boş ya da NAKİT ise vade irsaliye tarihidir: borç ertesi gün kapanmamışsa vadesi geçmiş sayılır. Bugün, Türkiye saatine göredir.',
            ],
            ['Gecikme günü', 'Bugün ile vade arasındaki gün sayısı. Vadesi dün olan borç 1 gün gecikmiştir.'],
            [
              '7 gün / 30 gün içinde',
              'Bugün dahil 7 / 30 gün içinde vadesi gelen kalan tutar (7 gün: bugün ve sonraki 6 gün). Pano kartları ve Tahsilat Durum Raporu Konsinye ve Peşin borcu birlikte sayar; Borçlar sayfasındaki kutu seçili süzgece göredir (süzgeç yoksa iki taraf birlikte).',
            ],
            [
              'Konsinye / Peşin ayrımı',
              'İki tarafı birlikte sayan bir rakamın altındaki ya da yanındaki küçük yazı: tutarın ne kadarı Konsinye, ne kadarı Peşin tarafında. İki tarafta da tutar varsa ikisi yazar ("Konsinye 1.234,00 € · Peşin 56,00 €"); hepsi tek taraftaysa "tamamı Konsinye" ya da "tamamı Peşin" yazar; tutar sıfırsa ayrım yazılmaz. Pano kartları, firma kartı, gecikme dökümü ve Firmalar listesinin toplam satırı böyle yazar. Liste satırlarında (Firmalar, Acil takip) ayrım yalnız Peşin payı varken yazar; yazmıyorsa tutarın tamamı Konsinye\'dir.',
            ],
            [
              'Acil takip',
              'Pano\'daki liste. Dört ölçütten en az birine giren firma listededir; hangilerine girdiği rozetlerde yazar: gecikmiş borcu en yüksek 5 firma, gecikme yükü en yüksek 5 firma, ödemesiz firmaların hepsi, 7 günde vadesi gelen tutarı en yüksek 5 firma. Tutarı 1.000 €\'nun altında kalan firma o ölçütte acil sayılmaz. Tutarlar Konsinye ve Peşin birliktedir. Buradaki sayılar (5 firma, 30 gün, 1.000 €) varsayılandır; değiştirilmişse geçerli olan, ölçüt seçilince listenin üstünde yazar.',
            ],
            [
              'Gecikme yükü',
              'Firmanın gecikmiş her taksiti için kalan tutar × gecikme günü, toplanır: hem büyük hem eski borç öne çıkar. 20.000 € × 40 gün = 800.000, 3 € × 250 gün = 750. Listede okunur hâli **ortalama gecikmedir**: gecikme yükü ÷ gecikmiş tutar.',
            ],
            [
              'Ödemesiz',
              'Gecikmiş borcu 1.000 € ve üstünde olup son 30 günde tahsilatı olmayan firma. Pano\'daki ölçüt ile Borçlar takvimindeki "Ödemesiz (30 gün)" kutusu aynı kuraldır; Borçlar\'da bir taraf ya da kategori seçiliyken 1.000 € sınırı o seçimin tutarına bakar.',
            ],
            ['Son ödeme', 'Firmanın borcuna işlenmiş en son ödemenin günü. İncelemede bekleyen, borca işlenmemiş ya da dosyada tarihi okunamayan ödeme sayılmaz.'],
            ['Toplam tahsilat', 'Hesaba giren ödemelerin toplamı: borca işlenen kısım + alacak.'],
            ['Yaşlandırma', 'Açık borcun, vadesinden bugüne geçen güne göre dağılımı: vadesi gelmemiş, 1–30, 31–60, 61–90, 90+ gün.'],
            ['Bu aya kadar kalan', 'Bakiye tablosundaki camgöbeği sütun: içinde bulunulan ay dahil, açık ayların kalan toplamı.'],
          ],
        },
        {
          tur: 'kutu',
          ton: 'bilgi',
          baslik: 'Yalnız Konsinye tarafını gösteren iki yer',
          satirlar: [
            'Borçlar → **Bakiye tablosu** sekmesi ve **Vadeli Bakiyeler** Excel\'i yalnız Konsinye tarafındaki borcu kapsar; Peşin tarafındaki borç bu ikisinde yoktur. Bakiye tablosunun üstündeki "Gecikmiş (bugün itibarıyla)" kutusu da yalnız Konsinye tarafını sayar; bu yüzden Pano\'daki "Vadesi Geçmiş" rakamından küçük olabilir.',
            'Öteki ekranlar ve raporlar vadesi geçmiş borcu iki taraf birlikte sayar: aynı gün Pano\'daki "Vadesi Geçmiş" kartı, Borçlar → Takvim\'deki "Gecikmiş (bugün itibarıyla)" kutusu ve Firmalar listesinin toplam satırı (ikisinde de süzgeç yokken) aynı tutarı gösterir.',
          ],
        },

        { tur: 'altbaslik', metin: 'Hesap ne zaman yapılır' },
        {
          tur: 'tablo',
          genislikler: [4, 5],
          basliklar: ['Olay', 'Hesabın kapsamı'],
          satirlar: [
            ['İrsaliye ya da ödeme dosyası onaylanınca', 'Bütün firmalar.'],
            ['İrsaliye düzeltilince, sınıflandırılınca, ödemeye EUR girilince', 'Yalnız ilgili firma; sonuç hemen görünür.'],
            ['Tanıma kuralı, kategori davranışı ya da takip dışı listesi değişince', 'Bütün firmalar.'],
            ['Her gece (yaklaşık 03:00)', 'Bütün firmalar. O gün zaten tam hesap yapıldıysa atlanır.'],
            ['Pano → "Yeniden Hesapla"', 'Bütün firmalar; elle başlatılır.'],
          ],
        },
        {
          tur: 'paragraf',
          metin:
            'Tam hesap bitene kadar ekranlar bir önceki sonucu gösterir; yarım sonuç hiçbir zaman görünmez. Sorumlu atamak ve bayi listesi yüklemek borç hesabını etkilemez; bu yüzden yeniden hesap gerektirmez.',
        },
      ],
    },

    // -----------------------------------------------------------------------
    {
      id: 'ekranlar',
      baslik: 'Ekran rehberi',
      ozet: 'Hangi iş için hangi ekran.',
      bloklar: [
        {
          tur: 'tablo',
          genislikler: [3, 5, 5],
          basliklar: ['Ekran', 'Ne gösterir', 'İpucu'],
          satirlar: [
            [
              '**Üst çubuk — Firma ara**',
              'Her sayfadan firma kartına kısa yol: firmanın kodu ya da adı yazılır.',
              'Türkçe harf ve büyük-küçük harf fark etmez ("cagpas" yazınca ÇAĞPAŞ bulunur). "/" tuşu arama kutusuna götürür; ok tuşlarıyla seçip Enter ile açın.',
            ],
            [
              '**Pano**',
              'Genel durum: açık borç, vadesi geçmiş, yaklaşan vadeler, alacak, toplam tahsilat. "Vadesi Geçmiş", "7 Gün İçinde Vadesi Gelen" ve "30 Gün İçinde Vadesi Gelen" kartları Konsinye ve Peşin borcu birlikte sayar; rakamın altında Konsinye / Peşin ayrımı yazar. Kartların altında **Acil takip** listesi durur; sorumlusu olmayan firma varsa yönetim rollerine sayısı ve "Sorumlu ata" bağlantısı yazar. **Günlük işler** kartı (yönetim rollerinde) bugünün yedeklerini ve irsaliye yüklemelerini gösterir.',
              'Üstte son hesabın zamanı yazar. Son ödeme kaydı bir haftadan eskiyse sarı bir uyarı çıkar: rakamlar o tarihe kadar yüklenen dosyalara göredir. "Vadesi Geçmiş" kartındaki altı noktalı çizgili rakama tıklayınca gecikme dökümü açılır: bütün firmalar, Konsinye ve Peşin birlikte. Acil takip\'te düğmeler listeyi seçilen ölçüte göre süzer ve sıralar (yanlarındaki sayı, o ölçüte giren firma sayısıdır); gecikmiş rakamı o firmanın dökümünü açar. En çok 12 firma görünür; "Tümünü Borçlar\'da gör" Borçlar takvimini aynı sıralamayla açar. Kategori kartlarına tıklayınca Borçlar sayfası o kategoriye süzülmüş açılır.',
            ],
            [
              '**Borçlar → Takvim**',
              'Konsinye ve Peşin borçlar tek tabloda. Seçilen ayın vadeleri; satır firma, sütun hafta ya da vade günü. Üstte özet kutuları ve yaşlandırma. İki taraf birlikte görünürken, rakamı sıfır olmayan her kutunun altında Konsinye ve Peşin tutarı ayrı ayrı yazar.',
              '"Sade" görünüm kalanı renkle gösterir; "Excel düzeni" Borç, Ödeme, Kalan üçlüsünü verir. Bir haftaya tıklayınca o haftanın kalemleri açılır. Süzgeç düğmeleri (Tümü · Konsinye tarafı · Peşin tarafı · kategoriler) tabloyu ve üstteki rakamları daraltır; seçim adres çubuğunda durur. Sıralama listesinde gecikme yükü ve 7 günde vadesi gelen de vardır; "Ödemesiz (30 gün)" kutusu tabloda yalnız uzun süredir tahsilatı olmayan firmaları bırakır.',
            ],
            [
              '**Borçlar → Bakiye tablosu**',
              'Yalnız Konsinye tarafındaki borç, bütün aylar: ay başına vadeli borç, iki peşin borç sütunu (Konsinye Peşin), ödeme ve kalan. Peşin tarafındaki borç bu tabloda yoktur; üstündeki "Gecikmiş (bugün itibarıyla)" kutusu da yalnız Konsinye tarafını sayar.',
              'Borcu kapanmış geçmiş aylar gizli gelir; "Kapanan ayları göster" ile açılır. Kırmızı köşe işareti, başlıktaki tarihten farklı bir vade olduğunu gösterir. Satıra tıklayınca satır işaretlenir.',
            ],
            [
              '**Firmalar**',
              'Bütün firmalar: peşin ve konsinye borç, toplam borç, vadesi geçmiş, alacak, ilk vade; en altta toplam satırı. Vadesi geçmiş ve ilk vade Konsinye ve Peşin borcu birlikte sayar.',
              'Arama kutusu, durum süzgeci (borcu olanlar, vadesi geçmiş, alacaklı) ve sorumlu süzgeci vardır. Sütun başlığına tıklayınca o sütuna göre sıralanır. Koda ya da ada tıklayınca firma kartı açılır. Vadesi geçmiş tutarın içinde Peşin payı varsa altında Konsinye ve Peşin tutarı ayrı satırlarda yazar (hepsi Peşin ise "tamamı Peşin"); hepsi Konsinye ise imleç rakamın üzerine gelince "tamamı Konsinye" görünür. Toplam satırı, vadesi geçmiş borç varsa ayrımı her zaman yazar.',
            ],
            [
              '**Firma kartı**',
              'İrsaliyeler, vade takvimi, ödemeler ve her ödemenin hangi irsaliyeye işlendiği. Üstteki bakiye kartlarının altındaki şerit, açık borcu olan firmada vadesi geçmiş toplamını (Konsinye ve Peşin birlikte, ayrımıyla) ve ilk vadeyi gösterir.',
              'Düzeltmeler buradan yapılır. Ödenmiş geçmiş aylar katlanmış gelir. "Konsinye Açık Borç" kartında rakamın altında o tarafın kendi vadesi geçmiş tutarı ve ilk vadesi yazar; "Peşin Açık Borç" kartında aynı satır, Peşin tarafında açık borç varken görünür.',
            ],
            ['**Raporlar**', 'Bütün indirmeler: PDF rapor, Excel\'ler, bu prosedür.', 'PDF raporun türünü, sorumluyu ve dönemi indirmeden önce seçin.'],
            [
              '**İçe Aktarım**',
              'İrsaliye ve ödeme dosyalarının yüklenmesi; son yüklemelerin listesi.',
              'Önce Önizle, sonra Onayla ve Aktar. Aktarım bitince karar bekleyen kayıt varsa "İncelemeye git" düğmesi çıkar.',
            ],
            ['**İnceleme**', 'Karar bekleyen kayıtlar, sekme sekme.', 'Sekmelerdeki sayılar sıfır olmalıdır.'],
            [
              '**Yönetim**',
              'Genel Bakış, Satış Kategorileri, Tanıma Kuralları, Kullanıcılar, Bayiler ve Sorumlular, Takip Dışı Firmalar, Denetim Kaydı; Yönetici için ayrıca Yedek ve hatırlatmalar.',
              'Genel Bakış\'taki "Veri sağlığı" satırları, raporların doğruluğunu etkileyen açık işleri gösterir.',
            ],
          ],
        },
        { tur: 'altbaslik', metin: 'Borçlar: kalemler ve gecikme dökümü' },
        {
          tur: 'liste',
          ogeler: [
            'Takvimde bir **haftaya (ya da güne) tıklayınca** o firmanın o aralıktaki bütün kalemleri açılır: fiş no, irsaliye tarihi, vade, kategori, borç, ödenen, kalan ve gecikme günü.',
            'Altı noktalı çizgili her **gecikmiş** rakamı tıklanır: satırdaki "… gecikmiş", "Önceki aylar" ve "Sonraki aylar" hücreleri, en alttaki toplam satırı, üstteki özet ve yaşlandırma kutuları, süzgeç düğmelerindeki rakamlar; ayrıca Pano\'da "Vadesi Geçmiş" kartındaki ve Acil takip listesindeki rakamlar.',
            'Firma satırında (Pano\'daki Acil takip listesi dahil) tıklanırsa o firmanın gecikmiş borcu **vade ayına göre** gelir: ay, gecikmiş tutar, taksit sayısı, en eski vade ve kaç gündür geciktiği. Ay açılınca kalemleri görünür.',
            'Toplam satırında, üstteki kutularda, süzgeç düğmelerinde ya da Pano\'daki "Vadesi Geçmiş" kartında tıklanırsa bütün firmaların gecikmişi ay ay gelir; ay açılınca o ayın firmaları (tutara göre çoktan aza), firma açılınca kalemleri görünür.',
            'Döküm bir tarafla sınırlı değilse Konsinye / Peşin ayrımı her ay satırında ve en alttaki toplam satırında yazar: iki tarafta da gecikmiş varsa iki tutar, yalnız birinde varsa **tamamı Konsinye** ya da **tamamı Peşin**. Döküm tek taraf için açıldıysa (taraf süzgeci seçiliyken ya da bir tarafın kendi tutarına tıklanınca) ayrım yazılmaz; taraf, pencere başlığının altındaki satırda yazar.',
            'Döküm, tıklanan rakamın kapsamıyla açılır; toplamı o rakama kuruşu kuruşuna eşittir. Veri, sayfa açıldıktan sonra değiştiyse pencere iki rakamın tutmadığını yazar; sayfayı yenileyin. Pazarlamacı dökümde de yalnız kendi firmalarını görür.',
            'Hangi süzgeç geçerli: seçili süzgeç düğmesi (taraf ya da kategori) tablodaki ve kutulardaki rakamlarda geçerlidir. Tablonun üstündeki arama, sorumlu, "Yalnız gecikmiş", "Borcu bitenleri gizle" ve "Ödemesiz" süzgeçleri tabloyu ve toplam satırını daraltır; toplam satırından açılan döküm de yalnız tablodaki firmaları kapsar, üstteki kutular bunlardan etkilenmez. Süzgeç düğmesinin üzerindeki rakam o düğmenin kendi kapsamını açar. Pano\'daki rakamlar süzgeçsizdir.',
            '"Gecikmiş (bugün itibarıyla)" kutusunun ve "1-30 gün" ile sonraki yaşlandırma kutularının altındaki "Konsinye …" ve "Peşin …" tutarları da (sıfır değilse) tıklanır: yalnız o tarafın dökümünü açar.',
            '**Firma kartında gör** bağlantısı firma kartını **Vade Takvimi** bölümünde açar; firmanın bütün irsaliye ve ödemeleri aynı sayfadadır. Bağlantı tek firmanın penceresinde en altta, bütün firmaların dökümünde açılan her firmanın altında durur.',
            'Eski "Konsinye" ve "Peşin" sayfalarının adresleri (yer imleri) Borçlar sayfasını ilgili taraf seçili olarak açar.',
          ],
        },
        { tur: 'altbaslik', metin: 'Vadeli Bakiyeler Excel\'i' },
        {
          tur: 'liste',
          ogeler: [
            'Dosya, Bakiye tablosu gibi **yalnız Konsinye tarafını** kapsar. Peşin tarafındaki borç için Borçlar → Takvim\'e bakın.',
            '**Vadeli Bakiyeler** sayfası ekrandaki tablonun aynısıdır: aylar dönüşümlü turuncu ve sarı; ilk altı sütun ve üç başlık satırı dondurulmuştur.',
            'Borcu kapanmış geçmiş ayların sütunları **gizlidir**. Görmek için iki yanındaki sütun harflerini seçip sağ tıklayın ve "Göster" deyin.',
            'Köşesinde kırmızı işaret olan hücrelerde not vardır: başlıktaki tarihten farklı vadeler ve tutarları.',
            'Toplamlar formüldür; bir hücreyi değiştirirseniz satır ve sütun toplamları kendiliğinden güncellenir.',
            '**ALACAKLILAR** sayfası fazla ödemesi olan firmaları, **Taksit Dökümü** tablodaki her sayının dayandığı taksitleri, **Bilgi** sayfası veri tarihlerini ve sütun açıklamalarını verir.',
          ],
        },
      ],
    },

    // -----------------------------------------------------------------------
    {
      id: 'yedek',
      baslik: 'Yedek ve hatırlatmalar',
      ozet: 'Sistem belirlenen saatlerde yedek alıp e-postayla gönderir ve irsaliye dosyasını yükleme zamanını hatırlatır.',
      bloklar: [
        { tur: 'altbaslik', metin: 'Günlük yedek' },
        {
          tur: 'paragraf',
          metin:
            'Saati gelince (başlangıçta her gün 12:00 ve 18:30, Türkiye saati) sistem üç Excel dosyası üretir, sunucuda saklar ve seçili alıcılara e-postayla gönderir. İrsaliye yüklemesini beklemez. E-posta, saatinden birkaç dakika sonra gelir.',
        },
        {
          tur: 'tablo',
          genislikler: [2, 5, 4],
          basliklar: ['Dosya', 'İçinde ne var', 'Ne işe yarar'],
          satirlar: [
            [
              '**Gelen ödemeler**',
              'Bütün ödemeler; ödeme aracının yedeğiyle aynı biçimde (PEŞİN ve VADELİ sayfaları).',
              'İçe Aktarım\'a yeniden verilebilir. Uygulamada elle girilen EUR burada yoktur, tam veri dosyasındadır.',
            ],
            ['**Vadeli bakiyeler**', 'Raporlar\'daki Vadeli Bakiyeler Excel\'i; yalnız Konsinye tarafı.', 'Borç tablosuna bakmak.'],
            [
              '**Tam veri**',
              'Bütün kayıtlar: firmalar, irsaliyeler, taksitler, ödemeler, kategoriler, kurallar, ayarlar, kullanıcı listesi, denetim kaydı. Şifreler yoktur.',
              'Sistemi boş bir veritabanına geri yüklemek. Dosyayı değiştirmeden saklayın.',
            ],
          ],
        },
        {
          tur: 'liste',
          ogeler: [
            'Yedek **bütün firmaların** borç ve ödeme kayıtlarını taşır. Alıcıları yalnız Yönetici seçer. Kapatılan ya da Pazarlamacı yapılan hesap alıcı listesinden kendiliğinden çıkar.',
            'Yedek tamamlanamazsa sistem birkaç dakika arayla en çok 3 kez yeniden dener. Yönetici, Pano\'nun üstünde nedenini yazan kırmızı bir uyarı görür.',
            'E-posta gitmese de dosyalar sunucuda durur. Yönetici onları **Yönetim → Yedek ve hatırlatmalar** sayfasındaki "Son yedekler" listesinden 60 gün boyunca indirir; sonra dosyalar silinir.',
            'Dosyalar e-postaya sığmayacak kadar büyürse e-posta yalnız özetle gider; dosyaları Yönetici aynı listeden indirir.',
            'Yedek saatinde bir dosya içe aktarılıyorsa sistem bitmesini en çok bir dakika bekler. Bitmezse yedek yine alınır; e-postada ve listede eksik olabileceği yazar.',
            'Büyük bir işlemden (örneğin veri sıfırlama) önce **Şimdi yedek gönder** düğmesiyle elle yedek alın.',
          ],
        },

        { tur: 'altbaslik', metin: 'İrsaliye yükleme uyarısı' },
        {
          tur: 'paragraf',
          metin:
            'Aynı saatlerde, o saatten sonra irsaliye dosyası yüklenmediyse ekranı kaplayan **"İrsaliye dosyasını yükleme zamanı"** penceresi açılır. Başlangıçta yalnız Tahsilat Yöneticilerinde açılır.',
        },
        {
          tur: 'tablo',
          genislikler: [2, 7],
          basliklar: ['Düğme', 'Ne olur'],
          satirlar: [
            ['**Şimdi yükle**', 'İçe Aktarım sayfası açılır. Bulunduğunuz sayfada kaydedilmemiş bilgi varsa önce sorulur.'],
            ['**Yapılıyor**', 'Pencere kapanır. Dosya yüklenmezse ayarlanan süre (başlangıçta 15 dakika) sonra yeniden gelir.'],
          ],
        },
        {
          tur: 'liste',
          ogeler: [
            'Uyarı, irsaliye dosyası yüklenip **Onayla ve Aktar** denince biter ve herkeste kapanır. Dosyada yeni satır olmasa da yükleyin.',
            'Sayfayı yenilemek ya da başka bir cihazdan girmek uyarıyı atlatmaz. İçe aktarım sürerken pencere açılmaz.',
            'Pencere açılınca ses çalar. Tarayıcı, uygulamada henüz hiçbir yere tıklamadıysanız sesi engelleyebilir; o zaman başlık yanıp söner.',
            'Birden çok saat kaçırıldıysa tek uyarı çıkar; bir yükleme hepsini kapatır.',
          ],
        },

        { tur: 'altbaslik', metin: 'Pano\'daki Günlük işler kartı' },
        {
          tur: 'paragraf',
          metin:
            'Yönetim rolleri burada bugünün her saati için iki satır görür: yedek alındı mı, irsaliye dosyası yüklendi mi (saat kaçta, kim yükledi). Önceki günden bitmemiş bir iş kaldıysa o da yazar. Altta, uyarıya kimlerin yanıt verdiği görünür.',
        },

        { tur: 'altbaslik', metin: 'Ayarlar (Yönetici)' },
        {
          tur: 'liste',
          ogeler: [
            '**Saatler ve günler:** günde en çok 4 saat ve haftanın günleri. Yeni eklenen saat ya da gün ilk gelişinde başlar: 17:00\'de eklenen 09:00, o gün için geriye dönük yedek istemez.',
            '**Yedek e-postasının alıcıları:** hesabı olanları işaretleyin, ötekilerin adresini yazın (en çok 20 alıcı). Şirket dışı bir adres eklerseniz kaydetmeden önce sorulur.',
            '**İrsaliye yükleme uyarısı:** pencerenin kimde açılacağı, kaç dakikada bir yineleneceği ve ses. "Ayrıca e-postayla hatırlat" açıksa, saati gelince dosya yüklenmemişse bir kez e-posta da gider; gönderilemezse Yönetici bunu Pano\'nun üstünde görür.',
            '**Uyarıyı şimdi dene** pencereyi yalnız sizin ekranınızda açar, hiçbir şey kaydetmez.',
            'Ayar değişiklikleri denetim kaydına yazılır.',
          ],
        },

        { tur: 'altbaslik', metin: 'E-posta gönderimini kurmak (bir kez)' },
        {
          tur: 'paragraf',
          metin:
            'E-postalar Resend hizmetiyle gönderilir. Kurulum bitene kadar e-posta gitmez; CRON_SECRET değeri (5. adım) tanımlı değilse saatli yedek de alınmaz. 3. adım için şirketin alan adını yöneten kişi gerekir.',
        },
        {
          tur: 'adimlar',
          ogeler: [
            'resend.com adresinde hesap açın. Ücretsiz plan yeterlidir.',
            '**Domains** sayfasında gönderen adresin alan adını ekleyin: @ işaretinden sonraki bölümün tamamı. Bölge olarak İrlanda\'yı seçin; e-posta alma ("Receiving") kapalı kalsın.',
            'Resend\'in gösterdiği DNS kayıtlarını, alan adının yönetildiği yerde aynen ekleyin. Kayıtlar ayrı adlara yazılır, var olan e-postanızı etkilemez. Doğrulama çoğu zaman 15 dakika, en çok 72 saat sürer.',
            '**API Keys** sayfasında yalnız gönderme yetkisi olan ("Sending access") ve bu alan adına bağlı bir anahtar oluşturun. Anahtar bir kez gösterilir; e-posta ya da mesajla paylaşmayın.',
            'Vercel\'de projenin **Settings → Environment Variables** sayfasına, yalnız Production için girin: RESEND_API_KEY (bu anahtar), YEDEK_GONDEREN (gönderen adres) ve CRON_SECRET (uzun, rastgele bir değer; zaten varsa değiştirmeyin).',
            'Son yayını Vercel\'de **Redeploy** ile yenileyin; değerler ancak o zaman geçerli olur.',
            '**Yönetim → Yedek ve hatırlatmalar** sayfasında alıcıları seçip kaydedin ve **Şimdi yedek gönder** deyin. İlk e-posta istenmeyen klasörüne düşebilir; göndereni güvenli listeye ekleyin.',
          ],
        },
        {
          tur: 'kutu',
          ton: 'bilgi',
          satirlar: [
            'Yedek dosyaları e-postayla giderken Resend\'den geçer; Resend hesap ve gönderim kayıtlarını ABD\'de tutar.',
            'Aynı sayfanın üstündeki kutu, kurulumda neyin eksik olduğunu yazar.',
          ],
        },

        { tur: 'altbaslik', metin: 'Yedekten geri yükleme' },
        {
          tur: 'paragraf',
          metin:
            'Geri yükleme teknik bir iştir: **Tam veri** dosyası yalnız **boş** bir veritabanına yüklenir, çalışan sistemin üzerine yazamaz. Hesaplar ve şifreler geri gelmez, yeniden açılır. Adımlar projenin README dosyasındaki "Yedekten geri yükleme" bölümündedir.',
        },
      ],
    },

    // -----------------------------------------------------------------------
    {
      id: 'durumlar',
      baslik: 'Sık karşılaşılan durumlar',
      ozet: 'Bir rakam beklediğiniz gibi değilse önce buraya bakın.',
      bloklar: [
        {
          tur: 'tablo',
          genislikler: [3, 4, 4],
          basliklar: ['Durum', 'Olası sebep', 'Çözüm'],
          satirlar: [
            [
              'Bir firmanın borcu beklenenden **az**',
              'İrsaliyesi sınıflandırılmamış, 31/12 tarihli, iptal edilmiş ya da iade olabilir.',
              'Firma kartında irsaliyenin yanındaki rozetlere bakın; İnceleme → Sınıflandırma\'yı kontrol edin.',
            ],
            [
              'Bir firmanın borcu beklenenden **çok**',
              'Ödemesi EUR tutarı olmadığı için, tamamlanmamış göründüğü için ya da KDV referansı eşleşmediği için işlenmemiş olabilir.',
              'İnceleme → Ödeme Tutarı\'na ve firma kartındaki Ödemeler bölümüne bakın.',
            ],
            [
              'Ödeme, beklenen irsaliyeye işlenmemiş',
              'Ödemeler irsaliye irsaliye değil, kurala göre işlenir: önce peşin, sonra en yakın vade.',
              'Firma kartında ödemenin hangi taksitlere işlendiğini görün. Kural gereği olan dağılım değiştirilemez.',
            ],
            [
              'Rakamlar güncel değil',
              'Son dosyalar yüklenmemiş olabilir.',
              'Raporlar sayfasının üstündeki "Son irsaliye" ve "Son ödeme" tarihlerine bakın; dosyaları yükleyin.',
            ],
            [
              'Pazarlamacı hiç firma göremiyor',
              'Firmaların sorumlu e-postası, pazarlamacının giriş e-postasıyla aynı değil.',
              'Yönetim → Bayiler ve Sorumlular\'da firmaları işaretleyip "Sorumlu ata" deyin; liste elinizdeyse "Listeden ata"yı kullanın.',
            ],
            [
              'Tablolarda ve Excel\'de SORUMLU boş',
              'Firmalara sorumlu atanmamış.',
              'Yönetim → Bayiler ve Sorumlular → "Sorumlusu olmayanlar" süzgeci → işaretleyip atayın ya da "Listeden ata" ile hepsini bir kerede atayın.',
            ],
            [
              'Çok sayıda irsaliye Sınıflandırılmadı',
              'Belge No yazımı tanıma kurallarına uymuyor.',
              'Yönetim → Tanıma Kuralları\'nda uygun kuralı ekleyin, "Etkiyi önizle" ile sonucu görün, "Kaydet ve uygula" deyin (Yönetici).',
            ],
            [
              'Onayda "Tanıma kuralları ya da kategoriler bu önizlemeden sonra değişti" iletisi',
              'Önizleme ile onay arasında kurallar değişmiş.',
              'Dosyayı yeniden seçip önizleyin, sonra onaylayın.',
            ],
            [
              'Excel ya da PDF inmiyor',
              'Oturum süresi dolmuş ya da sunucuda geçici bir sorun olabilir.',
              'Sayfayı yenileyip yeniden giriş yapın. Sürerse yöneticiye haber verin.',
            ],
            [
              'Pano\'da kırmızı "Yedek … alınmadı" ya da "Yedek … tamamlanamadı" uyarısı',
              'Zamanlayıcı çalışmamış ya da dosyalar saklanamamış, gönderilememiş olabilir. Neden biliniyorsa uyarıda yazar.',
              '**Yedek ayarlarına git** bağlantısını açın: üstteki kutuda eksikler yazar. Tamamladıktan sonra "Şimdi yedek gönder" ile deneyin.',
            ],
            [
              'Yedek e-postası gelmiyor',
              'Alıcı seçilmemiş, e-posta gönderimi kurulmamış ya da ileti istenmeyen klasörüne düşmüş olabilir.',
              '"Son yedekler" listesindeki rozete bakın. "Yalnız saklandı" ise e-posta hiç gönderilmemiştir; "Gönderildi" ise istenmeyen klasörünü denetleyin.',
            ],
            [
              'İrsaliye uyarısı yeniden geliyor',
              'Dosya yalnız önizlenmiş ("Onayla ve Aktar" denmemiş) ya da uyarının saatinden önce yüklenmiş olabilir.',
              'İrsaliye dosyasını yükleyip onaylayın; dosyada yeni satır olmasa da yeterlidir.',
            ],
            [
              'Giriş "Çok fazla hatalı deneme yapıldı" diyor',
              'Hesaba art arda hatalı şifre girilmiş.',
              'İletide yazan süre kadar bekleyin. Şifreyi unuttuysanız Yöneticiden "Şifre sıfırla" isteyin; bekleme de kalkar.',
            ],
            [
              'Giriş sayfasında "Oturumunuz sona erdi ya da hesabınız etkin değil" yazıyor',
              'Başka bir cihazda çıkış yapılmış, şifre değişmiş ya da sıfırlanmış, ya da hesap pasifleştirilmiş.',
              'Yeniden giriş yapın. Giremiyorsanız Yöneticiye başvurun.',
            ],
            [
              'Girişten sonra "Yeni şifrenizi belirleyin" sayfası açılıyor',
              'Geçici şifreyle giriyorsunuz.',
              'Kendi şifrenizi belirleyin; ardından sistem açılır.',
            ],
            [
              'Giriş olağandan uzun sürüyor ("Giriş doğrulanıyor" yazısı)',
              'Hesabın şifresi az önce değiştirilmiş; sistem, eski şifreyle açılmış olabilecek oturumları ayıklamak için kısa bir süre bekliyor.',
              'Bekleyin; giriş 10–15 saniye içinde kendiliğinden tamamlanır.',
            ],
            [
              'Giriş sayfasında "diğer cihazlardaki oturumlarınızın hemen kapandığı doğrulanamadı" yazıyor',
              'Çıkış sırasında sunucuya tam ulaşılamadı; bu cihazdaki oturum kapandı, diğerleri bir saate kadar açık kalabilir.',
              'Yeniden giriş yapıp bir kez daha Çıkış deyin. Hesaptan kuşkulanıyorsanız Yöneticiden "Şifre sıfırla" isteyin.',
            ],
            [
              'Sıfırlanan hesap, verilen geçici şifreyle açılmıyor',
              'Sıfırlamadan sonra şifre yeniden sıfırlanmış ya da arada değiştirilmeye çalışılmış olabilir; sistem yalnız son verilen geçici şifreyi kabul eder.',
              'Yönetici "Şifre sıfırla" ile yeni bir geçici şifre verir.',
            ],
            [
              'Tanıma kuralı kaydedilirken "Düzenli ifade bazı metinlerde çok yavaş çalışıyor" iletisi',
              'İfadede art arda ya da iç içe sınırsız yinelemeler var (örneğin yıldızlı bir grubun yeniden yıldızlanması ya da art arda birçok ".*"); böyle ifadeler sunucuyu kilitleyebildiği için kabul edilmez.',
              'Daha basit bir ifade yazın: sabit önek / sonek, belirli uzunluk (örneğin 4–8 rakam) ya da "içerir" / "başlar" koşulu çoğu zaman yeterlidir.',
            ],
            [
              'Ekranın üstünde **ÖNİZLEME** şeridi var; kayıt ya da içe aktarma "Bu bir önizleme" diyerek reddediliyor',
              'Yeni bir sürümün deneme adresindesiniz. Deneme adresi canlı veriyi gösterir ama değiştirmez.',
              'Rakamları ve ekranları inceleyebilirsiniz. Kayıt gerektiren işi canlı adreste yapın.',
            ],
            [
              'Ekranın üstünde **TEST VERİSİ** şeridi var',
              'Ayrı bir test veritabanına bağlı deneme ortamındasınız; buradaki firmalar, irsaliyeler ve ödemeler gerçek değildir.',
              'Denemelerinizi burada yapabilirsiniz. Gerçek iş için canlı adresi kullanın.',
            ],
          ],
        },
      ],
    },

    // -----------------------------------------------------------------------
    {
      id: 'sozluk',
      baslik: 'Sözlük',
      bloklar: [
        {
          tur: 'tablo',
          genislikler: [3, 7],
          basliklar: ['Terim', 'Anlamı'],
          satirlar: [
            ['Alacak', 'Firmanın borcundan fazla ödediği tutar. Sonraki borcu kendiliğinden kapatır.'],
            ['Borca işleme (tahsis)', 'Bir ödemenin, kurala göre belirli taksitleri kapatması.'],
            ['Denetim kaydı', 'Elle yapılan her değişikliğin kim, ne zaman, neyi değiştirdi bilgisiyle tutulduğu, silinemeyen liste.'],
            ['Fiş No', 'İrsaliyenin numarası. Aynı fiş numarası yeniden yüklenirse kayıt güncellenir.'],
            ['İnceleme kuyruğu', 'Yazılımın kendi başına karar veremediği, insanın bakması gereken kayıtlar.'],
            ['Kategori', 'Satışın türü: Peşin, Konsinye, Konsinye Peşin ya da panelden eklenenler.'],
            ['Konsinye', 'Vadeli satış. Borç, ödeme planındaki vadelere bölünür.'],
            ['Gecikme dökümü', 'Gecikmiş borcun vade ayına göre listesi; ay açılınca firmalar ve kalemler görünür. Borçlar sayfasında bir "gecikmiş" rakamına ya da Pano\'daki "Vadesi Geçmiş" rakamına tıklayınca açılır.'],
            ['Konsinye Peşin', 'Konsinye tarafında izlenen, bakiye tablosunda PEŞİN sütunlarında görünen satış türü.'],
            ['Konsinye tarafı / Peşin tarafı', 'Borcun ödemelerle kapanma sırası. Peşin tarafındaki borç önce, Konsinye tarafındaki (vadeli) borç sonra kapanır. Her kategorinin tarafı Yönetim → Satış Kategorileri\'nde yazar.'],
            ['Sorumlu', 'Firmayla ilgilenen pazarlamacı. E-postasının @ işaretinden önceki kısmı tablolarda büyük harfle görünür.'],
            ['Takip dışı firma', 'Hesaplara hiç katılmayan firma kodu.'],
            ['Taksit', 'Bir irsaliyenin tek bir vadeye düşen parçası.'],
            ['Tam veri yedeği', 'Bütün kayıtları taşıyan Excel dosyası. Sistem, bu dosyadan boş bir veritabanına geri yüklenebilir.'],
            ['Tam hesap', 'Bütün firmaların ödemelerinin baştan borca işlenmesi.'],
            ['Tanıma kuralı', 'İrsaliyenin Belge No ya da Türü alanına bakarak kategorisini belirleyen kural.'],
            ['Vade', 'Taksitin ödenmesi gereken gün.'],
          ],
        },
      ],
    },
  ],
}
