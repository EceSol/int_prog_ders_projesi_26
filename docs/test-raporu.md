# Test raporu

Bu rapor yerel testlerin kapsamını ve her çalıştırmanın tarihli sonuçlarını gösterir.
15 Aralık tarihli ayrıntılı döküm, sonraki eklemelerden önceki sürüme aittir.

## 27 Aralık 2026 · Raporlar, kaynaklar, e-postalar ve paylaşımlar

Yerelde ortak pakette 96, API'de 628 ve Chrome'da 23 test geçti (747/747). Tip, lint ve biçim kontrolü ile üretim
derlemesi başarılı. Görsel işleme kitaplığı Linux üretim imajında ayrıca denendi.

- `media.test.ts`: gönderi görünürlüğü, taranmamış ve gizlenmiş fotoğrafın adresi, konum bilgisinin silinmesi, eş zamanlı
  beğeni, yinelenen bildirim, moderasyon ve silinen fotoğrafın diskten kalkması.
- `emails.test.ts`: gönderim listesi, aynı anda iki yeniden gönderme isteğinin tek gönderim olması ve şablon değişkenleri.
- `reminders.test.ts`, `retention.test.ts`: hatırlatmaların bir kez gitmesi ve saklama süresi dolan kişisel verinin silinmesi.
- `resources.test.ts`, `reports.test.ts`: bütçe, envanter ve rapor hesapları ile erişim sınırları.
- Tarayıcı testleri paylaşım, e-posta, kaynak ve rapor ekranlarını 360 piksel genişlikte de dener.

## 27 Aralık 2026 · Performans ölçümü ve yedek provası

Yerelde ortak pakette 96, API'de 600 test ve 18 tarayıcı testi geçti.

`pnpm perf` komutu geçici bir PostgreSQL açar, 5.000 başvuruluk bir etkinlik kurar ve gerçek HTTP istekleriyle ölçer.
Hız sınırı kapatılmaz; her istek ayrı bir ziyaretçi adresinden gelir. Sonuç, 16 GB bellekli Windows 11 dizüstü bilgisayarda:

| Senaryo                                                 | İstek | İstek/sn | p50 (ms) | p95 (ms) | En uzun (ms) |
| ------------------------------------------------------- | ----: | -------: | -------: | -------: | -----------: |
| Etkinlik sayfası verisi, 20 eşzamanlı okuyucu           |   623 |      154 |      122 |      191 |          296 |
| Başvuru listesi, ilk sayfa, 20 eşzamanlı okuyucu        |   577 |      141 |      138 |      166 |          238 |
| Başvuru listesi, son sayfa, 20 eşzamanlı okuyucu        |   626 |      153 |      129 |      147 |          160 |
| Başvuru listesinde ad arama, 20 eşzamanlı okuyucu       |   598 |      146 |      131 |      178 |          230 |
| 60 adayın aynı anda ikişer kez başvuru göndermesi       |   120 |      128 |      806 |      917 |          925 |
| 20 takımın ikişer üyesinin aynı anda oyun teslim etmesi |    40 |       36 |      746 |     1086 |         1122 |

- 120 gönderme isteğinden tam 60 başvuru ve 60 durum kaydı oluştu. 40 teslimin hepsi kaydedildi, sürüm numarası çakışmadı.
- İstekleri üreten kod ile API aynı süreçte çalışır, ağ süresi yoktur. Sayılar üretim sunucusunun kapasitesi değildir;
  sürümleri aynı bilgisayarda karşılaştırmak içindir. Süreler makineye bağlı olduğu için ölçüm CI'da çalışmaz.
- Yedek alma, bozuk yedeği reddetme ve geri yükleme ayrı bir Docker projesinde denendi (`docs/kurulum-yayin.md`, bölüm 7).

## 17 Aralık 2026 · Yarışma teması ve duyuru e-postası

**698/698 test geçti.** Ortak pakette 96, API'de 590 ve Chrome'da 12 test çalıştı.
Üretim derlemesi, tip kontrolü ve ESLint geçti. Üretim bağımlılıklarında `pnpm audit` bilinen açık bildirmedi.

- `jam-theme.test.ts` aynı katılımcının açıklanma anından önceki ve sonraki yanıtlarını gerçek PostgreSQL
  saatine göre kontrol eder. Başlık ve açıklama denetim kaydında yer almaz. `jam-tema.spec.ts` yeni bir
  taslak etkinlikte temayı panelden kaydeder ve sayfa yenilendikten sonra üç alanı yeniden okur.
- `announcement-template.test.ts` rol ve etkinlik sınırlarını, şablon kurallarını ve gönderimde kullanılan
  metni denetler. `duyuru.spec.ts` organizatörün kaydettiği değişikliklerin kalıcı olduğunu,
  varsayılana dönüşü ve jüriye düzenleyicinin gösterilmediğini doğrular.

Son incelemede e-posta konusunun değişkenler yerleştirildikten sonra da kısaltılması ve açık sekmenin
tema takvimindeki değişiklikleri algılaması sağlandı. Üretim derlemesi, etkilenen 20 API testi ve iki
kalıcı Chrome testi tekrar geçti. Ek bir yerel Chrome denemesinde katılımcı ekranı açıkken tema
planlandı ve saati öne çekildi. Sekmeye dönüşü taklit eden olayın ardından geri sayım güncellendi.
Tema, sayaç bittikten sonra elle yenileme gerektirmeden göründü. Ek deneme 698 teste dahil değildir.

### Kabul senaryoları

Tablodaki adlar `apps/api/test/` altındaki `.test.ts` dosyalarına karşılık gelir.
Bir senaryo birden fazla test içerebilir. Bu kontroller canlı ortamın kurulumunu veya yük altında çalışmasını kapsamaz.

| No    | Denetlenen davranış                                                                                              | Test dosyaları                                            |
| ----- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 01    | Aynı etkinliğe mükerrer başvuru engellenir.                                                                      | `applications`                                            |
| 02    | Son yer için eşzamanlı iki davetten yalnızca biri kontenjan ayırır.                                              | `admission`                                               |
| 03    | Önceki yıldan gelen ret, başvuru geçmişine göre tanınır.                                                         | `selection-previous-rejection`                            |
| 04–05 | E-posta hatasında kayıt korunur. Gönderim yeniden denenebilir ve tek kullanımlık bağlantı ikinci kez çalışmaz.   | `admission`, `mail`, `one-time-links`                     |
| 06–07 | Başkasının transkripti ve yetkisiz etkinlik verileri korunur.                                                    | `files`, `event-access`, `applications-review`            |
| 08–09 | Süresi geçmiş QR kodu ve mükerrer yoklama reddedilir.                                                            | `attendance`                                              |
| 10    | Yetersiz kadroda tutarsız takım dağıtımı yapılmaz.                                                               | `teams`                                                   |
| 11    | Katılımcı yarışma temasını açıklanma anından önce okuyamaz.                                                      | `jam-theme`                                               |
| 12–13 | Ayrılan üyenin yazma yetkisi kalkar ve süre dolunca teslim kapanır.                                              | `teams`, `jam`                                            |
| 14–15 | Jüri başka üyenin puanını değiştiremez. Geçersiz ölçüt ağırlıkları reddedilir.                                   | `jury-evaluations`, `jury-criteria`, `selection-criteria` |
| 16–18 | Onaylı hakediş korunur, düzeltme kayda girer ve eğitmen yalnızca kendi tutarını görür.                           | `earnings`                                                |
| 19    | İzinsiz dosyalar ve tarayıcının zararlı olarak işaretlediği içerikler reddedilir. Tarayıcı testte taklit edilir. | `files`                                                   |
| 20    | Görsel temanın yeni sürümü önceki sürümü değiştirmez.                                                            | `events`                                                  |
| 21    | GitHub kesintisi benzetiminde değerlendirme sürdürülebilir.                                                      | `selection-github`                                        |
| 22    | İptal edilen belge geçersiz görünür.                                                                             | `communication`                                           |
| 23    | HTML5 oyun arşivleri ve oyunun yalıtılmış sunumu kontrol edilir.                                                 | `game-archive`, `jam`                                     |
| 24    | Aynı hesaptan eşzamanlı iki oydan yalnızca biri sayılır.                                                         | `jury-awards`                                             |

## 17 Aralık 2026 · Duyurular ve belgeler

96 ortak paket ve 585 API testi geçti. `apps/api/test/communication.test.ts` içindeki beş test duyuru
hedeflerini, zamanlamayı, kişisel okunma durumunu, gönderim öncesi rol kontrolünü ve belge koşullarını kapsar.
Kabul testi 22'de belge iptal edilince herkese açık doğrulama geçersiz durumu döndürür. Belge sahibinin
geçmişi korunur, yeni PDF indirilemez ve aynı kişi için otomatik üretim tekrarlanamaz.

11 Chrome testi geçti. Yeni `e2e/duyuru.spec.ts` testi özel duyurunun herkese açık sayfada görünmediğini,
jürinin duyuruyu okuyabildiğini ve 360 piksel genişlikte yatay taşma olmadığını kontrol eder.
Kalıcı testlerin toplamı **692/692**. Ek yerel belge denemesinde giriş hız sınırına ulaşıldı.
Bekleme süresinden sonra ayrı çalıştırılan denemede mükerrer belge oluşmadı. PDF indirildi, Türkçe karakterler ve
tek sayfalık görünüm kontrol edildi. İptalden sonra aynı doğrulama bağlantısı geçersiz durumunu gösterdi.

## 16 Aralık 2026 · Jüri ve ödül akışı

Son koşuda 96 ortak paket testi, 580 API testi ve 10 tarayıcı testi geçti. Toplam **686/686**.
Üretim derlemesi, TypeScript, ESLint ve Prettier kontrolleri de geçti.

Jüri ölçütleri, atamalar, puanlama, sıralama ve ödüller için `apps/api/test/jury-*.test.ts` dosyalarında 54 test var.
Kabul testi 14, bir jüri üyesinin başka bir üyenin puanına erişemediğini ve gönderilmiş puanların kilitlendiğini denetler.
Oylama testleri aynı hesaptan eşzamanlı oyları, çıkar çatışmasını, kapanışı ve açıklama öncesi gizliliği de kapsar.

Chrome'da 10 uçtan uca test geçti. Yeni `e2e/juri.spec.ts` testleri jüri üyesinin kendi ekranına yönlendirilmesini,
360 piksel genişlikte sayfayı ve organizatörün ölçüt, ödül ve galeri bağlantılarını kontrol eder.
Ek olarak geçici bir yerel veritabanında örnek oyunla ölçüt oluşturma, otomatik atama, taslak kaydetme,
puan gönderme, halk oyu kullanma ve kazananı açıklama akışı denendi. Bu deneme 10 teste dahil değildir.

## 1. 15 Aralık 2026 koşusunun özeti

| Katman                           | Araç                | Dosya | Test | Geçen | Başarısız | Atlanan | Süre   |
| -------------------------------- | ------------------- | ----: | ---: | ----: | --------: | ------: | ------ |
| `packages/shared` birim testleri | Vitest              |    10 |   96 |    96 |         0 |       0 | 1,5 sn |
| `apps/api` entegrasyon testleri  | Vitest + PostgreSQL |    28 |  526 |   526 |         0 |       0 | 147 sn |
| `apps/web` uçtan uca testleri    | Playwright (Chrome) |     2 |    8 |     8 |         0 |       0 | 44 sn  |
| **Toplam**                       |                     |    40 |  630 |   630 |         0 |       0 |        |

- `pnpm test` (önce `shared` derlenir, sonra iki paketin Vitest testleri) çıkış kodu 0 ile bitti. Aynı koşu bir kez daha
  JSON raporlayıcıyla tekrarlandı; sayılar aynı çıktı (96/96 ve 526/526).
- `apps/web` içinde birim testi yoktur; o paketin tek testi uçtan uca testlerdir.
- Uçtan uca koşu: `pnpm build`, `pnpm db:migrate`, `pnpm db:seed` ve ardından `pnpm --filter @gamejam/web e2e`; hepsi
  çıkış kodu 0.

**Ortam:** Windows 11, Node v24.18.0, pnpm 12.26.0, Docker 29.10.1, yerel Chrome. Veritabanı ve Mailpit, bu koşu için
başlatılıp sonunda silinen geçici kapsayıcılardır (`postgres:18-alpine`, `axllent/mailpit:v1.28`). Uçtan uca koşu için
`.env`, `.env.example`'dan üretilen rastgele `AUTH_SECRET` ve `SEED_PASSWORD` ile oluşturuldu ve koşudan sonra silindi.

**Bu koşuda çalıştırılmayanlar:** CI iş akışının diğer adımları (`typecheck`, `lint`, `pnpm audit`, `format:check`)
bu raporun parçası olarak çalıştırılmadı; `format:check` belge işi sırasında ayrıca çalıştırılır. Yük, performans ve
sızma testi hiç yapılmadı. Üretim yığını (`infra/prod`) bu testlerle sınanmaz.

## 2. Nasıl çalıştırılır

```bash
pnpm install
pnpm test                                   # shared + api (Docker gerekir)
pnpm --filter @gamejam/api test             # yalnızca API
pnpm --filter @gamejam/api exec vitest run test/teams.test.ts   # tek dosya

# Uçtan uca: .env, çalışan PostgreSQL ve Mailpit gerekir
cp .env.example .env                        # AUTH_SECRET ve SEED_PASSWORD doldurulur
pnpm dev:services
pnpm db:migrate && pnpm db:seed
pnpm build
pnpm --filter @gamejam/web e2e
```

- API testleri her koşuda tek bir `postgres:18-alpine` kapsayıcısı açar (Testcontainers), migration'ları bir kez uygular
  ve **her test dosyası için bu şablonun ayrı bir kopyasını** (`create database ... template gamejam_template`) alır.
  Dosyalar bu yüzden birbirinin verisini görmez; en fazla 4 dosya paralel çalışır (`maxWorkers: 4`). Test zaman aşımı 30
  sn, kurulum zaman aşımı 60 sn.
- Testler sahte veritabanı kullanmaz: gerçek PostgreSQL, gerçek NestJS uygulaması ve gerçek HTTP istekleriyle çalışır.
  Sahte olanlar yalnızca dış bağımlılıklardır: e-posta taşıyıcısı (gönderilenleri biriktirir, istenirse hata verir) ve
  virüs tarayıcısı (sonucu test belirler); GitHub istemcisi için de yerel sahte sunucu kullanılır.
- Uçtan uca testler derlenmiş uygulamayı çalıştırır (`playwright.config.ts`: api, worker ve `next start`), `workers: 1`
  ile tek tek koşar (giriş hız sınırı paylaşılıyor). E-postadaki bağlantılar Mailpit'in HTTP arayüzünden okunur.

## 3. `packages/shared` testleri (96 test)

Şemalar ve saf iş kuralları; veritabanı gerekmez.

| Dosya                            | Test | Ne sınar                               |
| -------------------------------- | ---: | -------------------------------------- |
| `schemas/event-settings.test.ts` |   25 | Etkinlik ayarı sınırları ve kurallar   |
| `schemas/application.test.ts`    |   17 | Başvuru, taslak ve form alanı şemaları |
| `schemas/selection.test.ts`      |   10 | Seçim ölçütü ve puan şemaları          |
| `schemas/training.test.ts`       |    9 | Eğitim ve materyal şemaları            |
| `earnings.test.ts`               |    7 | Hakediş süre ve tutar hesabı           |
| `schemas/team.test.ts`           |    7 | Takım ve kadro şemaları                |
| `schemas/schemas.test.ts`        |    6 | Ortak şema kuralları                   |
| `statuses.test.ts`               |    6 | Durum sabitleri ve geçişleri           |
| `attendance.test.ts`             |    5 | Devam oranı ve geç kalma hesabı        |
| `schemas/jam.test.ts`            |    4 | Jam takvimi ve oyun şemaları           |

## 4. `apps/api` testleri (526 test)

Dosyalar modüle göre gruplanmıştır. Test adlarında geçen "kabul testi NN" numaraları proje yönergesindeki numaralı kabul
senaryolarına gönderme yapar (bkz. bölüm 7).

### 4.1 Kimlik, erişim ve altyapı

| Dosya                    | Test | Ne sınar                                                                                                                                              |
| ------------------------ | ---: | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth.test.ts`           |   11 | Giriş, oturum iptali, `Origin` ile CSRF koruması, çerez nitelikleri                                                                                   |
| `one-time-links.test.ts` |   15 | Tek kullanımlık bağlantılar (etkinleştirme, parola yenileme, başvurucu girişi): yeniden kullanılamaz, süresi dolar                                    |
| `access-rules.test.ts`   |    8 | **Bütün uçların** kime açık olduğunu bildirmesi (herkese açık uçlar bilinen listedir), oturumsuz isteğin kapalı uca girememesi, hata gövdesi biçimi   |
| `event-access.test.ts`   |   13 | Etkinlik rolleri: başka etkinliğin yetkilisi giremez, ekip yönetimi, arşivlenmiş etkinlik                                                             |
| `database-rules.test.ts` |    8 | Veritabanı kuralları uygulama kodundan bağımsız: değişmez tablolar, mükerrer başvuru, kontenjan, başka etkinliğe bağlanamama, onaylı hakediş koruması |
| `mail.test.ts`           |   10 | E-posta kuyruğu: gönderim hatası işi bozmaz, yeniden deneme, şablon ve bağlantı biçimi                                                                |
| `smtp.test.ts`           |    5 | SMTP hatalarının geçici / kalıcı / belirsiz olarak sınıflandırılması                                                                                  |

### 4.2 Etkinlik ve başvuru

| Dosya                         | Test | Ne sınar                                                                                                                                         |
| ----------------------------- | ---: | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `events.test.ts`              |   55 | Etkinlik yaşam döngüsü, tema sürümleri, takvim, kontenjan, kurallar, SSS ve sponsor, önceki etkinlikten kopyalama, arşiv, eşzamanlı yazma sırası |
| `application-rules.test.ts`   |   11 | Ek soru yanıtları, e-posta alan adı kuralı, form sürümü değişince taslak, başvuru penceresi                                                      |
| `applications.test.ts`        |   35 | Başvurucu girişi, taslak ve gönderim, mükerrer başvuru, son tarih, sonuç görünürlüğü, geri çekme, form sürümü                                    |
| `applications-review.test.ts` |   26 | Organizatör incelemesi: liste, doğrulama, "uygun değil", belge yeniden yükleme talebi, form oluşturucu, arşiv yarışı                             |
| `files.test.ts`               |   13 | Yükleme ve tarama, zararlı içeriğin reddi ve silinmesi, başkasının transkriptine erişimin engellenmesi                                           |
| `file-scanner.test.ts`        |    8 | ClamAV istemcisi (sahte sunucuyla), dosya adı temizliği                                                                                          |

### 4.3 Seçim ve kabul

| Dosya                                  | Test | Ne sınar                                                                                                                   |
| -------------------------------------- | ---: | -------------------------------------------------------------------------------------------------------------------------- |
| `selection-criteria.test.ts`           |   20 | Ölçüt setleri: sürümlü, ağırlık toplamı 100, kilitli set değişmez, yeni sürüm eski puanları sıralamadan çıkarır            |
| `selection-assignments.test.ts`        |   41 | Değerlendirici ataması (otomatik/elle), puanlama, bağımsızlık (kendi puanını göndermeden başkasınınkini görememe), çekilme |
| `selection-lists.test.ts`              |   34 | Asil/yedek listesi oluşturma, elle değişiklik, kesinleştirme, CSV dışa aktarma                                             |
| `selection-github.test.ts`             |   21 | GitHub profil özeti: çalışırken, kesinti/kota/yavaşlıkta, jeton                                                            |
| `selection-previous-rejection.test.ts` |   15 | Önceki etkinlikte reddedilmiş adaya puan kuralı                                                                            |
| `selection-unit.test.ts`               |   19 | Puan hesabı, sıralama, CSV, devre kesici (veritabanı gerekmez)                                                             |
| `admission.test.ts`                    |   24 | Sonuç açıklama, kontenjan aşılmaz, davet e-postası, yanıt süresi, yedek kesimi, ayrılma                                    |

### 4.4 Eğitim, yoklama ve hakediş

| Dosya                | Test | Ne sınar                                                                                                                         |
| -------------------- | ---: | -------------------------------------------------------------------------------------------------------------------------------- |
| `training.test.ts`   |   13 | Eğitim ekleme, program değişikliği e-postası, materyal, soru–cevap, değerlendirme                                                |
| `attendance.test.ts` |   17 | QR jetonu, mükerrer yoklama, geç kalma kuralı, yetki, elle yoklama, devam oranı                                                  |
| `earnings.test.ts`   |   15 | Tarife önceliği, onaylı hakedişin değişmezliği, düzeltme, ödeme, eğitmenin yalnızca kendi hakedişini görmesi, eşzamanlı istekler |

### 4.5 Takım, jam ve oyun

| Dosya                       | Test | Ne sınar                                                                                                                                 |
| --------------------------- | ---: | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `team-distribution.test.ts` |   10 | Takım dağıtım algoritması ve kadro özeti (veritabanı gerekmez)                                                                           |
| `teams.test.ts`             |   23 | Yetersiz kadroda tutarsız takım üretilmez, önizleme/onay, kadro değişince onay reddi, gerekçeli taşıma, takım profili                    |
| `creative-inputs.test.ts`   |   14 | Yaratıcı girdi türleri (kavram, renk, cümle), katılımcının girdileri ve kimlerin görebildiği                                             |
| `jam.test.ts`               |   32 | Jam takvimi ve süre uzatma, teslim süresi, yalnızca etkin üyenin yazması, oyun kaydı ve sürümler, yayın onayı, herkese açık oyun sayfası |
| `game-archive.test.ts`      |   10 | HTML5 oyun zip'i: zip-slip, mutlak yol, sembolik bağ, ZIP64, boyut ve oran sınırları, dosyaları açma                                     |

## 5. Uçtan uca testler (8 test, hepsi geçti)

Dosyalar `apps/web/e2e` altındadır. Her test; konsolda CSP ihlali ya da yakalanmamış hata çıkarsa düşer (`support.ts`
içindeki otomatik izleyici). Erişilebilirlik taraması, `@axe-core/playwright` ile **açık ve koyu temada**, WCAG 2.0, 2.1
ve 2.2 A/AA kural etiketleriyle yapılır.

| #   | Test                                                                                        | Süre   |
| --- | ------------------------------------------------------------------------------------------- | ------ |
| 1   | Ana sayfadan bağlantıyla geçilince etkinliğin teması uygulanır; tam yüklemede de aynı kalır | 1,8 sn |
| 2   | Davet edilen kişi hesabını açar, girer, çıkar; bağlantı ikinci kez çalışmaz                 | 8,6 sn |
| 3   | Parolasını unutan kişi yenisini belirler ve öteki cihazdaki oturumu kapanır                 | 6,9 sn |
| 4   | Yanlış parola hangi alanın hatalı olduğunu söylemez; eksik bağlantı açıklanır               | 3,7 sn |
| 5   | Cevap bozuk gelirse form kilitli kalmaz, yeniden denenebilir                                | 0,7 sn |
| 6   | Cevap okunurken koparsa form kilitli kalmaz, yeniden denenebilir                            | 0,8 sn |
| 7   | Uzun e-posta adresi telefonda sayfayı genişletmez                                           | 0,6 sn |
| 8   | Herkese açık ana sayfa yayındaki etkinliği gösterir ve sıkı CSP ile gelir                   | 2,5 sn |

Testler yönetici hesabıyla (`yonetici@ornek.test`, parolası `SEED_PASSWORD`) API'den yeni kişi açar; e-postadaki bağlantıyı
Mailpit'ten okur. Koşu sırasında sunucu günlüğünde bir `User not found` uyarısı görüldü: 4. testin bilerek yanlış
girdiği, var olmayan hesap denemesidir.

## 6. Sürekli tümleştirme (CI)

`.github/workflows/ci.yml`, tek iş (`kontrol`) olarak şu adımları sırayla çalıştırır: kilit dosyasıyla kurulum
(`--frozen-lockfile`), `format:check`, `typecheck`, `lint`, `test`, `build`, uçtan uca testler (kendi geçici `.env`'iyle,
`dev:services`, `db:migrate`, `db:seed` sonrası), son olarak `pnpm audit --prod --audit-level high`. Bir adım düşerse
sonrakiler çalışmaz. CI'ın GitHub üzerindeki geçmiş koşuları bu rapor için incelenmedi.

## 7. Kapsam boşlukları ve dikkat edilecekler

- **Web arayüzü için birim ya da bileşen testi yoktur.** Bölüm 5'teki ilk sekiz tarayıcı testine sonraki
  çalıştırmalarda panel testleri eklendi. Başvuru inceleme, seçim, takım, yoklama, hakediş ve oyun yükleme
  ekranları için tarayıcı testleri hâlâ eksik.
- **Menüde görünme yetki değildir ve test edilmez.** `apps/web/lib/event-nav.ts` yalnızca kullanıcıya gösterilen menüyü
  belirler; gerçek yetki API'dedir (bkz. `docs/yetki-matrisi.md`). Hangi rolün hangi menüyü gördüğünü sınayan test yok.
- **Gerçek ClamAV, gerçek SMTP ve gerçek GitHub ile test yok.** Üçü de testlerde sahte sunucu ya da sahte nesneyle
  değiştirilir. Bu yüzden üretimde `STARTTLS` zorunluluğu ile Mailpit'in
  uyuşmaması testlerle yakalanmadı (elle denenerek bulundu, `SMTP_REQUIRE_TLS` ile düzeltildi): SMTP testi hata
  **sınıflandırmasını** sınar, bir Mailpit'e gerçek bağlantıyı değil.
- **15 Aralık koşusundaki "Kabul testi NN" numaraları:** test adlarında şu numaralar geçer: 01, 02, 04, 05, 06, 07, 08, 09, 10, 12, 13, 15, 16,
  17, 18, 19, 20, 23 (21 numara yalnızca kod yorumlarında). 03, 11, 14 ve 22 numaralı kabul senaryolarının adı bu testlerde
  geçmez. Numaraların kaynağı olan proje yönergesi bu depoda bulunmadığı için bu senaryoların başka adlarla sınanıp
  sınanmadığı buradan doğrulanamaz.
- **Eşzamanlılık:** kilitlenme ve yarış koşullarını sınayan testler vardır (ör. `earnings.test.ts` "eşzamanlı istekler",
  `events.test.ts` "aynı etkinlikteki yazmalar sıraya girer", `applications-review.test.ts` "arşiv yarışı"); ancak bunlar
  tek bir veritabanı sunucusunda, küçük sayıda istekle sınanır. Yük altındaki ölçüm raporun başındadır (`pnpm perf`).
- **Zamanlama:** iki dosyada (`creative-inputs.test.ts`, `jam.test.ts`) gerçek bekleme çağrısı (`sleep`) vardır. Yavaş bir
  makinede zamanlama kaynaklı düşme olup olmayacağı denenmedi; bu koşuda hiçbir test düşmedi.
