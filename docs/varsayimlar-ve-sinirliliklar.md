# Varsayımlar ve sınırlılıklar

Bu belge sistemin **neyi yapmadığını**, hangi varsayımlarla çalıştığını ve kodun tek başına cevaplamadığı soruları
açıkça yazar. Amaç, belge setinin geri kalanının olduğundan fazlasını vaat etmemesidir. Her madde depodaki koda ya da
yapılandırmaya dayanır; kodla doğrulanamayan bir şey varsa "doğrulanmadı" diye işaretlenmiştir.

## 1. Uygulanmamış özellikler

### 1.1 Şemada tablosu olan ama hiç kodu olmayanlar

Aşağıdaki özelliklerin tabloları veritabanında oluşturuluyor (`docs/er-diyagrami.md`, son bölüm), ortak sabitleri
`packages/shared` içinde tanımlı; ancak **ne API ucu, ne iş mantığı, ne de ekranı var.** `apps/api/src` ve `apps/web`
içinde bu tablolara başvuran hiçbir satır bulunmuyor (arama ile doğrulandı). Yani bunlar **uygulanmadı**:

| Özellik                                                   | Şemada ne var                                                                                             |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Jüri değerlendirmesi**                                  | `jury_evaluations`, `jury_scores`; `criteria_sets.kind = 'jury'` değeri; `event_settings.jury_results_at` |
| **Halk oylaması**                                         | `public_votes`; `event_settings.voting_starts_at`, `voting_ends_at`                                       |
| **Ödüller**                                               | `award_categories`, `awards`                                                                              |
| **Duyurular**                                             | `announcements`                                                                                           |
| **Uygulama içi bildirimler**                              | `notifications`                                                                                           |
| **Katılım belgesi / sertifika**                           | `certificate_templates`, `certificates`; `FILE_PURPOSES` içinde `certificate`                             |
| **Takım görev panosu, geliştirme günlüğü, destek talebi** | `team_tasks`, `devlogs`, `support_tickets`                                                                |

Sonuçları:

- **Jüri rolü işlevsizdir.** `jury` rolü tanımlı ve etkinliğe atanabilir, ama bu rolün erişebildiği tek uç
  `GET /api/events/:eventId` (panel çerçevesi). Jüriye özel bir ekran ya da uç yoktur. Ölçüt setleri yalnızca
  `selection` türünde oluşturulur.
- Oyunların jüri tarafından puanlanması, halk oylaması, ödül ilanı ve katılım belgesi üretimi **bu sürümde yoktur.**
  Jam sonrası akış, oyunun organizatör tarafından herkese açık galeride yayımlanmasıyla biter.
- `games-read.service.ts` içindeki "ve (ileride) jürinin gördüğü oyun kaydı" yorumu bu planın izidir; kod henüz jüriye
  oyun göstermez.

### 1.2 Arayüzü ya da ucu eksik olanlar

| Eksik                                     | Durum                                                                                                                                                                |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Kullanıcı yönetimi ekranı**             | `POST /api/admin/users`, hesap pasifleştirme ve etkinleştirme e-postası yeniden gönderme API'de var; web'de ekran yok                                                |
| **Etkinlik personeli (rol verme) ekranı** | `POST /api/events/:eventId/staff` var; web'de ekran yok. Eğitime ekip atarken çıkan hata mesajı "Önce Ekip bölümünden rol ver" diyor, ama menüde böyle bir bölüm yok |
| **Parola değiştirme ekranı**              | `POST /api/auth/change-password` ucu açık; web'de ekran yok. Yalnızca "parolamı unuttum" akışı var                                                                   |
| **Tema görseli yükleme (logo, kapak)**    | `POST /api/events/:eventId/files/theme-image` var; tema ekranı yalnızca renk ve yazı tipini düzenler ("Logo ve kapak görseli şimdilik eklenemez" yazar)              |
| **Sponsor logosu yükleme**                | `FILE_PURPOSES` içinde `sponsor_logo` var ama yükleme kuralı (`FILE_RULES`) yok; `sponsors.logo_file_id` hiçbir yerde doldurulmuyor                                  |
| **E-posta şablonu düzenleme**             | Şablonlar kodda ve `email_templates` tablosunda; düzenleyen bir uç yok                                                                                               |
| **E-posta gönderim durumu ekranı**        | Durum yalnızca veritabanında (`email_deliveries`); genel bir liste ekranı yok                                                                                        |
| **Oturum listesi/uzaktan çıkış ekranı**   | Better Auth uçları (`list-sessions`, `revoke-session`...) izin listesinde; web'de ekran yok                                                                          |
| **Çok dilli arayüz**                      | Bütün metinler Türkçe; çeviri altyapısı yok                                                                                                                          |

### 1.3 Bilinçli olarak kapsam dışı bırakılanlar

- Çok faktörlü kimlik doğrulama (MFA), parola karmaşıklık kuralı ya da sızmış parola denetimi: parola yalnızca 12 ile 128
  karakter arasında olmak zorunda (`shared/schemas/account.ts`).
- Herkese açık kayıt: `signup` kapalıdır. Hesapları yönetici açar, başvurucular parolasız bağlantıyla girer.
- Üçüncü taraf girişi (Google, GitHub vb.): yok. Kimlik doğrulama yalnızca e-posta ve parola ya da başvurucu bağlantısıdır.
- Çevrimiçi ödeme: hakediş yalnızca hesaplanır ve "ödendi" diye işaretlenir; para transferi yapılmaz.
- Zamanlanmış otomatik yedekleme: yoktur (bkz. `docs/kurulum-yayin.md`, bölüm 7: öneri).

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

| Konu                                               | Ayrıntı                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **ClamAV üretimde varsayılan olarak kapalı**       | `scan` profiliyle açılır. Kapalıyken **hiçbir yüklenen dosya `clean` olmaz**: transkript, tema/takım görseli, oyun zip'i karantinada kalır. Sonuç: başvuru doğrulama (organizatör taranmamış transkripti onaylayamaz) ve oynanabilir oyun yayını çalışmaz. Örnek hesap `katilimci@ogr.ornek.test`'in transkript kaydı `seed-demo` tarafından doğrudan `clean` olarak yazılır, ama dosyanın içeriği diskte yoktur |
| **Üretim e-postası gerçek kullanıcılara gitmiyor** | `compose.yaml` SMTP'yi `mailpit:1025`'e sabitler; e-postalar yalnızca sunucudaki Mailpit'te birikir. Üretimde `STARTTLS` varsayılan olarak zorunludur ve Mailpit bunu desteklemez; compose bu yüzden Mailpit için `SMTP_REQUIRE_TLS: 'false'` verir (bağlantı Docker ağında kalır). Tam üretim yığınında uçtan uca gönderim bu belge yazılırken denenmedi                                                        |
| **Tünel adresi geçicidir**                         | Cloudflare Quick Tunnel adresi (`trycloudflare.com`) tünel her yeniden başladığında değişir. `.env`'deki `DOMAIN` güncellenip yığın yeniden başlatılmadıkça `APP_URL` yeni adresle uyuşmaz ve bütün yazma istekleri (giriş dahil) `Origin` denetimine takılır. Eski adresle gönderilmiş e-posta bağlantıları geçersiz kalır. TLS Cloudflare'da biter (`docs/tehdit-analizi.md`, I10)                             |
| **Tünelde gerçek istemci IP'si doğrulanmadı**      | Hız sınırı IP'ye göre çalışır. Tünel modunda Cloudflare'ın ilettiği istemci IP'sinin uygulamaya ulaşıp ulaşmadığı bu depoda sınanmadı; ulaşmıyorsa istekler tek IP gibi görünür ve hız sınırı herkes için ortak sayılır                                                                                                                                                                                          |
| **Yedekleme yok**                                  | Betik ya da zamanlanmış iş yok; `docs/kurulum-yayin.md` bölüm 7 yalnızca öneridir ve denenmemiştir                                                                                                                                                                                                                                                                                                               |
| **Migration geri alma yok**                        | `apps/api/drizzle/*.sql` yalnızca ileri yönlüdür                                                                                                                                                                                                                                                                                                                                                                 |
| **İmajlar sürüme sabit değil**                     | `cloudflare/cloudflared:latest` ve `clamav/clamav:stable` etiketleri zamanla değişir; `postgres:18-alpine`, `caddy:2`, `mailpit:v1.28` büyük/küçük sürüm düzeyinde sabit                                                                                                                                                                                                                                         |
| **Swagger yalnızca geliştirmede**                  | `NODE_ENV=development` dışında `/api/docs` yoktur; üretimde API'yi keşfetmek için bu depodaki belgeler kullanılmalı                                                                                                                                                                                                                                                                                              |
| **`AUTH_SECRET` değişince**                        | Bütün oturumlar kapanır ve yoklama QR anahtarı değişir (anahtar `AUTH_SECRET`'tan türetilir)                                                                                                                                                                                                                                                                                                                     |
| **Windows'ta dosya izinleri**                      | `STORAGE_DIR` için `0700`/dünyaya yazılabilirlik denetimi yalnızca POSIX'te yapılır. `file-storage.ts` Windows için NTFS ACL ayarını "README, kurulum" bölümüne bırakır; eski README'de böyle bir bölüm yoktu. Windows'ta geliştirirken klasörü yalnızca kendi hesabına açmak sizin sorumluluğunuzdadır                                                                                                          |

### 3.2 Uygulama davranışı

| Konu                                       | Ayrıntı                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Oyun paketi boyut ayarı uygulanmıyor**   | Etkinlik ayarlarında (Ayarlar, Kurallar, Dosya kotaları) "Oyun paketi en çok (MB)" alanı var, değeri kaydedilir (varsayılan 200 MB). Ancak yükleme sınırı kodda sabit **50 MB**'tır (`FILE_RULES.game_build`); ayar yüklemede hiç okunmuyor. Ekran ve katılımcıya gösterilen sınır 50 MB'tır. Ayar yanıltıcıdır |
| **Başarısız taramada kullanıcı beklemesi** | ClamAV kapalı ya da imzalar 48 saatten eskiyse dosyalar `quarantined`/`scan_failed`'te kalır; kullanıcıya "Dosya henüz güvenlik taramasından geçmedi" hatası gösterilir                                                                                                                                         |
| **QR yoklaması aktarılabilir**             | QR jetonu imzalıdır ve kısa ömürlüdür (en çok bir pencere eski olan kabul edilir), ama ekran görüntüsüyle uzaktaki bir arkadaşa iletilirse yoklama verilebilir; konum ya da cihaz doğrulaması yoktur                                                                                                            |
| **Hesap kilitleme kötüye kullanılabilir**  | Bir e-posta için 15 dakikada 10 hatalı giriş, o e-postanın girişini bekletir; saldırgan bilinen bir kişinin girişini geçici olarak engelleyebilir                                                                                                                                                               |
| **Oyun önbelleği 2 dakika**                | Yayından kaldırılan oyunun dosyaları tarayıcı önbelleğinde en çok 2 dakika görünebilir (`Cache-Control: public, max-age=120`)                                                                                                                                                                                   |
| **Yükleme belleğe alınır**                 | `multer` bellek depolaması; boyut sınırı (en çok 50 MB) dosya başına ama eşzamanlı çok sayıda büyük yükleme belleği şişirebilir                                                                                                                                                                                 |
| **GitHub bağımlılığı**                     | Adayın GitHub profil özeti dış API'ye bağlıdır (zaman aşımı 3 sn, art arda 3 hatadan sonra 60 sn devre kesici). Kesintide özet gelmez; seçim süreci durmaz                                                                                                                                                      |
| **Zip kısıtları**                          | HTML5 oyun zip'i: en çok 1500 dosya, 250 MB açılmış boyut, ZIP64 desteklenmez, kökte `index.html` şart. Büyük Unity/Godot çıktıları bu sınırlara takılabilir                                                                                                                                                    |
| **Raporlama sınırlı**                      | Devam özeti ve hakediş CSV'si var; genel istatistik ya da dışa aktarma panoları yok                                                                                                                                                                                                                             |
| **Veri saklama ve silme**                  | Kişisel veri için silme ya da anonimleştirme akışı kodda bulunamadı; pasifleştirme hesabı kapatır ama kayıtlar kalır. Denetim kaydı bilerek silinemez                                                                                                                                                           |

## 4. Kod ile gerçek durum arasındaki tutarsızlıklar

Okuma sırasında bulunan, koddaki açıklamayla davranışın uyuşmadığı ya da bayat kalmış yerler. Hiçbiri bu belge setinde
düzeltilmedi (yalnızca belge yazıldı); kod sahibi karar vermeli.

| #   | Nerede                                                                                                                            | Tutarsızlık                                                                                                                                                       |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Etkinlik ayarı `maxGameBuildMb` ("Oyun paketi en çok (MB)")                                                                       | Kaydediliyor ve ekranda gösteriliyor ama yükleme `FILE_RULES.game_build.maxBytes` (50 MB) ile sınırlanıyor                                                        |
| 2   | `apps/web/app/panel/[eventId]/ayarlar/tema/theme-editor.tsx`: "Dosya yükleme henüz yok"                                           | Tema görseli yükleme API'si var (`POST .../files/theme-image`, testli); yalnızca arayüzü yok. Yorum "ucu yok" izlenimi veriyor                                    |
| 3   | `apps/api/src/modules/selection/assignments.service.ts` (~218. satır): "Transkript bağlantısı yok (dosya modülü sonra eklenecek)" | Dosya modülü artık var. Değerlendirici görünümünde transkript bağlantısı olmaması bilinçli (kör değerlendirme) mi yoksa unutulmuş mu, kod tek başına belirlemiyor |
| 4   | `apps/api/src/modules/training/trainings.service.ts`: "Önce Ekip bölümünden rol ver"                                              | Web menüsünde "Ekip" bölümü yok (`web/lib/event-nav.ts`); rol verme yalnızca API ile yapılabiliyor                                                                |
| 5   | `apps/api/src/modules/jam/games-read.service.ts`: "(ileride) jürinin gördüğü oyun kaydı"                                          | Jüri özelliği uygulanmadı (bölüm 1.1)                                                                                                                             |
| 6   | `apps/api/src/modules/files/file-storage.ts`: Windows ayarı için "README, kurulum"                                                | Eski README'de böyle bir bölüm yoktu                                                                                                                              |
| 7   | Eski README: "Geliştirme sürüyor. Şu an hazır olan: veritabanı şeması, giriş ve oturum, ..."                                      | Kod bu listenin çok ilerisinde (başvuru, seçim, kabul, eğitim, yoklama, hakediş, takım, jam, oyun yayını); yeni README'de düzeltildi                              |
| 8   | `FILE_PURPOSES` içinde `sponsor_logo` ve `certificate`                                                                            | Yükleme kuralı yok; bu amaçlarla dosya yüklenemez                                                                                                                 |
| 9   | Şemada 12 tablo ve bazı sabitler (bölüm 1.1)                                                                                      | Hiçbir kod kullanmıyor                                                                                                                                            |

## 5. Bu belge setinde doğrulanmayanlar

- Üretim yığını (`infra/prod`) bu çalışmada **sıfırdan kurulup çalıştırılmadı.** Yalnızca `docker compose config` ile
  yapılandırmanın okunduğu, hangi profilin hangi servisleri açtığı ve SMTP bağlantı katmanının bir Mailpit kapsayıcısıyla
  denendiği doğrulandı. `Dockerfile` bu çalışmada yeniden derlenmedi.
- ClamAV ile gerçek tarama bu çalışmada yapılmadı; ClamAV protokolü ve davranışları sahte bir sunucuyla testlerde
  (`file-scanner.test.ts`) sınanıyor.
- Performans, yük ve penetrasyon testi yapılmadı. Güvenlik denetimi olarak yalnızca CI'daki `pnpm audit` var.
- Erişilebilirlik (WCAG 2.2 AA) denetimi yalnızca uçtan uca testlerde, açılan ekranlarda otomatik tarayıcıyla yapılıyor;
  elle ya da ekran okuyucuyla denenmedi.
- Hocanın ya da kurumun kişisel veri (KVKK) değerlendirmesi bu depoda yok.
