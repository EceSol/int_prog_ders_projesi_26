# Oyun Geliştirme Kampı ve Game Jam Yönetim Platformu

Balıkesir Üniversitesi'ndeki oyun geliştirme kampı ve Game Jam etkinliklerinin başvurudan arşive kadar bütün sürecini
yöneten web uygulaması. İleri İnternet Programlama dersi dönem projesi.

## Neler yapıyor

Bir etkinliğin yaşam döngüsü uçtan uca uygulanmıştır:

1. **Etkinlik kurulumu:** takvim, kontenjan, kurallar, tema, SSS ve sponsorlar; önceki etkinlikten kopyalama.
2. **Başvuru:** parolasız bağlantıyla giriş, özel sorulu form, taslak, transkript yükleme, son tarih denetimi.
3. **Seçim:** değerlendirici ataması, ağırlıklı ölçütlerle bağımsız puanlama, GitHub profil özeti, asil/yedek listesi, CSV.
4. **Kabul:** sonuç açıklama, davet ve yanıt süresi, yedek listesi, katılımdan ayrılma.
5. **Eğitim:** eğitim programı, eğitmen ataması, materyal, soru-cevap, geri bildirim, QR ve elle yoklama, devam özeti.
6. **Hakediş:** ücret tarifesi, onay, düzeltme, ödeme işareti, CSV dışa aktarma.
7. **Jam:** zamanlı yarışma teması, yaratıcı girdilerle takım dağıtımı, takım çalışma alanı, süre uzatma, oyun teslimi, HTML5 oyunun yalıtılmış
   oynatılması, herkese açık oyun galerisi.
8. **Değerlendirme ve ödüller.** Organizatör oyunlara jüri atar, sıralamayı izler ve kazananları açıklar.
   Jüri üyeleri kesin oyun sürümünü etkin ölçütlerle puanlar. Tam oturum açmış kullanıcılar kategoride bir oy kullanabilir.
9. **Arşiv:** etkinliğin salt okunur hale getirilmesi; her önemli işlem için değiştirilemez denetim kaydı.
10. **Raporlar:** etkinlik istatistikleri, CSV ve PDF, yıllar arası etkinlik karşılaştırması.
11. **Etkinlik kaynakları** bütçe, envanter, takım tahsisleri, ikram ve organizatör görev dağılımını kapsar.
12. **Medya ve sosyal paylaşım.** Etkinlik akışı, fotoğraf ve video bağlantıları, etiketler, beğeniler, yorumlar ve moderasyon.

### Paylaşımlar

- **Etkinlik → Paylaşımlar** sekmesinde gönderi açılır ve akış albüm, gün veya takıma göre süzülür. Bir gönderiye
  en fazla altı fotoğraf ya da bir YouTube veya Vimeo bağlantısı eklenir. Fotoğraflar taranır ve konum bilgisi
  taşımayan iki WebP boyutunda sunulur.
- Herkese açık gönderiler organizatör veya sistem yöneticisi onayıyla etkinlik sayfasında yayımlanır. Arşivlenmiş
  etkinliklerin yayımlanmış paylaşımları `/arsiv` sayfasında etkinlik ve yıla göre süzülür.
- Organizatör ve yönetici içerik bildirimlerini inceler, gerekçeyle gönderiyi gizler, geri açar veya bildirimi
  kapatır, uygunsuz yorumu siler. **Büyük ekran duvarı** onaylı herkese açık gönderileri sırayla gösterir ve düzenli olarak yeniler.
- Arşivde paylaşım işlemleri salt okunur. Gönderiler kalır. Gizli, onay bekleyen veya taraması
  tamamlanmamış fotoğraflar saklama süresi dolduğunda depodan kaldırılır.

### Raporlar ve istatistikler

- Organizatör ve sistem yöneticisi **Etkinlik → Raporlar** bölümünde başvuru, eğitim ve devam, hakediş, bütçe, yarışma
  ve jüri sayılarını görür. Kategori ve fakülte süzgeçleri yalnızca başvurulara uygulanır. Taslaklar ayrı sayılır.
- CSV ve PDF aynı süzgeçleri kullanır. Raporlarda toplu sayılar yer alır. Jüri sonuçları açıklandığında ödül
  sayısı görünür. Arşivde de rapor alınabilir ve her indirme denetim kaydına yazılır.
- Sistem yöneticisi **Yönetim → Raporlar** bölümünde etkinlikleri yıl, kabul, devam, takım, yayımlanan oyun
  ve eğitim maliyeti üzerinden karşılaştırır. Sonuçlar yıla göre süzülebilir ve sayfalanır.

### Yarışma teması

Organizatör **Jam ve teslim** bölümünde takvimi girdikten sonra tema başlığını, açıklamasını ve
İstanbul saatiyle açıklanma zamanını kaydeder. Katılımcıya önce geri sayım gösterilir.
Sayaç bittiğinde sayfa temayı sunucudan alır. Sunucu açıklanma anını veritabanı saatine göre denetler.
Henüz açıklanmamış temanın saati değişirse açık katılımcı ekranı bunu dakikada bir ve sekmeye geri
dönüldüğünde kontrol eder. Açıklanan temanın metni düzeltilebilir, açıklanma zamanı sabit kalır.

### Duyuru ve belge işlemleri

- **Etkinlik → Duyurular** bölümünde organizatör hedef rolleri seçer. Metin hemen yayımlanabilir veya
  İstanbul saatiyle planlanabilir. Planlı duyuruları worker her dakika denetler. E-posta ve etkinliğin herkese açık
  sayfasında gösterim ayrı seçeneklerdir. Okundu bilgisi her alıcı için ayrı saklanır.
- **Duyuru e-posta şablonu** bölümünde konu ve metin etkinliğe özel kaydedilebilir. Gönderim anında
  `{{ name }}`, `{{ eventName }}`, `{{ title }}`, `{{ body }}` ve `{{ url }}` alanları doldurulur.
  Değişkenler doldurulduktan sonra konu 200 karakteri aşarsa sonuna üç nokta eklenerek kısaltılır.
  **Varsayılana dön** yalnızca bu etkinliğin duyuru şablonunu siler.
- **Etkinlik → Belge yönetimi** bölümünde katılım, eğitmen, yardımcı eğitmen, jüri ve ödül için sürümlü şablonlar
  oluşturulur. Organizatör **Uygun kişilere belge ver** düğmesiyle dağıtımı başlatır. Sistem uygun kişileri seçer.
  Aynı işlem tekrarlandığında daha önce verilen veya iptal edilen belge çoğalmaz.
- **Panel → Belgelerim** bölümünde kişi geçerli PDF'lerini indirebilir ve iptal edilenleri geçmişte görebilir.
  Belgedeki bağlantı `/belge/[kod]` üzerinden oturumsuz doğrulama yapar. Doğrulama ekranı yalnızca adın baş
  harflerini, etkinliği, belge türünü, tarihleri ve durumu gösterir.

[Varsayımlar ve sınırlılıklar](docs/varsayimlar-ve-sinirliliklar.md)

### Jüri ve oylama nasıl denenir?

1. Örnek etkinlikte `organizator@ornek.test` ile **Değerlendirme → Ölçütler** bölümünden ağırlıkları toplamı 100 olan bir sürümü etkinleştir.
2. Kesinleşmiş, hazır bir oyun varsa **Atamalar ve sıralama** bölümünden jüri ata. Örnek veride oyun yoksa önce takımın teslim yapması gerekir.
3. `juri@ornek.test` ile **Değerlendirme → Puanlama** ekranından taslağı kaydet ve tamamladığında gönder.
4. Organizatör olarak **Ayarlar → Kurallar** bölümünde oylama aralığını belirle. **Ödüller** bölümünden halk kategorisi oluştur.
   Oy vermek için etkinliğin **Oyunlar ve sonuçlar** bağlantısına git. Yalnızca yayımlanmış oyunlar oylamaya girer.
5. Halk oylaması kapandıktan sonra kazananları kaydet. Sonuçları hemen açıkla ya da İstanbul saatine göre planla.
   Açıklama geri alınamaz ve puanlamayı kapatır.

## Teknolojiler

| Teknoloji                   | Neden                                                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **NestJS** (API)            | Alan başına modül; guard ve pipe ile her uç yetki kuralını bildirmek zorunda, doğrulama her istekte aynı yerden geçer   |
| **Next.js** (arayüz)        | Sunucuda çizilen sayfalar; istek başına nonce'lu sıkı CSP; veriyi yalnızca API'den alır                                 |
| **PostgreSQL + Drizzle**    | İlişkisel veri, transaction, kısıt ve tetikleyiciler (değişmez kayıtlar); Drizzle şemayı TypeScript'te tutup SQL üretir |
| **Better Auth**             | E-posta + parola oturumu, `HttpOnly` çerez, sunucuda iptal edilebilir oturum; parolalar argon2id ile saklanır           |
| **pg-boss**                 | İş kuyruğu aynı PostgreSQL'de durur; iş kaydı veri değişikliğiyle aynı transaction'da yazılır, ayrı bir broker gerekmez |
| **Zod** (`packages/shared`) | Aynı şema hem API'de hem arayüzde doğrulama yapar                                                                       |
| **Caddy**                   | Tek giriş noktası; Let's Encrypt ile otomatik HTTPS; `/api` isteklerini API'ye, gerisini web'e yönlendirir              |
| **Docker + Compose**        | Tüm yığın (veritabanı, API, worker, web, Caddy) tek komutla kalkar; geliştirmede yalnızca PostgreSQL ve Mailpit         |
| **Vitest, Playwright**      | API'yi gerçek PostgreSQL'e karşı sınar; arayüzü gerçek Chrome'da ve erişilebilirlik taramasıyla sınar                   |

## Yapı

```text
apps/api          NestJS. Bütün iş kuralları ve veri erişimi (main.ts: HTTP, worker.ts: arka plan işleri)
apps/web          Next.js. Ekranlar; e2e/ altında Playwright testleri
packages/shared   API ve arayüzün ortak doğrulama şemaları, roller, durumlar, sabitler
infra             docker-compose.dev.yml (geliştirme) ve prod/ (Compose, Caddyfile, env.example)
docs              Belge seti (aşağıda)
```

`apps/api/src/modules` altındaki modüller:

| Modül          | Sorumluluk                                                                                   |
| -------------- | -------------------------------------------------------------------------------------------- |
| `auth`         | Better Auth kurulumu, oturumlar, tek kullanımlık jetonlar, parola özeti                      |
| `accounts`     | Hesap etkinleştirme, parola sıfırlama, kullanıcı yönetimi (yönetici)                         |
| `events`       | Etkinlik yaşam döngüsü, takvim, ayarlar, tema, SSS, sponsor, herkese açık sayfa, arşiv, ekip |
| `applications` | Başvuru formu, başvurucu girişi, başvuru inceleme, form sürümleri                            |
| `admission`    | Sonuç açıklama, davet, kontenjan, yedek listesi, katılımdan ayrılma                          |
| `selection`    | Ölçüt setleri, değerlendirici ataması, puanlama, seçim listeleri, GitHub profil özeti        |
| `training`     | Eğitimler, eğitmen ataması, materyal, soru-cevap, geri bildirim                              |
| `attendance`   | Yoklama oturumları, QR ve elle yoklama, devam özeti                                          |
| `earnings`     | Eğitmen hakedişi, tarifeler, düzeltme, ödeme, CSV                                            |
| `teams`        | Yaratıcı girdiler, takım dağıtımı, takım çalışma alanı                                       |
| `resources`    | Bütçe, envanter, takım tahsisleri, öğünler ve organizatör görevleri                          |
| `jam`          | Jam takvimi, süre uzatma, oyun teslimi, HTML5 oyun yayını, herkese açık galeri               |
| `media`        | Paylaşım akışı, fotoğraf varyantları, etkileşim, moderasyon ve arşiv galerisinin API uçları  |
| `files`        | Yükleme, karantina, virüs tarama, indirme                                                    |
| `mail`         | E-posta kutusu (outbox), şablonlar, SMTP gönderimi                                           |
| `health`       | `GET /api/health`                                                                            |

## Geliştirme ortamı

Gerekenler: Node.js 24+, pnpm 12, Docker.

```bash
pnpm install
cp .env.example .env        # AUTH_SECRET ve SEED_PASSWORD alanlarını doldur
pnpm dev:services           # PostgreSQL ve Mailpit (sahte e-posta kutusu)
pnpm --filter @gamejam/shared build
pnpm db:migrate
pnpm db:seed                # örnek kişiler (hepsi uydurma)
pnpm dev
```

- Uygulama: <http://localhost:3000> (örnek hesap: `yonetici@ornek.test`, parola `.env` içindeki `SEED_PASSWORD`)
- API dokümanı (yalnızca geliştirmede): <http://localhost:3001/api/docs>
- Gönderilen e-postalar: <http://localhost:8025>
- `pnpm db:seed-demo` komutunu `db:seed` sonrasında çalıştır. Başvurusu açık örneğe ek olarak Alacakaranlık Game Jam yarışma aşamasında, Kıyı Game Jam ise geçen yılın arşivinde görünür. Yarışma örneğinde ekipler, eğitimler, yoklama ve biri yüklenmiş iki oyun bulunur. Gece Vardiyası takımında üç görev, iki günlük kaydı ve biri çözülmüş iki destek talebi vardır. Alacakaranlık ayrıca örnek bütçe kalemleri, envanter, tahsis, öğün ve organizatör görevleri içerir. Kıyı arşivinde iki tamamlanmış eğitim, yoklama, ödenmiş hakedişler, jüri puanları, yayımlanmış oyunlar ve ödüller bulunur. İki etkinlikte de ret, yedek ve geri çekilme örnekleri vardır. Kıyı'da reddedilen bir aday Alacakaranlık'a yeniden başvurmuştur. Oyun paketlerini komutun kendisi üretir; arşivdeki iki oyun galeriden tarayıcıda oynanır. Kıyı arşivinde komutun ürettiği fotoğraflarla iki herkese açık paylaşım, Alacakaranlık akışında etkinliğe özel bir paylaşım bulunur. Örnek kişilerin e-postaları `ornek.test` alanındadır. Komut aynı örnek etkinlikler için ikinci kez kayıt eklemez.
- Yüklenen dosyaların virüs taraması için ClamAV isteğe bağlıdır; kapalıyken yüklenen dosyalar karantinada kalır:
  `docker compose -f infra/docker-compose.dev.yml --profile scan up -d`

Sık kullanılan komutlar: `pnpm typecheck`, `pnpm lint`, `pnpm format`, `pnpm build`, `pnpm db:generate` (şema
değişince yeni migration üretir).

## Panel işlemleri

- **Takımım** etkin üyelere görev panosu, geliştirme günlüğü ve destek taleplerini açar. Görev durumu seçimle güncellenir. Günlük en yeni kayıttan başlayarak sayfalanır ve yazarı tarafından düzenlenir.
- **Destek talepleri** etkinliğin eğitmenine, yardımcısına, organizatörüne ve sistem yöneticisine açıktır. Görevli üstlendiği talebi cevaplayarak çözer. Yeni talep ve çözüm bildirimleri Duyurular ekranında görünür.
- **Jam ve teslim** organizatör ve yönetici için takımın teslim durumunu, bitmiş ve toplam görev sayısını, son günlük tarihini, çözülmemiş destek talebi sayısını ve varsa GitHub deposunu gösterir. Günlük bu ekrandan da okunabilir.
- **Ekip** etkinlik organizatörüne ve sistem yöneticisine açıktır. Ekip rolleri buradan verilir ve gerekçeyle kaldırılır. Arşivde liste salt okunur.
- **Yönetim → Kullanıcı yönetimi** sistem yöneticisine açıktır. Hesap açma, etkinleştirme e-postasını yeniden gönderme ve hesabın durumunu gerekçeyle değiştirme bu ekrandadır.
- **Hesabım** ad, telefon ve tanıtım bilgilerini düzenler. Parola değişikliğinde diğer açık oturumlar kapanır. Tek bir oturum da uzaktan kapatılabilir.
- **Ayarlar → Tema** PNG, JPEG veya WebP görsellerini kabul eder. Görsel başına 5 MB sınır vardır. Tarama tamamlanınca logo, kapak ve arka plan yeni bir tema sürümüyle yayımlanabilir. Arşivde o anki sürüm görünür.
- **Ayarlar → Sponsorlar** tema görselleriyle aynı biçim ve boyut sınırını kullanır. Temiz taranan logo etkinlik sayfasında ve arşivde sponsor adı alternatif metniyle gösterilir. Logosuz sponsorda ad gösterilir.
- **Bütçe** organizatör ve yöneticiye açıktır. Kategoriler etkinliğe göre yönetilir. Özet, maliyet CSV'si ve etkinlik raporu tutarları ortak hesaptan alır. Hakediş ve nakdi sponsor desteği kaynak kayıtlarından okunur.
- **Kaynaklar** organizatör ve yöneticiye envanter, tahsis ve öğün yönetimi sunar. Katılımcı kendi tahsisini **Takımım** ekranında, öğün zamanı ve menüsünü **Kaynaklar** ekranında görür. Görevliler de öğün programını görür.
- **Görev dağılımı** organizatör ve yöneticiye açıktır. Atanan kişi etkinliğin organizatörlerinden seçilir. Tamamlanmamış gecikmiş görevlerde “Süresi geçti” yazısı görünür.
- **Ayarlar → Kurallar** oyun ZIP sınırını belirler. Üst sınır 50 MB, daha düşük etkinlik ayarı varsa katılımcı ekranında o değer gösterilir.

## Testler

```bash
pnpm test
```

Testler sahte veritabanıyla değil, Docker'da açılan geçici bir PostgreSQL ile çalışır (Docker açık olmalı).

```bash
pnpm build
pnpm --filter @gamejam/web e2e
```

Uçtan uca testler derlenmiş uygulamayı Chrome'da açar, e-postaları Mailpit'ten okur ve belirli ekranlarda
erişilebilirlik taraması (WCAG 2.2 AA) yapar. Ayrıntılar [test raporunda](docs/test-raporu.md) yer alır.

```bash
pnpm perf
```

Performans ölçümü 5.000 başvuruluk geçici bir veritabanında okuma, eşzamanlı başvuru ve eşzamanlı teslim sürelerini
tablo olarak yazar. Yaklaşık bir dakika sürer.

## Yayına alma

`infra/prod` altındaki Compose yığını tek bir sunucuda çalışır (Caddy, PostgreSQL, API, worker, web). Alan adıyla ya da
Cloudflare geçici tüneliyle yayınlanabilir. Adım adım anlatım ve dikkat edilecekler (e-posta, ClamAV, yedekleme):
[Kurulum ve yayın](docs/kurulum-yayin.md).

## Belgeler

| Belge                                                                | İçerik                                                                            |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [Mimari](docs/mimari.md)                                             | Bileşenler, isteğin yolu, oturum ve CSP, arka plan işleri, dosya ve oyun yalıtımı |
| [ER diyagramı](docs/er-diyagrami.md)                                 | Veritabanı tabloları, ilişkiler, değişmez kayıtlar, kullanılmayan tablolar        |
| [Yetki matrisi](docs/yetki-matrisi.md)                               | Her uç için hangi rol ne yapabilir                                                |
| [Tehdit analizi](docs/tehdit-analizi.md)                             | STRIDE ile tehditler, alınan önlemler, kalan riskler                              |
| [Kurulum ve yayın](docs/kurulum-yayin.md)                            | Üretim kurulumu, güncelleme, ClamAV, yedekleme ve geri yükleme                    |
| [Test raporu](docs/test-raporu.md)                                   | Test kapsamı ve gerçek koşu sonuçları                                             |
| [Varsayımlar ve sınırlılıklar](docs/varsayimlar-ve-sinirliliklar.md) | Yapılmayanlar, varsayımlar, koddaki tutarsızlıklar                                |
| [Sürüm notları](CHANGELOG.md)                                        | Sürümlerde neyin değiştiği                                                        |

## Lisans

[Apache 2.0](LICENSE)
