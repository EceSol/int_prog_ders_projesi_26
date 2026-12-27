# Mimari

Bu belge sistemin parçalarını, aralarındaki konuşmayı ve güvenlikle ilgili tasarım kararlarını anlatır. Her iddia
depodaki koda dayanır; dosya yolları ilgili yerde verildi. Veri modeli için `docs/er-diyagrami.md`, yetkiler için
`docs/yetki-matrisi.md`, tehditler için `docs/tehdit-analizi.md` belgelerine bak.

## 1. Bileşenler

```mermaid
flowchart LR
    B["Tarayıcı"]
    CF["Cloudflare tüneli<br/>(isteğe bağlı, tünel modu)"]

    subgraph SUNUCU["Tek sunucu, Docker Compose (proje adı gamejam)"]
        CADDY["Caddy<br/>80 / 443<br/>TLS, HSTS, sıkıştırma"]
        WEB["web<br/>Next.js :3000<br/>ekranlar, CSP"]
        API["api<br/>NestJS :3001<br/>iş kuralları, yetki"]
        WORKER["worker<br/>NestJS, HTTP dinlemez<br/>kuyruk işleri"]
        PG[("PostgreSQL 18<br/>veri + pg-boss kuyruğu")]
        VOL[["storage hacmi<br/>/data/storage"]]
        MAIL["Mailpit<br/>SMTP 1025<br/>arayüz yalnızca localhost:8025"]
        CLAM["ClamAV :3310<br/>(profil: scan)"]
    end

    GH["GitHub API<br/>(adayın profil özeti)"]

    B -->|HTTPS| CADDY
    B -.->|alan adı yoksa| CF
    CF -.->|HTTP, Docker ağı içinde| CADDY
    CADDY -->|"/api/*"| API
    CADDY -->|"diğer her yol"| WEB
    WEB -->|"sunucu tarafı çağrı<br/>çerez iletilir"| API
    API --> PG
    API -->|"yükleme (karantina)<br/>oyun dosyası okuma"| VOL
    WORKER --> PG
    WORKER -->|"tarama, zip açma"| VOL
    WORKER -->|INSTREAM| CLAM
    WORKER -->|SMTP| MAIL
    WORKER -->|HTTPS| GH
```

Sade anlatım:

| Bileşen             | Ne yapar                                                                                                                                                  | Kod / ayar                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| **Caddy**           | Dışarıya açılan tek kapı. TLS sonlandırır, `/api/*` isteğini API'ye, kalanını web'e yollar. Alan adı varsa sertifikayı kendisi alır.                      | `infra/prod/Caddyfile`            |
| **web** (Next.js)   | Ekranları üretir. Veriyi yalnızca API'den alır; **yetki kararı vermez**. Her istekte CSP nonce'u üretir.                                                  | `apps/web`                        |
| **api** (NestJS)    | Bütün iş kuralları, yetki denetimi, veri erişimi. Kuyruğa iş yazar ama işi yürütmez.                                                                      | `apps/api/src/main.ts`            |
| **worker**          | API ile aynı kod tabanı, ayrı süreç: HTTP dinlemez, yalnızca pg-boss kuyruğundaki işleri yürütür (e-posta, dosya taraması, zip açma).                     | `apps/api/src/worker.ts`          |
| **PostgreSQL**      | Tek veri kaynağı. İş kuyruğu (pg-boss) de aynı veritabanında `pgboss` şemasında durur; ayrı Redis ya da RabbitMQ yok.                                     | `apps/api/src/db`, `common/queue` |
| **storage hacmi**   | Yüklenen dosyalar. API ve worker aynı hacmi bağlar. İçerik adı rastgele UUID'dir.                                                                         | `modules/files/file-storage.ts`   |
| **Mailpit**         | Üretim yığınında da SMTP sunucusu olarak yapılandırılmış (bkz. `docs/varsayimlar-ve-sinirliliklar.md`). Arayüzü yalnızca sunucunun yerel arayüzüne bağlı. | `infra/prod/compose.yaml`         |
| **ClamAV**          | Virüs taraması. Varsayılan yığında **kapalı**, `scan` profiliyle açılır.                                                                                  | `modules/files/clamav-scanner.ts` |
| **packages/shared** | API ile web'in ortak sözleşmesi: zod şemaları, roller, durum sabitleri, hata kodları. Tek yerden tanımlandığı için ikisi ayrışmaz.                        | `packages/shared`                 |

Dışarıya açık portlar: yalnızca Caddy'nin 80 ve 443'ü. Veritabanı, API, web ve ClamAV yalnızca Docker ağında
görünür; Mailpit arayüzü sunucuda yalnızca `localhost` arabirimindeki 8025 portuna bağlıdır (SSH tüneliyle bakılır).

Üç süreç (api, worker, web) tek bir Docker imajından çıkar (`Dockerfile`, `node:24-slim`, `node` kullanıcısıyla
çalışır); yalnızca başlatma komutları farklıdır. Veritabanı migration'ı da aynı imajla `migrate` servisi olarak, bir
kez çalışıp çıkar.

## 2. API'nin iç yapısı

`apps/api/src/modules` altında alan başına bir NestJS modülü var:

| Modül           | Sorumluluk                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| `auth`          | Better Auth kurulumu, oturumlar, tek kullanımlık jetonlar, parola özeti                                  |
| `accounts`      | Hesap etkinleştirme, parola sıfırlama, kullanıcı yönetimi (yönetici)                                     |
| `events`        | Etkinlik yaşam döngüsü, takvim, ayarlar, tema, SSS, sponsor, herkese açık sayfa, arşiv, personel rolleri |
| `applications`  | Başvuru formu, başvurucu girişi, başvuru inceleme, form sürümleri                                        |
| `admission`     | Seçim sonucunu yayımlama, davet, kontenjan, yedek listesi, katılımdan ayrılma                            |
| `selection`     | Ölçüt setleri, değerlendirici ataması, puanlama, seçim listeleri, GitHub profil özeti                    |
| `training`      | Eğitimler, eğitmen ataması, materyal, soru-cevap, geri bildirim                                          |
| `attendance`    | Yoklama oturumları, QR ile ve elle yoklama, devam özeti                                                  |
| `earnings`      | Eğitmen hakedişi, ücret tarifeleri, düzeltme, ödeme, CSV dışa aktarma                                    |
| `teams`         | Yaratıcı girdiler, takım dağıtımı (önizleme, onay), takım çalışma alanı                                  |
| `jam`           | Jam takvimi, süre uzatma, oyun teslimi, HTML5 oyun yayını, herkese açık oyun galerisi                    |
| `jury`          | Jüri ölçütleri, atama, puanlama, halk oylaması, ödüller                                                  |
| `communication` | Duyurular, e-posta yönetimi, hatırlatmalar, belgeler                                                     |
| `reports`       | Etkinlik istatistikleri, CSV ve PDF, yıl karşılaştırması                                                 |
| `resources`     | Bütçe, envanter, öğünler, organizatör görevleri                                                          |
| `media`         | Paylaşım akışı, fotoğraf kopyaları, moderasyon, arşiv galerisi                                           |
| `retention`     | Saklama süresi dolan kişisel verinin silinmesi                                                           |
| `files`         | Yükleme, karantina, tarama, indirme                                                                      |
| `mail`          | E-posta kutusu (outbox), şablonlar, SMTP gönderimi                                                       |
| `health`        | `GET /api/health`: veritabanına `select 1` atar                                                          |

Ortak parçalar `common/` altında: `access` (yetki kuralları ve guard'lar), `audit` (denetim kaydı), `queue`
(pg-boss), `errors` (tek biçimli hata cevabı).

**Katmanlar.** Controller isteği alır, `packages/shared` içindeki zod şemasıyla doğrular (`ZodValidationPipe`) ve servise
verir. İş kuralı ve yetkinin ince ayarı serviste, veri erişimi Drizzle sorgularında. Servisler çoğu yazma işini **tek bir
veritabanı transaction'ı** içinde yapar; denetim kaydı ve e-posta/kuyruk kaydı da aynı transaction'a girer. İş geri
alınırsa denetim kaydı ve e-posta da geri alınır, iş bitmişse ikisi de vardır.

**Hata cevabı.** Her hata aynı biçimde döner: `{ error: { code, message, requestId, fields? } }`. Beklenmeyen hatalarda
yalnızca genel bir mesaj ve `requestId` gider; SQL, dosya yolu ve yığın izi cevaba girmez, yalnızca sunucu günlüğüne yazılır
(`common/errors/error.filter.ts`). Günlüğe çerez, istek gövdesi, sorgu dizesi ve IP yazılmaz (`pino` ayarı).

## 3. Bir isteğin yolu

```mermaid
sequenceDiagram
    autonumber
    participant B as Tarayıcı
    participant C as Caddy
    participant W as web (Next.js)
    participant A as api (NestJS)
    participant D as PostgreSQL

    Note over B,W: Sayfa isteği
    B->>C: GET /panel/...
    C->>W: web:3000
    W->>W: proxy.ts: nonce üret, CSP başlığı yaz
    W->>A: sunucu tarafı çağrı (çerez + x-forwarded-for iletilir)
    A->>D: oturum + rol sorgusu
    A-->>W: veri ya da 401/403
    W-->>B: HTML (nonce'lu betikler)

    Note over B,A: Tarayıcıdan API isteği
    B->>C: POST /api/events/:id/... (çerez, Origin başlığı)
    C->>A: api:3001
    A->>A: helmet, Cache-Control no-store
    A->>A: ThrottlerGuard (dakikada 300 genel sınır)
    A->>A: OriginGuard (Origin = APP_URL değilse 403)
    A->>D: AccessGuard: oturum + durum + etkinlik rolleri
    A->>A: ZodValidationPipe
    A->>D: servis: tek transaction (iş + denetim + e-posta/iş kuyruğu)
    A-->>B: JSON ya da { error: { code, message, requestId } }
```

API'ye gelen her istek şu sırayla süzülür (`apps/api/src/app.setup.ts`, `app.module.ts`):

1. **`helmet()`** güvenlik başlıkları ve `Cache-Control: no-store`: cevaplar ara katmanlarda ya da tarayıcıda önbelleğe
   alınmaz.
2. **Gövde sınırı.** Genel JSON gövde sınırı 256 KB, giriş uçlarında (`/api/auth`) 16 KB. Dosya yükleme uçları
   `multer` ile kendi sınırını koyar (bkz. bölüm 6).
3. **Hız sınırı.** `ThrottlerGuard`: IP başına dakikada 300 istek; hesap işlemleri (`account/*`, başvurucu bağlantısı
   isteği) dakikada 5. Giriş uçlarında ayrıca Better Auth'un kendi sınırı (dakikada 10) ve e-posta başına 15 dakikada
   10 hatalı giriş kilidi var.
4. **`OriginGuard` (CSRF).** `GET`, `HEAD`, `OPTIONS` dışındaki her istekte `Origin` başlığı `APP_URL` ile birebir
   eşleşmezse 403. Aynı kontrol Better Auth uçlarına da uygulanır.
5. **`AccessGuard` (yetki).** Her uç noktanın **bir erişim kuralı bildirmesi zorunludur**: `@Public()`,
   `@ApplicantAccess()`, `@SignedIn()`, `@AdminOnly()` ya da `@EventAccess(...roller)`. Hiçbirini bildirmeyen uç 403
   verir; yani yetki unutulursa uç kapalı kalır. Oturum, hesap durumu ve etkinlik rolleri **her istekte veritabanından**
   okunur; çerez içine rol konmaz, bu yüzden hesap pasifleştirilince ya da rol alınınca etki anında olur.
6. **Doğrulama.** Gövde, sorgu ve yol parametreleri `packages/shared` içindeki zod şemasıyla doğrulanır; geçersiz
   istek 400 (`VALIDATION_FAILED`) ve alan alan hata mesajıyla döner. Şemada olmayan alanlar işlenmez.
7. **Servis.** Hesap sahibine özel kontroller (kendi kaydı, takım üyeliği, aktif katılımcılık) burada yapılır
   (`docs/yetki-matrisi.md`).

Web tarafında yetki kararı yoktur: menüde bir bölümün görünmemesi yetki değil kolaylıktır (`apps/web/lib/event-nav.ts`
bunu açıkça belirtir). Aynı uca doğrudan istek atan biri yine `AccessGuard`'a çarpar.

### Oturum ve kimlik

- Kimlik doğrulama [Better Auth](https://www.better-auth.com) ile, çerez tabanlı oturumla yapılır. Çerez adı `https`
  altında `__Host-gamejam.session_token`: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, `Domain` yok.
- Tam oturum 7 gün, başvurucu oturumu 2 saat geçerli. Oturum yenileme ve çerez önbelleği kapalı: silinen ya da
  pasifleştirilen oturum bir sonraki istekte geçersizdir.
- Parola `argon2id` ile özetlenir (19456 KiB bellek, 2 tur). Parola değişince diğer cihazlardaki oturumlar istemcinin
  isteğinden bağımsız olarak kapanır. Herkese açık kayıt (`signup`) kapalıdır; hesapları yönetici açar, kişi e-postayla
  gelen bağlantıyla parolasını belirler.
- Başvurucular parolasız, e-postayla gelen tek kullanımlık bağlantıyla girer (`applicant` kapsamlı kısa oturum). Bu
  oturum yalnızca başvuru uçlarına girebilir.
- Better Auth'un uçlarından yalnızca bir izin listesi açıktır (`sign-in/email`, `sign-in/applicant`, `sign-out`,
  `get-session`, `change-password`, `list-sessions`, `revoke-session`, `revoke-other-sessions`); diğerleri 404 döner.

## 4. Web tarafı ve CSP

`apps/web/proxy.ts` her sayfa isteğinde yeni bir `nonce` üretir ve şu `Content-Security-Policy` başlığını yazar:

| Yönerge           | Değer                               | Neden                                                                                                         |
| ----------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `default-src`     | `'self'`                            | Varsayılan: yalnızca aynı kaynak                                                                              |
| `script-src`      | `'self' 'nonce-…' 'strict-dynamic'` | Yalnızca nonce'lu betikler çalışır; satır içi enjekte edilen betik çalışmaz                                   |
| `style-src`       | `'self' 'nonce-…'`                  | Aynı mantık stil için                                                                                         |
| `img-src`         | `'self' data: blob:`                | Kendi görseller, QR kodu ve önizleme                                                                          |
| `connect-src`     | `'self'`                            | Sayfa yalnızca kendi sitesine istek atabilir                                                                  |
| `frame-src`       | `'self'`                            | Oyun iframe'i. Site sayfaları `frame-ancestors 'none'` ile geldiği için çerçevede yalnızca oyunlar açılabilir |
| `object-src`      | `'none'`                            | Eklenti yok                                                                                                   |
| `base-uri`        | `'none'`                            | `<base>` ile yol kaçırma yok                                                                                  |
| `form-action`     | `'self'`                            | Form başka siteye gönderilemez                                                                                |
| `frame-ancestors` | `'none'`                            | Site başka bir sayfaya gömülemez (clickjacking)                                                               |

Geliştirme modunda (`NODE_ENV=development`) `'unsafe-eval'` ve satır içi stil gevşetilir; üretimde yoktur.

- **Her sayfa dinamik üretilir.** `app/layout.tsx` `connection()` bekler; statik üretilen sayfaya nonce işlenemez.
- **Etkinlik teması stil dosyası olarak sunulur.** Tema satır içi `<style>` ile değil `/etkinlik/<slug>/tema.css` rotasıyla
  gelir; `style-src 'self'` buna nonce'suz izin verir ve `<Link>` ile istemci geçişinde de çalışır. Tema değerleri
  sunucuda stil dosyasına dönüştürülür (`lib/theme-stylesheet.ts`); tema, sürümlü ve değişmez olarak `theme_versions.tokens` içinde durur.
- **Statik başlıklar** (`next.config.ts`): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=(),
payment=()` (mikrofon, konum ve ödeme kapalı; kameraya yalnızca site kendisi erişebilir). `X-Powered-By` kapalı.
- `/oyunlar/*` yolu hem CSP eşleştirmesinin hem bu başlıkların **dışındadır**; oyun dosyaları kendi, daha sıkı başlıklarını
  API'den alır (bölüm 7).
- Caddy ayrıca `Strict-Transport-Security: max-age=31536000` ekler ve `Server` başlığını siler.

## 5. Arka plan işleri ve e-posta kutusu

Kuyruk pg-boss ile, uygulamanın kendi PostgreSQL'inde (`pgboss` şeması). API işi **çağıranın transaction'ı içinde**
kuyruğa yazar (`QueueService.send(tx, ...)`): transaction geri alınırsa iş de hiç oluşmaz. İşler yalnızca kayıt kimliği
taşır, kişisel veri taşımaz. Yalnızca worker süreci işleri yürütür.

| İş                      | Ne yapar                                                                                                                                                                       | Yeniden deneme             | Zamanlama (Europe/Istanbul) |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- | --------------------------- |
| `email.send`            | E-posta kutusundaki bir satırı SMTP ile gönderir                                                                                                                               | 6, üstel artan (30 sn'den) | iş başına                   |
| `announcements.tick`    | Zamanı gelen duyuruyu etkin rollerle eşleştirip bildirimleri ve seçildiyse e-postaları kaydeder                                                                                | sonraki taramada           | her dakika                  |
| `email.close-abandoned` | 30 dakikadan uzun süre yarıda kalan gönderimleri kapatır                                                                                                                       | yok                        | her 10 dakika               |
| `file.scan`             | Karantinadaki dosyayı ClamAV ile tarar                                                                                                                                         | 8, üstel artan (60 sn'den) | iş başına                   |
| `file.retry-failed`     | `scan_failed` ve işi kaybolmuş karantina dosyalarını yeniden taramaya alır; reddedilip silinememiş içeriğin silinmesini yeniden dener                                          | yok                        | saatte bir, 17. dakika      |
| `game.unpack`           | Temiz çıkan HTML5 zip'ini açıp dosyalarını kaydeder                                                                                                                            | 3, üstel artan (30 sn'den) | iş başına                   |
| `admission.tick`        | Açıklama zamanı gelen sonuçları yayımlar, süresi dolan davetleri kapatır, kesimi geçen yedekleri işler                                                                         | yok                        | her dakika                  |
| `invitation.remind`     | Davet süresi dolmadan hatırlatma e-postası (süre uzatıldıysa eski iş etkisiz kalır)                                                                                            | 3, üstel artan (60 sn'den) | iş başına, ileri tarihli    |
| `reminders.tick`        | 10 dakikada bir: başvuru, eğitim, teslim ve jüri son tarihinden 24 saat önce bildirim ve e-posta, devam sınırının altındakilere uyarı; anahtarlar tekil olduğu için yinelenmez | yok                        |
| `retention.tick`        | Her gece 04.30: arşivlendikten `RETENTION_DAYS` (365) gün sonra transkript, telefon, serbest yanıtlar ve e-posta kayıtları silinir                                             | yok                        |

**E-posta kutusu (transactional outbox).** E-postayı doğuran iş kuralı, `email_deliveries` tablosuna bir satır yazar (aynı
transaction); ardından `email.send` işi bu satırı gönderir. `dedupe_key` tekil olduğundan aynı olay iki e-posta üretmez.
Gönderim hatası üç sınıfa ayrılır: **geçici** (yeniden denenir), **kalıcı** (denenmez, hata kayda yazılır) ve
**belirsiz** (içerik aşamasında bağlantı koptu: e-posta gitmiş olabilir, kendiliğinden tekrar gönderilmez, durum
`uncertain` olur). Bağlantı içeren e-postalarda jeton gönderim anında üretilir, veritabanına yalnızca özeti girer;
gönderim başarısız olursa jeton iptal edilir. Üretimde (`NODE_ENV=production`) SMTP bağlantısı varsayılan olarak `STARTTLS` ister; aynı Docker ağındaki Mailpit için
compose bunu `SMTP_REQUIRE_TLS: 'false'` ile kapatır.

## 6. Dosya yükleme ve virüs tarama

Kural: **bir dosya taranıp temiz çıkana kadar hiç kimse tarafından açılamaz.**

```mermaid
stateDiagram-v2
    [*] --> quarantined: yükleme (tür, boyut, kota denetimi)
    quarantined --> clean: ClamAV temiz
    quarantined --> rejected: ClamAV zararlı buldu
    quarantined --> scan_failed: 8 denemede de taranamadı
    scan_failed --> quarantined: saatlik yeniden kuyruğa alma
    clean --> [*]: indirilebilir
    rejected --> [*]: içerik silinir, kota iade edilir
```

Adımlar:

1. **Yükleme.** `multer` bellek depolamasıyla, tek dosya ve alan yok (`fields: 0, files: 1`); dosya amaç başına bir kuralla
   (`modules/files/file-rules.ts`) sınırlanır:

   | Amaç                | En çok | Kabul edilen türler  | Alan    |
   | ------------------- | ------ | -------------------- | ------- |
   | `transcript`        | 10 MB  | pdf, png, jpeg       | private |
   | `theme_image`       | 5 MB   | png, jpeg, webp      | public  |
   | `game_image`        | 5 MB   | png, jpeg, webp      | public  |
   | `game_build`        | 50 MB  | zip                  | games   |
   | `training_material` | 20 MB  | pdf, png, jpeg, webp | private |
   | `team_logo`         | 2 MB   | png, jpeg, webp      | public  |

   Dosya türü istemcinin bildirdiği `Content-Type`'tan değil **dosyanın ilk baytlarından (magic bytes)** tespit edilir,
   uzantı bu türle uyuşmak zorundadır. Boyut aşılırsa akış kesilir ve 413 döner. Kişi başı ve etkinlik başı kota
   ayrılır (`storage_usage`, satır kilidiyle).

2. **Karantina.** Dosya diske `STORAGE_DIR` altına, **rastgele UUID adıyla** yazılır (istemcinin verdiği ad yalnızca
   veritabanında görüntüleme adıdır; yol oluşturmada kullanılmaz). Yazma `wx` bayrağıyla (var olan dosyanın üstüne
   yazılmaz) ve `0600` izniyle yapılır; depolama dizini herkese yazılabilir ise sunucu başlamayı reddeder.
   `files` satırı `quarantined` durumunda açılır, `file.scan` işi **aynı transaction'da** kuyruğa yazılır ve
   `file.uploaded` denetim kaydı düşer.

3. **Tarama.** Worker dosyayı ClamAV'ye `INSTREAM` protokolüyle TCP üzerinden gönderir (`clamav-scanner.ts`).
   Tarayıcıya ulaşılamıyorsa ya da virüs imzaları `CLAMAV_MAX_SIGNATURE_AGE_HOURS` (varsayılan 48 saat) süreden eskiyse
   dosya **temiz sayılmaz**, karantinada kalır ve iş yeniden denenir. 8 denemeden sonra `scan_failed`; saatlik iş bunları
   yeniden kuyruğa alır.

4. **Sonuç.** Temiz: durum `clean`, varsa tür kancası çalışır (oyun zip'i için `game.unpack` işi). Zararlı: durum
   `rejected`, içerik diskten silinir, kota iade edilir, `file.rejected` denetim kaydı düşer; oyun sürümü `invalid` olur.

5. **İndirme.** Yalnızca `status = 'clean'` dosya indirilebilir. Özel dosyayı sahibi (başvurucu oturumuyla bile) ve
   o etkinliğin organizatörü ya da yönetici açabilir; sahibi dışındaki biri açınca `file.opened` denetim kaydı düşer.
   Herkese açık indirme yalnızca `public` alandaki, temiz dosya için ve yalnızca etkinlik yayımlanmış ya da arşivlenmişse
   çalışır. İndirme cevaplarına `Content-Security-Policy: default-src 'none'; sandbox`, `X-Content-Type-Options: nosniff`
   ve `Cross-Origin-Resource-Policy: same-origin` eklenir (`protect()`): tarayıcıda açılan bir dosya bile betik
   çalıştıramaz.

> **Uyarı.** Koda bağlı tek tarayıcı gerçeklemesi `ClamAvScanner`'dır. ClamAV çalışmıyorsa yüklenen hiçbir dosya `clean`
> olmaz: transkript, tema görseli, takım logosu ve oyun zip'i karantinada kalır. Üretim yığınında ClamAV varsayılan olarak
> kapalıdır (`scan` profili); açma adımları `docs/kurulum-yayin.md` belgesinde.

## 7. HTML5 oyun yayını ve yalıtım

Takımların yüklediği oyun kodu **güvenilmeyen koddur**; sitenin çerezine ve oturumuna ulaşamaması gerekir. Önlemler
üst üste biner:

- **Zip yalnızca tarandıktan sonra açılır** ve sunucuda hiçbir şey çalıştırılmaz. Açma işi `game-archive.ts` içinde
  sert sınırlarla yapılır: en çok 1500 giriş, giriş başına 128 MB, toplam 250 MB, sıkıştırma oranı en çok 100 (zip bombası),
  yol uzunluğu 240, derinlik 12. `..` ile üst dizine çıkan (zip-slip), mutlak ya da ters bölülü yolları, sembolik bağları,
  ZIP64, şifreli ya da çok parçalı arşivleri ve UTF-8 olmayan adları reddeder. Kökte `index.html` şarttır. Başlıktaki boyutla
  gerçek boyut uyuşmazsa açma durur.
- **Dosyalar disk yolu olarak değil, veritabanı eşlemesiyle sunulur.** Her dosya `game_version_files` tablosunda "zip
  içindeki yol -> rastgele depolama anahtarı" olarak durur; istek yolu bu tabloda aranır. Dosya sistemi yolu istemciden
  türetilmez; `..` içeren yollar `parsePlayPath` ile baştan reddedilir.
- **Yalnızca yayımlanmış oyun oynanır.** Sürüm hazır, tarayıcıda oynanabilir ve yayımlanmış; oyun yayımlanmış; etkinlik
  yayımlanmış ya da arşivlenmiş olmalı. Aksi halde hepsi aynı 404'ü döner (var olup olmadığı sızmaz).
- **Oyun cevaplarının başlıkları.** `/api/oyunlar` altındaki her cevaba (`game-headers.ts`) `Content-Security-Policy:
sandbox allow-scripts` (**`allow-same-origin` yok**), `X-Content-Type-Options: nosniff`,
  `Cross-Origin-Resource-Policy: cross-origin` ve `Referrer-Policy: no-referrer` eklenir. `allow-same-origin` olmadığı
  için oyun, kendi adresinde bile "benzersiz kaynak" sayılır: sitenin çerezlerini okuyamaz, API'ye kimlikli istek atamaz.
- **İframe de sandbox'lı.** Oyun sayfası oyunu `<iframe sandbox="allow-scripts">` ile gömer. Sitenin diğer
  sayfaları çerçevede açılamaz (`frame-ancestors 'none'`). İçerik türü yalnızca dosya uzantısından belirlenir.
- **Adres.** Tarayıcı `/oyunlar/<sürüm>/...` ister; Caddy bunu web'e verir, Next.js (`rewrites`) API'deki
  `/api/oyunlar/...` yoluna iletir. Cevaplar `Cache-Control: public, max-age=120` ile 2 dakika önbelleklenir; yayından
  kaldırılan oyun en fazla bu süre kadar görünür kalabilir.

## 8. Tutarlılık ve veri bütünlüğü kararları

| Karar                                                                             | Nerede                                  | Neden                                                                         |
| --------------------------------------------------------------------------------- | --------------------------------------- | ----------------------------------------------------------------------------- |
| Çok adımlı iş tek transaction; denetim ve e-posta/iş kaydı da aynı transaction'da | `*.service.ts`, `audit.service.ts`      | Yarım kalan iş ve eksik iz bırakmamak                                         |
| Aynı etkinlik kuralı: alt tablo yabancı anahtarı `(event_id, id)`                 | `db/schema/helpers.ts`                  | Bir etkinliğin kaydı başka etkinliğe karışamaz, yetki hatası bile bunu açamaz |
| Kısmi tekil indeksler (tek aktif form, tek bekleyen davet, tek final liste...)    | `db/schema/*.ts`                        | Yarış durumunda bile kural veritabanında çiğnenmez                            |
| Zaman kararları veritabanı saatiyle (`clock_timestamp()`)                         | `common/time.ts`, `admission/limits.ts` | Sunucu saatleri farklı olsa da süre kararı tutarlı kalır                      |
| Satır kilitleri (`SELECT ... FOR UPDATE`), kota, kontenjan, davet ve hakedişte    | ilgili servisler                        | Eşzamanlı isteklerde kontenjan ve para tutarları şaşmaz                       |
| Değişmez tablolar (tetikleyici)                                                   | `drizzle/0001`, `0003`                  | Denetim izi ve geçmiş kayıtları uygulama hatasıyla da değiştirilemez          |
| Arşivlenen etkinlik yazmaya kapalı                                                | `access.guard.ts`                       | Arşivdeki etkinlikte `GET` dışı istekler reddedilir                           |
| Herkese açık cevaplarda alanlar tek tek seçilir                                   | `events/event-site.service.ts`          | E-posta, kimlik, sponsor tutarı gibi iç alanlar internete sızmaz              |

## 9. Ortamlar

|               | Geliştirme                                                                                                               | Üretim (`infra/prod`)                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Uygulamalar   | Bilgisayarda (`pnpm dev`)                                                                                                | Docker imajında (`api`, `worker`, `web`)                                                        |
| Bağımlılıklar | `infra/docker-compose.dev.yml`: PostgreSQL, Mailpit, isteğe bağlı ClamAV; portlar yalnızca `localhost` arabirimine bağlı | `infra/prod/compose.yaml`: PostgreSQL, Mailpit, Caddy, isteğe bağlı ClamAV ve Cloudflare tüneli |
| TLS           | Yok (`http://localhost:3000`)                                                                                            | Caddy (alan adı) ya da Cloudflare tüneli                                                        |
| API dokümanı  | `GET /api/docs` (Swagger)                                                                                                | Kapalı                                                                                          |
| CSP           | `'unsafe-eval'` ve satır içi stil açık                                                                                   | Nonce'lu sıkı politika                                                                          |

Ayrıntılı kurulum için `docs/kurulum-yayin.md`.
