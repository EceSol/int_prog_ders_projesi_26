# Kurulum ve yayın

Bu belge uygulamanın tek bir sunucuda **Docker Compose** ile nasıl yayına alınacağını anlatır. Dağıtım dosyaları
`infra/prod` altındadır:

| Dosya                     | Ne yapar                                                                                                  |
| ------------------------- | --------------------------------------------------------------------------------------------------------- |
| `infra/prod/compose.yaml` | Bütün servisler (Caddy, PostgreSQL, migrate, api, worker, web, Mailpit, isteğe bağlı ClamAV, tünel, seed) |
| `infra/prod/Caddyfile`    | Ters vekil ve TLS ayarı                                                                                   |
| `infra/prod/env.example`  | `.env` şablonu (yalnızca değişken adları ve açıklamalar, değer yok)                                       |
| `Dockerfile` (kök)        | api, worker ve web için tek imaj (`node:24-slim`, `node` kullanıcısı)                                     |

> Bu belgedeki komutlar `compose.yaml` ve `env.example` dosyalarına dayanır. Üretim yığını bu belge yazılırken sıfırdan
> kurulmadı; yalnızca `docker compose config` ile yapılandırmanın geçerli olduğu ve profillerin beklenen servisleri
> açtığı doğrulandı. Yedek alma ve geri yükleme betikleri ayrı bir Docker projesinde denendi (bölüm 7).

## 1. Gereksinimler

- Docker Engine ve Docker Compose v2 (`docker compose` komutu).
- İmajı derlemek için yeterli bellek: `Dockerfile` yorumuna göre derleme paketleri sırayla yapar çünkü 2 GB RAM'li
  sunucuda iki derleme aynı anda belleği doldurur.
- ClamAV açılacaksa **1 GB'tan fazla ek bellek** (`compose.yaml` yorumu).
- Alan adı modu için: alan adı, DNS'te sunucuya işaret eden `A` kaydı, dışarıya açık 80 ve 443 portları.
- Tünel modu için: yalnızca sunucudan internete çıkış (alan adı ve açık port gerekmez).

## 2. Ayar dosyası: `.env`

`infra/prod/` klasöründe `env.example` dosyasını `.env` olarak kopyalayın ve doldurun. `.env` repoya girmez
(`.gitignore`). Gizli değerleri rastgele üretmek için dosyadaki öneri: `openssl rand -hex 32`.

| Değişken            |  Zorunlu  | Açıklama                                                                                                                                          |
| ------------------- | :-------: | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DOMAIN`            |   evet    | Sitenin adresi, `https://` olmadan. Çerezler ve e-posta bağlantıları bunu kullanır; uygulamanın `APP_URL` değeri `https://<DOMAIN>` olur          |
| `SITE_ADDRESS`      |   hayır   | Boş bırakılırsa `DOMAIN` kullanılır (alan adı modu). Tünel modunda `:80` yazılır                                                                  |
| `COMPOSE_PROFILES`  |   hayır   | Hangi isteğe bağlı servislerin açılacağı. Tünel modunda `tunnel`; ClamAV için `scan` (virgülle birleştirilir)                                     |
| `POSTGRES_PASSWORD` |   evet    | Veritabanı parolası, yalnızca Docker ağı içinde kullanılır. Tanımsızsa compose başlamaz                                                           |
| `AUTH_SECRET`       |   evet    | Oturum imzalama anahtarı, **en az 32 karakter**. Değişirse herkesin oturumu kapanır (yoklama QR anahtarı da bundan türetildiği için o da değişir) |
| `SEED_PASSWORD`     | seed için | Örnek hesapların parolası, en az 12 karakter. Yalnızca `seed` ve `seed-demo` kullanır                                                             |
| `GITHUB_TOKEN`      |   hayır   | Adayların GitHub profil özetinde istek sınırını yükseltir                                                                                         |

### Uygulamaya compose'un verdiği (sabit) ayarlar

Aşağıdakiler `compose.yaml` içinde `x-app-env` bloğunda tanımlıdır; `.env` ile değişmez, değiştirmek için compose
dosyası düzenlenir:

| Değişken                      | Değer / kaynak                                                            |
| ----------------------------- | ------------------------------------------------------------------------- |
| `NODE_ENV`                    | `production`                                                              |
| `PORT`                        | `3001` (api)                                                              |
| `APP_URL`                     | `https://` + `DOMAIN`                                                     |
| `DATABASE_URL`                | `postgres` servisine, `POSTGRES_PASSWORD` ile                             |
| `AUTH_SECRET`, `GITHUB_TOKEN` | `.env`'den                                                                |
| `TRUST_PROXY`                 | `uniquelocal` (Docker ağındaki Caddy'nin `X-Forwarded-For`'una güvenilir) |
| `SMTP_HOST`, `SMTP_PORT`      | `mailpit`, `1025`: e-postalar gerçek bir SMTP sunucusuna **gitmez**       |
| `MAIL_FROM`                   | `Game Jam <no-reply@<DOMAIN>>`                                            |
| `STORAGE_DIR`                 | `/data/storage` (`storage` hacmi)                                         |
| `CLAMAV_HOST`, `CLAMAV_PORT`  | `clamav`, `3310`                                                          |
| `LOG_LEVEL`                   | `info`                                                                    |

Uygulamanın tanıdığı ama compose'un **geçirmediği** değişkenler de vardır: `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`,
`GITHUB_API_URL`, `RETENTION_DAYS` (varsayılan 365), `CLAMAV_MAX_SIGNATURE_AGE_HOURS` (varsayılan 48). Bunlar yalnızca `x-app-env` bloğuna eklenirse etkili
olur (`apps/api/src/config/env.ts`).

## 3. İki yayın modu

|            | **Alan adı modu**                                                                                     | **Tünel modu** (Cloudflare Quick Tunnel)                             |
| ---------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Gerekenler | Alan adı, DNS `A` kaydı, açık 80/443                                                                  | Yalnızca internet çıkışı                                             |
| `.env`     | `DOMAIN=<alan adı>`; `SITE_ADDRESS` ve `COMPOSE_PROFILES` boş                                         | `SITE_ADDRESS=:80`, `COMPOSE_PROFILES=tunnel`, `DOMAIN` tünel adresi |
| TLS        | Caddy, Let's Encrypt sertifikasını kendisi alır ve yeniler (sertifikalar `caddy-data` hacminde durur) | Cloudflare verir; Caddy içeride düz HTTP konuşur                     |
| Adres      | Kalıcı                                                                                                | **Rastgele ve geçici**: tünel yeniden başlarsa değişir               |
| Uygunluk   | Kalıcı yayın                                                                                          | Gösterim, deneme                                                     |

### Tünel modunda adres değişimi

Tünel adresi (`....trycloudflare.com`) tünel servisi her yeniden başladığında değişir. Adres değişince:

1. `DOMAIN`, eski adres olarak kaldığı sürece `APP_URL` yeni adresle uyuşmaz. Bütün yazma isteklerinde `Origin` denetimi
   (CSRF koruması) başarısız olur: giriş yapılamaz, form gönderilemez. Okuma çalışır.
2. Yeni adres: `docker compose logs tunnel | grep trycloudflare`
3. `.env` içindeki `DOMAIN` değerini yeni adresle (başında `https://` olmadan) güncelleyin ve `docker compose up -d` ile
   yeniden başlatın; compose `api`, `worker` ve `caddy` kapsayıcılarını yeni değerle yeniden oluşturur.
4. Daha önce gönderilmiş e-postalardaki bağlantılar eski adresi taşır; geçersizdir.

> **Tünel modunda ClamAV'yi açmak.** `docker compose --profile scan up -d` komutundaki `--profile` bayrağı
> `COMPOSE_PROFILES` ortam değişkenini **geçersiz kılar**: yalnızca `scan` profili etkin sayılır ve `tunnel` profili
> dışarıda kalır (bu kombinasyon `docker compose config --services` ile denendi). Tünel kullanıyorsanız profilleri `.env`
> içinde birlikte verin: `COMPOSE_PROFILES=tunnel,scan`, ardından düz `docker compose up -d` çalıştırın.

Tünel modunda da `compose.yaml` Caddy'nin 80 portunu sunucuda yayımlar; sunucuya doğrudan IP ile HTTP isteği atılabilir.
İstekler yine `Origin` denetimine takılır ve oturum çerezi `Secure` olduğu için düz HTTP'de kurulmaz, ama gereksiz
açıklığı kapatmak için güvenlik duvarında 80'i kapatmanız önerilir (öneri; depoda yok).

## 4. İlk kurulum

`infra/prod/` klasöründe:

```bash
# 1) Ayar dosyası
cp env.example .env          # sonra .env içindeki değerleri doldurun

# 2) İmajı derle ve her şeyi arka planda başlat
docker compose build
docker compose up -d
```

`docker compose up -d` şu sırayla ilerler (`depends_on` ile tanımlı): PostgreSQL sağlıklı olur → **`migrate`** bir kez
çalışıp biter (`node apps/api/dist/db/migrate.js`, `restart: 'no'`) → `api` ve `worker` yalnızca migrate başarıyla bittiyse
başlar → `web` api'ye bağlıdır → `caddy` hem web'e hem api'ye bağlıdır. Migrate başarısız olursa api ve worker başlamaz;
nedeni `docker compose logs migrate` ile görülür. `api`, `worker` ve `web` aynı `gamejam-app` imajını kullanır ve
`pull_policy: never` olduğundan **imaj yerelde derlenmiş olmalıdır** (`docker compose build`).

### 4.1 Örnek hesaplar: `seed` ve `seed-demo`

Veritabanı boşken **kullanıcı yoktur** ve yönetici hesabı yoktur. İlk yöneticiyi ve örnek etkinliği `seed` oluşturur:

```bash
docker compose --profile seed run --rm seed
```

- `seed`, veritabanında **herhangi bir kullanıcı varsa hiçbir şey yapmaz**, bu yüzden tekrar çalıştırmak zarar vermez.
- Oluşturduğu hesaplar uydurmadır (`*@ornek.test`): bir sistem yöneticisi, bir organizatör, bir eğitmen, bir yardımcı, bir
  jüri; hepsinin parolası `.env`'deki `SEED_PASSWORD`. Ayrıca örnek etkinlik (`ornek-game-jam`), fakülte ve bölümler,
  kontenjanlar, aşamalar ve başvuru formu kurulur.
- Bu adresler `ornek.test` alan adındadır: **gerçek bir posta kutusu değildir**, parola sıfırlama e-postası ulaşamaz.
- Web arayüzünde **kullanıcı oluşturma, hesap pasifleştirme ve etkinlik rolü (organizatör, eğitmen, jüri...) verme ekranı yoktur**;
  bu işlemler yalnızca API'dedir (`POST /api/admin/users`, `PATCH /api/admin/users/:userId/active`,
  `POST /api/events/:eventId/staff`). Yönetici oturumuyla, `Origin` başlığı site adresine eşit olacak biçimde doğrudan çağrılır;
  Swagger arayüzü üretimde kapalıdır. Yeni bir kişiye hesap açılınca etkinleştirme e-postası gider (bkz. bölüm 8).

Gösterim için iki demo öğrenci hesabı gerekirse (önce `seed` çalışmış olmalı):

```bash
docker compose --profile seed-demo run --rm seed-demo
```

- Başvurmamış bir öğrenci ve daveti onaylamış bir katılımcı oluşturur (`*@ogr.ornek.test`, parola yine `SEED_PASSWORD`).
  Var olan hesabı atlar, tekrar çalıştırılabilir.
- Katılımcının transkript kaydı **sahte**tir (diskte içeriği yoktur); transkript indirme denenirse dosya bulunamaz.

> **Üretimde dikkat:** örnek hesapların hepsi aynı `SEED_PASSWORD`'ü paylaşır. Gerçek kullanıcılar eklendikten sonra örnek
> hesapları API ile pasifleştirin (`PATCH /api/admin/users/:userId/active`; pasifleşen hesabın oturumları kapanır). Web
> arayüzünde parola değiştirme ekranı da yoktur (API'de `POST /api/auth/change-password` ucu açıktır, arayüzü yoktur); bu
> yüzden seed parolasını güçlü seçin ve `.env`'de gizli tutun.

### 4.2 Kontrol

```bash
docker compose ps                       # servisler çalışıyor mu (migrate "Exited (0)" olmalı)
docker compose logs -f api worker       # günlükler
curl -s https://<DOMAIN>/api/health     # sağlık: veritabanına select 1 atar
```

Tarayıcıda `https://<DOMAIN>` açılır; `/giris` ekranından seed ile oluşan yönetici hesabıyla girilir.

## 5. Güncelleme

```bash
cd <depo>            # kodu çek
git pull
cd infra/prod
docker compose build            # yeni imajı derle
docker compose up -d            # değişen servisleri yeniden oluştur
```

- Veritabanı değişiklikleri (migration) imajla birlikte gelir. Compose, `api` ve `worker`'ı migrate başarıyla bitmeden
  başlatmaz. Migrate başarısız olursa eski sürüm çalışmaya devam eder, yeni sürüm başlamaz; `docker compose logs migrate`
  ile bakılır.
- Migration'lar yalnızca ileri yöndedir (`apps/api/drizzle/*.sql`); **geri alma betiği yoktur.** Güncellemeden önce yedek
  alın (bölüm 7).
- Güncelleme sırasında kısa bir kesinti olur (api/web yeniden oluşturulurken).
- `AUTH_SECRET` değiştirilmeden kalmalıdır; değişirse tüm oturumlar kapanır.

## 6. ClamAV (virüs taraması) açmak

Varsayılan yığında ClamAV **kapalıdır** (`scan` profili). Kapalıyken yüklenen hiçbir dosya `clean` olmaz: transkriptler,
tema ve takım görselleri ve oyun zip'leri **karantinada bekler**, indirilemez ve oyunlar açılmaz. Açılınca karantinadaki
dosyalar taranıp ilerler (yeniden deneme ve saatlik süpürme işleri bunu yapar).

```bash
# alan adı modunda
docker compose --profile scan up -d

# tünel modunda: .env içinde COMPOSE_PROFILES=tunnel,scan yazın, sonra
docker compose up -d
```

- `clamav` servisi `clamav/clamav:stable` imajıdır, imzaları `clamav-data` hacminde tutar; ilk açılışta imza indirdiği için
  hazır olması birkaç dakika sürebilir (`docker compose logs clamav`).
- Uygulama virüs imzaları 48 saatten (`CLAMAV_MAX_SIGNATURE_AGE_HOURS`) eskiyse dosyaları **temiz saymaz**; bu yüzden
  tarayıcının imzaları güncel tutabilmesi (dışarıya çıkış) gerekir.
- Durumu görmek: `docker compose logs worker` (tarama işleri), `docker compose ps`.

## 7. Yedekleme ve geri yükleme

İki şeyin yedeği alınır: **veritabanı** (başvurular, hesaplar, denetim kaydı, iş kuyruğu) ve **`storage` hacmi**
(transkript, görsel, oyun dosyaları). Betikler `infra/prod` klasöründedir.

```bash
cd ~/gamejam/infra/prod
./yedekle.sh                                   # ~/gamejam-yedek/yedek-<zaman>/ oluşur, site açık kalır
SAKLA=14 ./yedekle.sh /mnt/yedek               # başka klasör, son 14 yedek (varsayılan 7)
./geri-yukle.sh ~/gamejam-yedek/yedek-<zaman>  # onay ister, site kısa süre kapanır
```

Her gece 03.00'te kendiliğinden çalışması için `crontab -e` ile şu satır eklenir. Betik zamanlamayı kendisi kurmaz.

```
0 3 * * * $HOME/gamejam/infra/prod/yedekle.sh >> $HOME/gamejam-yedek.log 2>&1
```

- Önce veritabanı, sonra dosyalar kopyalanır. Arada yüklenen bir dosya yedekte fazladan durabilir, veritabanında kaydı
  olan dosya eksik kalmaz.
- Yedek okunabildiği denetlendikten sonra yerine konur, yanına SHA-256 özeti yazılır. Özeti tutmayan yedek geri yüklenmez.
- Geri yükleme yedeği önce ayrı bir veritabanına açar. Hata olursa çalışan veritabanına dokunulmaz. Eski veritabanı
  silinmez, `gamejam_onceki_<zaman>` adıyla durur; betik silme komutunu sonunda yazar.
- Geri yüklenen dosyalar var olanların yanına eklenir. Yedekten sonra yüklenmiş dosyalar diskte kalır, kaydı olmadığı için
  uygulamada görünmez.
- Yedek klasörü kişisel veri içerir ve yalnızca sahibine açılır. **Bir kopyasını sunucunun dışında saklayın:** sunucu ya da
  disk kaybında hem uygulama hem yedek gider. Yedek ayrıca şifrelenmez.
- Prova 27 Aralık 2026'da örnek veriyle yapıldı: kayıtlar ve bir dosya bozuldu, geri yükleme yaklaşık 10 saniyede ikisini de
  geri getirdi, API sağlık denetimi geçti. Süre veri büyüdükçe artar.

## 8. E-posta: üretimde bilinmesi gerekenler

`compose.yaml` SMTP sunucusunu `mailpit:1025` olarak **sabitler**; yapılandırılabilir bir SMTP ayarı yoktur.

- Mailpit gerçek bir posta sunucusu değil, sahte bir e-posta kutusudur. Uygulama e-postayı oraya bırakırsa mesaj dışarı
  gitmez; arayüzü (8025 portu) yalnızca sunucunun `localhost` arabirimine bağlıdır. Uzaktan görmek için SSH tüneli:
  `ssh -L 8025:localhost:8025 <kullanıcı>@<sunucu>`, sonra tarayıcıda `http://localhost:8025`.
- Etkinleştirme, parola sıfırlama ve başvurucu giriş bağlantıları e-postayla gider; yani **gerçek kullanıcılar bu
  e-postaları almaz**. Kullanıcıya bağlantıyı Mailpit'ten bulup iletmek gerekir.
- **STARTTLS ayarı.** Üretimde (`NODE_ENV=production`) uygulama SMTP bağlantısında varsayılan olarak `STARTTLS` ister
  (`apps/api/src/modules/mail/mail.transport.ts`). Mailpit v1.28 `STARTTLS` desteklemez ve bu birleşimde bağlantı
  `502 5.5.1 Command not implemented` ile reddedilir. Bu yüzden compose dosyası Mailpit için `SMTP_REQUIRE_TLS: 'false'` verir;
  bağlantı aynı Docker ağında kalır, makineden çıkmaz. Gerçek bir SMTP sunucusuna geçerken bu satırı kaldır. Gönderim durumu
  veritabanındaki `email_deliveries` tablosunun `status` ve `last_error` sütunlarında ve `docker compose logs worker`
  çıktısında görülür (etkinliğin e-postaları panelde E-postalar ekranında da görünür; hesap e-postaları yalnızca buradadır).
- Gerçek e-posta için compose dosyasına SMTP ayarlarının (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`,
  `SMTP_PASSWORD`, `MAIL_FROM`) ortam değişkeniyle verilmesi ve Mailpit'in kullanımdan çıkarılması gerekir; bu değişiklik
  depoda yoktur.

## 9. Sık işlemler

| İş                          | Komut (`infra/prod` içinde)                                                            |
| --------------------------- | -------------------------------------------------------------------------------------- |
| Durumu gör                  | `docker compose ps`                                                                    |
| Günlük izle                 | `docker compose logs -f api worker web caddy`                                          |
| Bir servisi yeniden başlat  | `docker compose restart api`                                                           |
| Tünel adresini öğren        | `docker compose logs tunnel \| grep trycloudflare`                                     |
| Hepsini durdur (veri kalır) | `docker compose down`                                                                  |
| **Hepsini ve veriyi sil**   | `docker compose down -v` (**geri alınamaz**: veritabanı, dosyalar, sertifikalar gider) |

## 10. Yayın öncesi kontrol listesi

- [ ] `.env` dolduruldu; `AUTH_SECRET` ve `POSTGRES_PASSWORD` rastgele ve benzersiz; `.env` hiçbir yere kopyalanmadı.
- [ ] Alan adı modunda DNS sunucuya işaret ediyor; 80 ve 443 açık; ilk açılışta sertifika alındı.
- [ ] `docker compose ps`: `migrate` `Exited (0)`, diğerleri `Up`; `GET /api/health` 200 dönüyor.
- [ ] `seed` çalıştırıldı; örnek hesapların parolası değiştirildi ya da hesaplar pasifleştirildi.
- [ ] ClamAV açıldı (ya da dosya yüklemelerinin çalışmayacağı bilinerek karar verildi).
- [ ] E-posta durumu bilindi (bölüm 8): gerçek SMTP yoksa bağlantılar elle iletilecek.
- [ ] Yedekleme planı kuruldu ve geri yükleme bir kez denendi.
- [ ] Sunucu güvenlik duvarında yalnızca 80/443 (ve yönetim için SSH) açık.
