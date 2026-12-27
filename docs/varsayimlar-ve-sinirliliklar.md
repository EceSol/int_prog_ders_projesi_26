# Varsayımlar ve sınırlılıklar

Bu belge sistemin **neyi yapmadığını**, hangi varsayımlarla çalıştığını ve kodun tek başına cevaplamadığı soruları
açıkça yazar. Amaç, belge setinin geri kalanının olduğundan fazlasını vaat etmemesidir. Her madde depodaki koda ya da
yapılandırmaya dayanır; kodla doğrulanamayan bir şey varsa "doğrulanmadı" diye işaretlenmiştir.

## 1. Uygulanmamış özellikler

### 1.1 Yarışma ve takım çalışma alanı sınırları

Jüri yalnızca kendisine atanan kesin sürümü değerlendirir. Tarayıcıda oynatma yalnızca organizatörün yayımladığı sürüm için açıktır. Halk oylamasında tam oturum gerekir. Her hesap kategori başına bir oy kullanabilir. IP başına istek sınırı vardır, Turnstile doğrulaması yoktur.

- Takım başına en fazla 100 görev, 200 günlük kaydı ve 50 destek talebi saklanır. Çözülmüş talepler de sınıra dahildir.
  Geri çekilen talep listeden silinir. Destek bildirimleri ve hatırlatmalar Duyurular ekranında görünür.

### Duyuru ve belge sınırları

- Planlı duyuru yayını için worker çalışmalıdır. Gönderim sırasındaki etkin roller esas alınır.
  Hatırlatmalar son tarihten 24 saat önce gider: gönderilmemiş başvuru, davet yanıtı, yaklaşan eğitim, kesinleşmemiş teslim ve eksik jüri değerlendirmesi. Süre ayarlanamaz; tarih değişirse yeni tarih için bir kez daha hatırlatılır. E-postalarda gönderim anındaki şablon kullanılır.
- Devam uyarısı, en az 24 saat önce biten oturumlara göre gider; yoklama bu sürede girilmelidir. Sınırın altında kalan
  katılımcı her yeni oturum için bir kez uyarılır.
- Belge dağıtımını organizatör başlatır. Sıfır devam eşiğinde aktif katılım yeterlidir.
  Pozitif eşikte tamamlanmış oturumlara ait hesaplanabilir devam oranı gerekir.
  Eğitmen, yardımcı ve jüri için aktif hesap ve ilgili rol aranır. Ödül için sonuç açıklandıktan sonra
  kazanan takımın halen aktif üyeleri seçilir.
- PDF her indirmede kişinin kayıtlı adı, ilgili şablon sürümü ve güncel etkinlik adıyla hazırlanır.
  İptal, önceden indirilmiş kopyaları geri alamaz. Güncel durum belgedeki bağlantıdan kontrol edilir.
  Arşivde yeni belge düzenlenemez ve belge iptal edilemez.

### 1.2 Arayüzü ya da ucu eksik olanlar

| Eksik                          | Durum                                                                                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Hesap e-postası şablonları** | Etkinleştirme, parola sıfırlama ve başvuru girişi e-postaları bir etkinliğe bağlı değildir; panelden düzenlenemez ve E-postalar ekranında listelenmez. |
| **Çok dilli arayüz**           | Bütün metinler Türkçe; çeviri altyapısı yok                                                                                                            |

Ekip, kullanıcı yönetimi ve Hesabım ekranları panelde yer alır. Oturum listesini açmak için gerekirse yeniden giriş yapılır. Tema düzenleyicisi logo, kapak ve arka planı ayrı ayrı yükler. Temaya yalnızca güvenlik taramasından geçen görseller eklenebilir.

### Etkinlik kaynaklarının kapsamı

- Sponsor logosu en fazla 5 MB boyutunda bir PNG, JPEG veya WebP dosyasıdır. Etkinlik sayfasında kullanılabilmesi
  için dosyanın güvenlik taramasından geçmesi gerekir.
- Bütçede planlanan eğitmen ve yardımcı maliyeti onaylanan ve ödenen hakedişlerin düzeltmeler dahil toplamıdır.
  Gerçekleşen maliyet ödenen hakedişlerden gelir. Nakdi sponsor kaydının tutarı varsa planlanan ve gerçekleşen
  gelire aynı değer girer. Ayni destek toplamların dışında kalır. Maliyet raporu CSV'si tutarları Türk lirası olarak verir.
- İade zamanı, organizatörün veya yöneticinin iadeyi kaydettiği andır. İade edilen tahsis geçmişte görünür.
- Öğün için önerilen kişi sayısı etkinliğin aktif katılımcı sayısıdır. Panel bu sayıyı düzenlemeye açar. Öğün
  verisi toplu planlama içindir ve kişisel beslenme ya da sağlık bilgisi alanı içermez.
- Ataması kaldırılan görev saklanır ve atanmamış görünür. Son tarihi geçmiş açık görevler metinle işaretlenir.
- Yeni örnek içerik, `db:seed-demo` komutunun oluşturduğu etkinliklere eklenir. Komut mevcut örnek etkinlikleri
  yeniden oluşturmaz.

### Paylaşım ve arşiv

- Albüm, gönderiye yazılan isteğe bağlı bir addır. Panelde albüm adına, İstanbul saatine göre paylaşım gününe ve
  etiketlenen takıma göre süzme yapılır. Kişi ve takım etiketleri aynı etkinliğe bağlıdır.
- Bir paylaşımda en çok altı PNG, JPEG veya WebP fotoğraf bulunabilir. Sınırlar fotoğraf başına 5 MB, gönderi
  başına toplam 9 MB ve giriş görseli başına 40 milyon pikseldir. Tarama sonrasında uzun kenarı en çok 480
  ve 1200 piksel olan WebP kopyalar hazırlanır. Yön bilgisi uygulanır. Konum ve diğer kaynak metaverileri
  kopyalara taşınmaz. Bozuk veya piksel sınırını aşan fotoğraf reddedilir, gönderi metni kalır.
- Video için bir YouTube ya da Vimeo izleme bağlantısı kaydedilir ve sağlayıcının sayfasında açılır. Video ile
  fotoğraf aynı gönderide kullanılamaz. Herkese açık görünüm ve duvar kişi alanı olarak yalnızca görünen adı taşır.
- Etkinliğe özel gönderi panelde hemen görünür. Herkese açık gönderi tarama tamamlandıktan sonra onaylanabilir.
  Yazarın içerik ve görünürlük değişiklikleri herkese açık gönderiyi yeniden onaya alır. Yorum ve beğeni panelde yer alır.
  Büyük ekran yalnızca onaylı herkese açık gönderileri gösterir, sırayı duraklatmayı ve hareket azaltma tercihini destekler.
- Silinen gönderinin fotoğrafları hemen diskten silinir. Organizatör uygunsuz yorumu silebilir.
- Arşivde gönderi metinleri kalır. Saklama süresi dolunca gizlenen, herkese açık olup onaylanmayan
  gönderilerin fotoğrafları ve arşiv anında taraması bitmemiş fotoğraflar diskten silinir. Etkinlik kapsamındaki
  görünür gönderilerin temiz fotoğrafları ve yayımlanmış fotoğraflar korunur.
- Örnek veri komutu yeni Kıyı ve Alacakaranlık etkinliklerine basit çizimlerden üretilen fotoğraflar ekler.
  Önceden oluşturulmuş örnek etkinlikler ikinci çalıştırmada değiştirilmez.

### 1.3 Bilinçli olarak kapsam dışı bırakılanlar

- Çok faktörlü kimlik doğrulama (MFA), parola karmaşıklık kuralı ya da sızmış parola denetimi: parola yalnızca 12 ile 128
  karakter arasında olmak zorunda (`shared/schemas/account.ts`).
- Herkese açık kayıt: `signup` kapalıdır. Hesapları yönetici açar, başvurucular parolasız bağlantıyla girer.
- Üçüncü taraf girişi (Google, GitHub vb.): yok. Kimlik doğrulama yalnızca e-posta ve parola ya da başvurucu bağlantısıdır.
- Çevrimiçi ödeme: hakediş yalnızca hesaplanır ve "ödendi" diye işaretlenir; para transferi yapılmaz.
- Yedeklemenin zamanlanması: betikler hazırdır, günlük çalıştırma sunucuda elle kurulur (`docs/kurulum-yayin.md`, bölüm 7).

## 2. Varsayımlar

| #   | Varsayım                                                                                                                                                                                                                         | Nerede görülüyor                                                             |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1   | **Tek sunucu, tek `api`, tek `worker`.** Hız sınırı sayacı süreç belleğinde tutulur (`ThrottlerModule` varsayılan deposu) ve dosyalar yerel diskte durur; birden çok `api` kopyasıyla yatay ölçekleme için bu ikisi değişmelidir | `app.module.ts`, `modules/files/file-storage.ts`                             |
| 2   | **Dosya depolama yerel diskte.** `FileStorage` soyut bir sınıftır ("ileride nesne deposuna geçmek için tek değişecek sınıf"), ama yalnızca disk gerçeklemesi var                                                                 | `modules/files/file-storage.ts`                                              |
| 3   | **Zaman:** veritabanı UTC; süre kararları veritabanı saatiyle verilir (`clock_timestamp()`); zamanlı işler ve kullanıcıya gösterilen tarihler `Europe/Istanbul` saat dilimindedir                                                | `common/time.ts`, `common/queue/queue.service.ts`, `infra/prod/compose.yaml` |
| 4   | **Arayüz ve veri Türkçe.** Fakülte ve bölüm seçim listesi seed içindeki örnek listedir; gerçek kurum listesi olarak doğrulanmadı                                                                                                 | `db/seed.ts`                                                                 |
| 5   | **Başvurucular öğrencidir.** Öğrenci durumu otomatik doğrulanmaz: organizatör, yüklenen transkripte bakıp elle onaylar                                                                                                           | `applications-review.service.ts`                                             |
| 6   | **Değerlendiriciler organizatör rolündeki kişilerdir**; ayrı bir "değerlendirici" rolü yoktur                                                                                                                                    | `selection/assignments.service.ts`                                           |
| 7   | **Sistem yöneticisi API ile atanamaz**; yalnızca veritabanında `users.is_admin` ile belirlenir. İlk yönetici `db:seed` ile kurulur                                                                                               | `db/seed.ts`; yönetici yapan bir uç yok                                      |
| 8   | **E-posta alan adı kuralı** etkinlik ayarındadır; liste boşsa kısıt yoktur                                                                                                                                                       | `applications.service.ts` yorumu                                             |
| 9   | **Tutarlar kuruş cinsinden tam sayıdır**; para birimi sistemde saklanmaz, ekranlar ve CSV Türk lirası varsayar                                                                                                                   | `earnings/csv.ts`, `*_kurus` sütunları                                       |
| 10  | **Ana sayfa yayındaki ilk etkinliği öne çıkarır**, altında bütün etkinlikleri listeler; tasarım bu kurguya göre yapılmıştır. Veri modeli birden çok etkinliği destekler                                                          | `apps/web/app/page.tsx`                                                      |
| 11  | **Kendi sunucuna Docker Compose ile dağıtım**; orkestrasyon (Kubernetes vb.) düşünülmedi                                                                                                                                         | `infra/prod`                                                                 |
| 12  | **Testler Docker gerektirir**: veritabanı testleri geçici bir PostgreSQL kapsayıcısı açar                                                                                                                                        | `apps/api/test/*`, `docs/test-raporu.md`                                     |

## 3. Bilinen sınırlılıklar ve riskler

### 3.1 Dağıtım

| Konu                                               | Ayrıntı                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ClamAV üretimde varsayılan olarak kapalı**       | `scan` profiliyle açılır. Kapalıyken **hiçbir yüklenen dosya `clean` olmaz**: transkript, tema/takım görseli, oyun zip'i karantinada kalır. Sonuç: başvuru doğrulama (organizatör taranmamış transkripti onaylayamaz) ve oynanabilir oyun yayını çalışmaz. Örnek katılımcıların belgeleri ve örnek oyunlar bunun dışındadır, onları örnek veri komutu üretir. Gerçek yüklemeler tarama akışından geçer. |
| **Üretim e-postası gerçek kullanıcılara gitmiyor** | `compose.yaml` SMTP'yi `mailpit:1025`'e sabitler; e-postalar yalnızca sunucudaki Mailpit'te birikir. Üretimde `STARTTLS` varsayılan olarak zorunludur ve Mailpit bunu desteklemez; compose bu yüzden Mailpit için `SMTP_REQUIRE_TLS: 'false'` verir (bağlantı Docker ağında kalır). Tam üretim yığınında uçtan uca gönderim bu belge yazılırken denenmedi                                               |
| **Tünel adresi geçicidir**                         | Cloudflare Quick Tunnel adresi (`trycloudflare.com`) tünel her yeniden başladığında değişir. `.env`'deki `DOMAIN` güncellenip yığın yeniden başlatılmadıkça `APP_URL` yeni adresle uyuşmaz ve bütün yazma istekleri (giriş dahil) `Origin` denetimine takılır. Eski adresle gönderilmiş e-posta bağlantıları geçersiz kalır. TLS Cloudflare'da biter (`docs/tehdit-analizi.md`, I10)                    |
| **Tünelde gerçek istemci IP'si doğrulanmadı**      | Hız sınırı IP'ye göre çalışır. Tünel modunda Cloudflare'ın ilettiği istemci IP'sinin uygulamaya ulaşıp ulaşmadığı bu depoda sınanmadı; ulaşmıyorsa istekler tek IP gibi görünür ve hız sınırı herkes için ortak sayılır                                                                                                                                                                                 |
| **Yedek sunucunun kendisinde kalır**               | `infra/prod/yedekle.sh` yedeği aynı makineye yazar ve şifrelemez; dışarıya kopyalama ve günlük çalıştırma kurulum yapanın işidir                                                                                                                                                                                                                                                                        |
| **Migration geri alma yok**                        | `apps/api/drizzle/*.sql` yalnızca ileri yönlüdür                                                                                                                                                                                                                                                                                                                                                        |
| **İmajlar sürüme sabit değil**                     | `cloudflare/cloudflared:latest` ve `clamav/clamav:stable` etiketleri zamanla değişir; `postgres:18-alpine`, `caddy:2`, `mailpit:v1.28` büyük/küçük sürüm düzeyinde sabit                                                                                                                                                                                                                                |
| **Swagger yalnızca geliştirmede**                  | `NODE_ENV=development` dışında `/api/docs` yoktur; üretimde API'yi keşfetmek için bu depodaki belgeler kullanılmalı                                                                                                                                                                                                                                                                                     |
| **`AUTH_SECRET` değişince**                        | Bütün oturumlar kapanır ve yoklama QR anahtarı değişir (anahtar `AUTH_SECRET`'tan türetilir)                                                                                                                                                                                                                                                                                                            |
| **Windows'ta dosya izinleri**                      | `STORAGE_DIR` için `0700`/dünyaya yazılabilirlik denetimi yalnızca POSIX'te yapılır. `file-storage.ts` Windows için NTFS ACL ayarını "README, kurulum" bölümüne bırakır; eski README'de böyle bir bölüm yoktu. Windows'ta geliştirirken klasörü yalnızca kendi hesabına açmak sizin sorumluluğunuzdadır                                                                                                 |

### 3.2 Uygulama davranışı

| Konu                                       | Ayrıntı                                                                                                                                                                                                                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Başarısız taramada kullanıcı beklemesi** | ClamAV kapalı ya da imzalar 48 saatten eskiyse dosyalar `quarantined`/`scan_failed`'te kalır; kullanıcıya "Dosya henüz güvenlik taramasından geçmedi" hatası gösterilir                                                                                                                           |
| **QR yoklaması aktarılabilir**             | QR jetonu imzalıdır ve kısa ömürlüdür (en çok bir pencere eski olan kabul edilir), ama ekran görüntüsüyle uzaktaki bir arkadaşa iletilirse yoklama verilebilir; konum ya da cihaz doğrulaması yoktur                                                                                              |
| **Hesap kilitleme kötüye kullanılabilir**  | Bir e-posta için 15 dakikada 10 hatalı giriş, o e-postanın girişini bekletir; saldırgan bilinen bir kişinin girişini geçici olarak engelleyebilir                                                                                                                                                 |
| **Oyun önbelleği 2 dakika**                | Yayından kaldırılan oyunun dosyaları tarayıcı önbelleğinde en çok 2 dakika görünebilir (`Cache-Control: public, max-age=120`)                                                                                                                                                                     |
| **Yükleme belleğe alınır**                 | `multer` bellek depolaması; boyut sınırı (en çok 50 MB) dosya başına ama eşzamanlı çok sayıda büyük yükleme belleği şişirebilir                                                                                                                                                                   |
| **GitHub bağımlılığı**                     | Adayın GitHub profil özeti dış API'ye bağlıdır (zaman aşımı 3 sn, art arda 3 hatadan sonra 60 sn devre kesici). Kesintide özet gelmez; seçim süreci durmaz                                                                                                                                        |
| **Zip kısıtları**                          | HTML5 oyun zip'i: en çok 1500 dosya, 250 MB açılmış boyut, ZIP64 desteklenmez, kökte `index.html` şart. Büyük Unity/Godot çıktıları bu sınırlara takılabilir                                                                                                                                      |
| **Veri saklama ve silme**                  | Arşivden 365 gün sonra transkript, telefon ve serbest yanıtlar silinir. Ad, öğrenci numarası ve sonuç; belge doğrulama ve önceki yıl reddini tanımak için kalır. Kişinin kendi verisini sildirme akışı yok, denetim kaydı bilerek silinemez. Yedeklerdeki kopya, yedek döngüsü dolana kadar durur |

Oyun paketi sınırı etkinlik ayarı ile kodun 50 MB üst sınırından küçük olanıdır. Eski ayarlar 50 MB ile sınırlanarak okunur. Herkese açık etkinlik arşivi, arşiv anındaki tema sürümünü ve görsel kimliklerini saklar. Yeni tema sürümünden görsel kaldırıldığında eski sürüm dosyayı kullanmaya devam eder.

Örnek yarışma ve arşivdeki oyun paketlerini örnek veri komutu üretir. Paketler virüs taramasından geçmez ama yüklenen oyunlarla aynı zip denetiminden geçip açılır. Örnek veri komutu mevcut hesap ve etkinlikleri güncellemez. Daha önce örnek veri oluşturulurken dosyasız eklenmiş belge kayıtları yerinde kalır.

### 3.4 Raporların hesabı

- Başvuru toplamı gönderilmiş başvuruları içerir. Taslaklar ayrı sayılır. Gönderilmeden geri çekilen
  kayıtlar dışarıda kalır. Kabul, katılımı onaylayanları ve onaydan sonra ayrılan ya da katılımı iptal edilenleri
  kapsar. Ret, seçilmeyenleri ve kontenjanı dolan yedekleri kapsar. Kabul oranının paydası gönderilen başvurulardır.
  Yeniden başvuru sayısı, bir önceki takvim yılındaki etkinliklere seçimdeki önceki ret kuralını uygular.
  Kategori ve fakülte süzgeçleri bu bölümdeki taslaklara ve gönderilmiş başvurulara uygulanır.
- Eğitim süreleri iptal edilmemiş eğitimlerin başlangıç ve bitiş zamanından hesaplanır. Gerçekleşen
  süreye tamamlandı olarak işaretlenen eğitimler girer. Hakedişte kişi başına girilen gerçekleşen süre,
  eğitim süresi hesabına katılmaz. Genel devam oranında, aktif katılımcıların sayılan oturum katkıları
  ve paydaları birleştirilir. Payda yoksa oran boş görünür. Eşik altı sayısında devam ekranının kuralı geçerlidir.
- Hakediş toplamı onaylı ve ödenmiş satırları düzeltmeleriyle birlikte içerir. Onay bekleyen tutar defterde
  sıfırdır. Yıllar arası karşılaştırma aktif katılımcıları sayar ve aynı defter toplamını eğitim maliyeti olarak gösterir.
- Takım en az bir oyun sürümü yüklediğinde teslim etmiş sayılır. Kesinleşme için hazır ve kesin işaretli bir
  sürüm gerekir. Yayım için oyun ve sürüm yayında olmalıdır. Jüri sayıları etkin ölçüt kümesine ve hazır kesin
  sürüme bağlı atamalardan gelir. Sonuçlar açıklanınca rapora yalnızca toplam ödül sayısı eklenir.
- Arşiv dahil raporlar istek anındaki veriden hazırlanır. CSV ve PDF kişi bilgisi içermez. İndirme denetim kaydına yazılır.

## 4. Kod ile gerçek durum arasındaki tutarsızlıklar

Okuma sırasında bulunan, koddaki açıklamayla davranışın uyuşmadığı ya da bayat kalmış yerler. Aşağıdaki kayıtlar açık kalan tutarsızlıkları gösterir.

| #   | Nerede                                                                                                                            | Tutarsızlık                                                                                                                                                       |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3   | `apps/api/src/modules/selection/assignments.service.ts` (~218. satır): "Transkript bağlantısı yok (dosya modülü sonra eklenecek)" | Dosya modülü artık var. Değerlendirici görünümünde transkript bağlantısı olmaması bilinçli (kör değerlendirme) mi yoksa unutulmuş mu, kod tek başına belirlemiyor |
| 6   | `apps/api/src/modules/files/file-storage.ts`: Windows ayarı için "README, kurulum"                                                | Eski README'de böyle bir bölüm yoktu                                                                                                                              |
| 7   | Eski README: "Geliştirme sürüyor. Şu an hazır olan: veritabanı şeması, giriş ve oturum, ..."                                      | Kod bu listenin çok ilerisinde (başvuru, seçim, kabul, eğitim, yoklama, hakediş, takım, jam, oyun yayını); yeni README'de düzeltildi                              |
| 8   | `FILE_PURPOSES` içinde `sponsor_logo` ve `certificate`                                                                            | Yükleme kuralı yok; bu amaçlarla dosya yüklenemez                                                                                                                 |
| 9   | Şemada 3 tablo ve bazı sabitler (bölüm 1.1)                                                                                       | Hiçbir kod kullanmıyor                                                                                                                                            |

## 5. Bu belge setinde doğrulanmayanlar

- Üretim yığını (`infra/prod`) bu çalışmada **sıfırdan kurulup çalıştırılmadı.** Yalnızca `docker compose config` ile
  yapılandırmanın okunduğu, hangi profilin hangi servisleri açtığı ve SMTP bağlantı katmanının bir Mailpit kapsayıcısıyla
  denendiği doğrulandı. `Dockerfile` bu çalışmada yeniden derlenmedi.
- ClamAV ile gerçek tarama bu çalışmada yapılmadı; ClamAV protokolü ve davranışları sahte bir sunucuyla testlerde
  (`file-scanner.test.ts`) sınanıyor.
- Performans ölçümü tek bilgisayarda, kısa süreli yükle yapılır (`docs/test-raporu.md`); üretim sunucusunda yük testi ve penetrasyon testi yapılmadı. Güvenlik denetimi olarak yalnızca CI'daki `pnpm audit` var.
- Erişilebilirlik (WCAG 2.2 AA) denetimi yalnızca uçtan uca testlerde, açılan ekranlarda otomatik tarayıcıyla yapılıyor;
  elle ya da ekran okuyucuyla denenmedi.
- Hocanın ya da kurumun kişisel veri (KVKK) değerlendirmesi bu depoda yok.
