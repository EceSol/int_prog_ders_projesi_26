# Yetki matrisi

Bu belge, API'deki her uç noktaya kimin erişebildiğini gösterir. Matris `apps/api/src/modules/**/*.controller.ts`
dosyalarındaki erişim bildirimlerinden ve ilgili servislerdeki ek kontrollerden çıkarıldı. API'de **275 uç nokta**
var (Better Auth'un `/api/auth/*` uçları hariç, bkz. `docs/mimari.md`):

| Erişim bildirimi          | Uç sayısı | Anlamı                                                              |
| ------------------------- | --------: | ------------------------------------------------------------------- |
| `@Public()`               |        20 | Oturum gerekmez                                                     |
| `@ApplicantAccess()`      |        12 | Başvurucu oturumu ya da tam oturum                                  |
| `@SignedIn()`             |         7 | Yalnızca tam oturum, rol şartı yok                                  |
| `@AdminOnly()`            |         7 | Yalnızca sistem yöneticisi                                          |
| `@EventAccess(...roller)` |       229 | Tam oturum + o etkinlikte listedeki rollerden biri (ya da yönetici) |

## 1. Roller ve nasıl belirlendikleri

| Rol                           | Nereden gelir                                                                                                                           | Kapsam                      |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| **Sistem yöneticisi** (Yön.)  | `users.is_admin = true`. Yalnızca tam oturumda geçerli (`session.service.ts`)                                                           | Bütün etkinlikler           |
| **Organizatör** (Org.)        | `event_roles` satırı, `role = 'organizer'`                                                                                              | Yalnızca verildiği etkinlik |
| **Eğitmen** (Eğt.)            | `event_roles`, `role = 'instructor'`                                                                                                    | Yalnızca verildiği etkinlik |
| **Yardımcı eğitmen** (Yrd.)   | `event_roles`, `role = 'assistant'`                                                                                                     | Yalnızca verildiği etkinlik |
| **Jüri**                      | `event_roles`, `role = 'jury'`                                                                                                          | Yalnızca verildiği etkinlik |
| **Katılımcı** (Kat.)          | `event_roles`, `role = 'participant'`. Elle verilemez: yalnızca kabul edilen davetle oluşur, katılımdan ayrılınca ya da iptalde silinir | Yalnızca verildiği etkinlik |
| **Başvurucu oturumu** (Başv.) | Parolasız, e-postadaki bağlantıyla açılan 2 saatlik `applicant` kapsamlı oturum                                                         | Yalnızca başvuru uçları     |
| **Anonim** (Anon.)            | Oturum yok                                                                                                                              | Yalnızca herkese açık uçlar |

`EVENT_ROLES` ve `ASSIGNABLE_EVENT_ROLES` `packages/shared/src/roles.ts` içinde tanımlıdır. Organizatör, eğitmen,
yardımcı ve jüri rolünü etkinliğin organizatörü ya da yönetici verir; katılımcı rolü verilemez
(`event-access.test.ts`: "katılımcı rolü elle verilemez").

Bir kişi aynı etkinlikte birden çok rol taşıyabilir; yetkiler birleşir. Rolsüz bir tam oturum (ör. başvurusu olan ama
katılımcı olmamış kişi) `@ApplicantAccess()` ve `@SignedIn()` uçlarına, matristeki rol sütunlarıyla aynı şekilde girer.

### Kuralların işleyişi (`common/access/access.guard.ts`)

1. Uç bir erişim kuralı bildirmemişse **403**: kime açık olduğu yazılmamış uç kapalıdır.
2. `@Public()` dışındaki her kuralda oturum aranır; yoksa **401**.
3. `@ApplicantAccess()` dışındaki kurallar **tam oturum** ister; başvurucu oturumu 403 alır.
4. `@EventAccess` için etkinlik yoldaki `:eventId`'den okunur, kişinin etkinlikteki rolleri **her istekte
   veritabanından** yüklenir. Sistem yöneticisi rol şartını her zaman geçer. Etkinlik yoksa, kimlik bozuksa ya da
   kişinin hiçbir rolü yoksa **aynı 403** döner: etkinliğin var olup olmadığı sızmaz.
5. **Arşivlenmiş etkinlikte `GET` dışındaki her istek reddedilir** (409, `INVALID_STATE`), yönetici dahil. Yazmaya izin
   veren bir bildirim yok (`allowArchivedWrite` her zaman `false`).
6. Guard'ı geçen istek serviste **ikinci bir süzgeçten** geçebilir (kendi kaydı, atandığı eğitim, aktif katılımcılık...).
   Aşağıdaki matris bu iki katmanın sonucunu gösterir.
7. `GET`, `HEAD`, `OPTIONS` dışındaki her istekte (herkese açık `POST` uçları dahil) `Origin` başlığı `APP_URL` ile
   birebir eşleşmezse istek erişim kuralına bakılmadan önce 403 (`ORIGIN_REJECTED`) ile reddedilir (CSRF, `origin.guard.ts`).

### Hücrelerin anlamı

| Hücre           | Anlamı                                                                       |
| --------------- | ---------------------------------------------------------------------------- |
| ✓               | Erişebilir                                                                   |
| ✗               | Erişemez (guard ya da servis reddeder)                                       |
| kendi kaydı     | Yalnızca kendi kaydı üzerinde; başkasının kaydı 404/403 döner                |
| atandığı eğitim | Eğitmen ve yardımcı yalnızca kendisinin atandığı (`training_staff`) eğitimde |
| kendi ataması   | Yalnızca kendisine atanmış başvuru değerlendirmesinde                        |
| takım üyesi     | Yalnızca aktif katılımcı ve aktif takım üyesiyken                            |

> **Sistem yöneticisi ve katılımcıya özel uçlar.** Yönetici, `@EventAccess('participant')` uçlarında guard'ı geçer ama
> servis "aktif katılımcı kaydı" arar; yönetici katılımcı değilse reddedilir. Bu yüzden yönetici sütununda ✗ yazan satırlar
> bilinçlidir: yönetici başkasının yerine oyun teslim edemez, yoklama veremez, soru soramaz.

## 2. Herkese açık uçlar (`@Public()`)

Oturum gerekmez; herkes çağırabilir. Bu liste `apps/api/test/access-rules.test.ts` içindeki `PUBLIC_ROUTES` ile
birebir tutulur: listeye yeni bir uç girerse test kırılır.

| Uç                                                    | Ne yapar                                                      | Not                                                                                                          |
| ----------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `GET /api/health`                                     | Sağlık denetimi (`select 1`)                                  | Hız sınırı dışında                                                                                           |
| `POST /api/account/activate`                          | Hesabı e-postadaki jetonla etkinleştirir, parolayı belirler   | Dakikada 5 (IP başına)                                                                                       |
| `POST /api/account/password-reset`                    | Parola sıfırlama bağlantısı ister                             | Dakikada 5 (IP başına)                                                                                       |
| `POST /api/account/password-reset/confirm`            | Parolayı jetonla yeniler                                      | Dakikada 5                                                                                                   |
| `POST /api/applicant/sign-in-link`                    | Başvurucuya giriş bağlantısı gönderir                         | Dakikada 5; e-posta alan adı kuralına uyan ya da zaten başvurusu olan adrese (kural listesi boşsa kısıt yok) |
| `GET /api/applicant/open-events`                      | Başvuruya açık etkinlikleri listeler                          |                                                                                                              |
| `GET /api/events`                                     | Yayımlanmış ve arşivlenmiş etkinliklerin herkese açık listesi | Taslaklar görünmez                                                                                           |
| `GET /api/public/events/:slug`                        | Etkinlik sayfasının verisi                                    | Alanlar tek tek seçilir; kişi e-postası, sponsor tutarı yok                                                  |
| `GET /api/public/events/:slug/theme`                  | Etkinlik teması                                               |                                                                                                              |
| `GET /api/public/events/:slug/games`, `.../:gameSlug` | Yayımlanmış oyunlar                                           | Yayımlanmamış oyun 404                                                                                       |
| `GET /api/public/files/:fileId`                       | Herkese açık alandaki dosya                                   | Yalnızca `public` alan, `clean`, etkinlik yayında/arşivde                                                    |
| `GET /api/oyunlar/:versionId`, `.../*path`            | Yayımlanmış HTML5 oyun dosyaları                              | Sandbox başlıklarıyla (bkz. `docs/mimari.md`)                                                                |
| `GET /api/public/events/:slug/media`                  | Etkinlik paylaşımlarını sayfalar                              | Yayımdaki veya arşivdeki etkinliğin onaylı herkese açık gönderileri                                          |
| `GET /api/public/media/archive`                       | Arşiv paylaşımlarını etkinliğe ve yıla göre süzer             | Arşivdeki etkinliklerin onaylı herkese açık gönderileri                                                      |
| `GET /api/public/media/photos/:fileId/:size`          | Gönderinin WebP kopyasını sunar                               | Gönderi her istekte yeniden denetlenir. Karantinada, gizli, silinmiş ve yetkisiz fotoğraflar 404 döner       |

## 3. Matris

Yollar `/api` önekiyle başlar; `E` = `/events/:eventId`. Aynı erişim kuralına sahip uçlar tek satırda toplandı.

### 3.1 Hesap ve kullanıcı yönetimi

| Uç                                                                          | Anon. |    Başv.    |    Kat.     |    Eğt.     |    Yrd.     |    Jüri     |    Org.     |    Yön.     |
| --------------------------------------------------------------------------- | :---: | :---------: | :---------: | :---------: | :---------: | :---------: | :---------: | :---------: |
| `GET /me`                                                                   |   ✗   | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı |
| `PATCH /me` (ad, telefon, tanıtım)                                          |   ✗   |      ✗      | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı |
| `GET /admin/users`, `POST /admin/users`                                     |   ✗   |      ✗      |      ✗      |      ✗      |      ✗      |      ✗      |      ✗      |      ✓      |
| `POST /admin/users/:userId/activation`, `PATCH /admin/users/:userId/active` |   ✗   |      ✗      |      ✗      |      ✗      |      ✗      |      ✗      |      ✗      |      ✓      |

Yönetici kendi hesabını pasifleştiremez. Hesap pasifleştirilince oturumları anında kapanır. Hesabım ekranı tam oturum gerektirir. `POST /auth/change-password` eski parolayı doğrular ve diğer oturumları kapatır. `GET /auth/list-sessions` yakın zamanda açılmış tam oturum ister. `POST /auth/revoke-session` yalnızca hesabın kendi oturumlarını kapatabilir.

### 3.2 Etkinlik, ayar, içerik, personel

| Uç                                                                                      | Anon. | Başv. | Kat. | Eğt. | Yrd. | Jüri | Org. | Yön. |
| --------------------------------------------------------------------------------------- | :---: | :---: | :--: | :--: | :--: | :--: | :--: | :--: |
| `POST /events`, `GET /admin/events`                                                     |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✓   |
| `GET E` (panel çerçevesi)                                                               |   ✗   |   ✗   |  ✓   |  ✓   |  ✓   |  ✓   |  ✓   |  ✓   |
| `PATCH E`, `POST E/publish`, `POST E/archive`                                           |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `GET/POST E/staff`, `DELETE E/staff/:roleId` (personel rolleri)                         |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `GET E/audit-logs`                                                                      |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `GET E/settings-overview`, `PUT E/stages`, `PUT E/quotas/:category`, `PATCH E/settings` |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `E/faqs*`, `E/sponsors*` (liste, ekle, sırala, güncelle, sil)                           |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `GET/POST E/themes`, `POST E/themes/:themeId/activate`, `GET E/preview`                 |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `POST E/files/theme-image`, `GET E/files/theme-image/:fileId`                           |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |

- Ekip kayıtları arşivde salt okunur. Rol kaldırma gerekçe ister ve son etkin organizatörün rolü kaldırılamaz.
- Tema dosyasının durumunu yalnızca dosyanın etkinliğini yönetebilenler okuyabilir. Reddedilmiş görselin durum bilgisi görünür, dosyanın kendisi sunulmaz.
- Başka etkinliğin organizatörü bu etkinliğin hiçbir ucuna giremez (rol etkinliğe bağlıdır). Test: `events.test.ts`
  "başka etkinliğin organizatörü bu etkinliğin ayarlarına dokunamaz".
- Etkinlik yayımlanıp arşivlenince geri alınmaz; arşivdeki etkinlik okunur ama kimse değiştiremez
  (`event-access.test.ts`: "arşivlenen etkinlik okunur ama yönetici dahil kimse değiştiremez").
- Jüri üyesi `E/jury/mine` altında yalnızca kendi atamalarını okur, taslak puan kaydeder ve değerlendirme gönderir.
  Kendi takımını puanlayamaz. Gönderilmiş puanlar ancak gerekçeli yeniden açma işleminden sonra düzenlenebilir.
- Organizatör ve sistem yöneticisi `E/jury` altında ölçütleri, atamaları ve sıralamayı yönetir.
  Genel bakışta geri bildirim metni gizlidir. Ödül işlemleri `E/award-categories` ve `E/awards` altındadır.
- `/api/voting/:slug` tam oturum gerektirir. Kategori başına tek oy verilir ve kullanıcı kendi takımına oy veremez.
  `GET /api/public/events/:slug/awards` herkese açıktır. Açıklama zamanına kadar kazananlar gizlidir.

#### Duyurular ve belgeler

- Organizatör ve sistem yöneticisi `E/announcements` üzerinden duyuru oluşturabilir ve henüz dağıtılmayan
  yayını iptal edebilir. Diğer roller yalnızca kendilerine dağıtılmış ve halen rolleriyle eşleşen duyuruları görür.
  Okundu işlemi kişinin kendi bildirimine özeldir. Herkese açık listede yalnızca dağıtılmış ve açık işaretlenmiş metinler bulunur.
- `E/announcements/email-template` üzerinde organizatör ve sistem yöneticisi şablonu okuyabilir (GET),
  düzenleyebilir (PUT) ve varsayılana dönebilir (DELETE). Arşivde yalnızca okuma açıktır.
- `E/emails` yalnızca organizatöre ve sistem yöneticisine açıktır: gönderim listesi, `/templates` altında etkinliğin
  bütün e-posta şablonları ve gitmeyen e-postayı yeniden sıraya koyma. Hesap e-postalarının (etkinleştirme, parola
  sıfırlama, başvuru girişi) şablonu buradan değiştirilemez. Davet e-postası kabul ekranından yeniden gönderilir.
- `E/certificates` altında şablon, toplu belge verme ve gerekçeli iptal yetkisi organizatörde ve sistem yöneticisindedir.
  Tam oturumla `/api/certificates/mine` yalnızca kişisel geçmişi döndürür. PDF'yi yalnızca belge sahibi ve belge
  geçerliyken indirebilir. `/api/certificates/verify/:serial` herkese açıktır ve iptal gerekçesini göstermez.

### 3.3 Başvuru ve davet

| Uç                                                                                                 | Anon. |    Başv.    |    Kat.     |    Eğt.     |    Yrd.     |    Jüri     |    Org.     |    Yön.     |
| -------------------------------------------------------------------------------------------------- | :---: | :---------: | :---------: | :---------: | :---------: | :---------: | :---------: | :---------: |
| `GET /faculties`, `GET /applicant/overview`                                                        |   ✗   |      ✓      |      ✓      |      ✓      |      ✓      |      ✓      |      ✓      |      ✓      |
| `GET/PATCH /applicant/events/:eventId/application`, `.../transcript`, `.../submit`, `.../withdraw` |   ✗   | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı |
| `GET /invitations`, `GET /invitations/:id`, `POST /invitations/:id/decline`                        |   ✗   | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı |
| `POST /invitations/:id/accept`                                                                     |   ✗   |      ✗      | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı |
| `GET E/applications`, `GET E/applications/:id`                                                     |   ✗   |      ✗      |      ✗      |      ✗      |      ✗      |      ✗      |      ✓      |      ✓      |
| `POST E/applications/:id/verify`, `.../ineligible`, `.../document-request`                         |   ✗   |      ✗      |      ✗      |      ✗      |      ✗      |      ✗      |      ✓      |      ✓      |
| `GET/POST E/application-form`, `POST E/application-form/:versionId/activate`                       |   ✗   |      ✗      |      ✗      |      ✗      |      ✗      |      ✗      |      ✓      |      ✓      |

- Başvuru uçlarında başvuru sahibi **yalnızca kendi başvurusunu** görür: kayıt `(etkinlik, oturumdaki kullanıcı)` ikilisiyle
  aranır, kimlik istekten alınmaz. Test: `applications.test.ts` "B, A'nın başvurusunu da transkriptini de göremez".
- Daveti kabul etmek **tam oturum** ister (parola belirlenmiş hesap); başvurucu oturumu davetleri görüp reddedebilir ama
  kabul edemez. Başkasının davetini kimse göremez ve yanıtlayamaz (`admission.test.ts`).
- Jüri, eğitmen, yardımcı ve katılımcı başvuruları göremez (`applications-review.test.ts`).

### 3.4 Kabul (davet, kontenjan, katılım)

| Uç                                                                                                  | Anon. | Başv. |    Kat.     | Eğt. | Yrd. | Jüri | Org. | Yön. |
| --------------------------------------------------------------------------------------------------- | :---: | :---: | :---------: | :--: | :--: | :--: | :--: | :--: |
| `GET E/admission`, `POST E/admission/publish`, `.../invite-next`, `.../applications/:id/invite`     |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `POST E/admission/invitations/:id/resend`, `.../extend`, `POST E/admission/participants/:id/cancel` |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `POST E/participation/leave`                                                                        |   ✗   |   ✗   | kendi kaydı |  ✗   |  ✗   |  ✗   |  ✗   |  ✗   |

### 3.5 Aday seçimi

| Uç                                                                                                        | Anon. | Başv. | Kat. | Eğt. | Yrd. | Jüri |     Org.      |     Yön.      |
| --------------------------------------------------------------------------------------------------------- | :---: | :---: | :--: | :--: | :--: | :--: | :-----------: | :-----------: |
| `GET E/selection/overview`, `POST E/assignments/auto`, `POST E/assignments`                               |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |       ✓       |       ✓       |
| `GET E/assignments/mine`, `GET E/assignments/:id`, `PUT .../scores`, `POST .../submit`, `POST .../recuse` |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   | kendi ataması | kendi ataması |
| `GET E/applications/:id/evaluations` (başkalarının puanı)                                                 |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   | kendi ataması | kendi ataması |
| `E/criteria-sets*` (liste, oluştur, ölçütleri yaz, etkinleştir)                                           |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |       ✓       |       ✓       |
| `E/selection-lists*` (oluştur, listele, taşı, kesinleştir, dışa aktar)                                    |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |       ✓       |       ✓       |

- Değerlendiriciler organizatör rolündeki aktif kullanıcılardır; ayrı bir "değerlendirici" rolü yoktur.
- **Bağımsız puanlama.** Bir başvuruda kendi puanını göndermeden başkalarının puanını ve özel notunu göremezsin;
  gönderdikten sonra yalnızca aynı ölçüt sürümüyle gönderilmiş puanlar görünür, taslaklar hiçbir zaman görünmez
  (`evaluations.service.ts`). Yönetici bile atanmadıkça başkasının puanını göremez (`selection-assignments.test.ts`:
  "yönetici bile atanmadıkça başkasının puanını göremez").
- Başkasının atamasını görüntülemek, puanlamak, göndermek ya da çekilmek reddedilir (aynı test dosyası).

### 3.6 Eğitim, materyal, soru-cevap, geri bildirim

| Uç                                                                                                             | Anon. | Başv. |        Kat.         |      Eğt.       |      Yrd.       | Jüri | Org. | Yön. |
| -------------------------------------------------------------------------------------------------------------- | :---: | :---: | :-----------------: | :-------------: | :-------------: | :--: | :--: | :--: |
| `GET E/trainings`, `GET E/trainings/:id`, `.../materials`, `.../materials/:id/file`, `.../questions`           |   ✗   |   ✗   |          ✓          |        ✓        |        ✓        |  ✗   |  ✓   |  ✓   |
| `POST E/trainings`, `PATCH E/trainings/:id`, `.../cancel`, `.../complete`, `.../staff`, `DELETE .../staff/:id` |   ✗   |   ✗   |          ✗          |        ✗        |        ✗        |  ✗   |  ✓   |  ✓   |
| `POST .../materials`, `POST .../materials/upload`, `POST .../questions/:id/answer`                             |   ✗   |   ✗   |          ✗          | atandığı eğitim | atandığı eğitim |  ✗   |  ✓   |  ✓   |
| `POST .../questions` (soru sor)                                                                                |   ✗   |   ✗   | ✓ (aktif katılımcı) |        ✗        |        ✗        |  ✗   |  ✗   |  ✗   |
| `GET .../feedback`                                                                                             |   ✗   |   ✗   |     kendi kaydı     | atandığı eğitim | atandığı eğitim |  ✗   |  ✓   |  ✓   |
| `POST .../feedback` (geri bildirim ver)                                                                        |   ✗   |   ✗   |     kendi kaydı     |        ✗        |        ✗        |  ✗   |  ✗   |  ✗   |

(`...` = `E/trainings/:trainingId`.)

- Eğitim materyali dosyaları `GET /files/:fileId` ile **değil**, eğitim modülünün kendi ucuyla indirilir; böylece
  materyali yalnızca etkinliğin eğitim üyeleri (organizatör, eğitmen, yardımcı, katılımcı) açabilir. Yine yalnızca
  taranmış (`clean`) dosya indirilir.
- Soru listesinde katılımcıların adları gizlenir: yönetebilen kişi adı görür, katılımcı yalnızca kendi sorusunun adını
  görür, diğerleri "Bir katılımcı" görünür.
- Geri bildirim: katılımcı yalnızca **o eğitime katıldığı kaydedilmişse** verebilir ve tek kez. Eğitimin ekibi ve organizatör
  geri bildirimleri adsız liste ve ortalama olarak görür.
- "Atandığı eğitim": `training_staff` satırı olan eğitmen ya da yardımcı. Etkinlikte eğitmen rolü olup bu eğitime atanmamış
  biri eğitimi okuyabilir ama materyal ekleyemez, soru yanıtlayamaz (`assertCanManage`, `training-access.ts`).

### 3.7 Yoklama

| Uç                                                                                                                                       | Anon. | Başv. |    Kat.     |      Eğt.       |      Yrd.       | Jüri | Org. | Yön. |
| ---------------------------------------------------------------------------------------------------------------------------------------- | :---: | :---: | :---------: | :-------------: | :-------------: | :--: | :--: | :--: |
| `GET E/trainings/:id/sessions`                                                                                                           |   ✗   |   ✗   | kendi kaydı |        ✓        |        ✓        |  ✗   |  ✓   |  ✓   |
| `POST E/trainings/:id/sessions`, `GET E/attendance/sessions/:sessionId`, `.../qr/open`, `.../qr/close`, `GET .../qr`, `POST .../records` |   ✗   |   ✗   |      ✗      | atandığı eğitim | atandığı eğitim |  ✗   |  ✓   |  ✓   |
| `GET E/attendance/summary`                                                                                                               |   ✗   |   ✗   |      ✗      |        ✗        |        ✗        |  ✗   |  ✓   |  ✓   |
| `GET E/attendance/me`                                                                                                                    |   ✗   |   ✗   | kendi kaydı |        ✗        |        ✗        |  ✗   |  ✗   |  ✗   |
| `POST /attendance/scan` (QR okutma)                                                                                                      |   ✗   |   ✗   | kendi kaydı |        ✗        |        ✗        |  ✗   |  ✗   |  ✗   |

- Oturum listesinde ekip her kişinin yoklama sayımını, katılımcı yalnızca kendi kaydını görür.
- QR okutma `@SignedIn()` ile açılır (etkinlik kimliği adresten değil QR jetonundan gelir); servis, kişinin **o etkinliğin
  aktif katılımcısı** olmasını, QR'ın şu an açık ve en çok bir pencere eski olmasını, etkinliğin arşivde ve eğitimin
  iptal edilmiş olmamasını ister. Başka etkinliğin oturum jetonu bu etkinliğin katılımcısına yoklama yazmaz
  (`attendance.test.ts`).
- Elle yoklama gerekçe ister ve her değişiklik `attendance_changes` tablosuna değişmez bir satır yazar.

### 3.8 Hakediş

| Uç                                                                                     | Anon. | Başv. | Kat. |    Eğt.     |    Yrd.     | Jüri | Org. | Yön. |
| -------------------------------------------------------------------------------------- | :---: | :---: | :--: | :---------: | :---------: | :--: | :--: | :--: |
| `GET E/earnings`, `GET E/earnings/:earningId`                                          |   ✗   |   ✗   |  ✗   | kendi kaydı | kendi kaydı |  ✗   |  ✓   |  ✓   |
| `GET E/earnings/export.csv`, `POST .../actual`, `.../approve`, `.../adjust`, `.../pay` |   ✗   |   ✗   |  ✗   |      ✗      |      ✗      |  ✗   |  ✓   |  ✓   |
| `GET/POST E/rates`, `POST E/rates/:rateId/retire`                                      |   ✗   |   ✗   |  ✗   |      ✗      |      ✗      |  ✗   |  ✓   |  ✓   |

- Eğitmen ve yardımcı hakediş listesinde yalnızca kendi satırını görür; başkasının satırı **404** döner
  (`earnings.test.ts`: "eğitmen listesinde yalnızca kendi satırı vardır; başkasınınki 404 döner").
- Onaylanan hakediş değiştirilemez; düzeltme ayrı, değişmez bir satır olarak eklenir (veritabanı tetikleyicisi).
- CSV dışa aktarımında hücre `=`, `+`, `-`, `@`, sekme ya da satır başı karakteriyle başlıyorsa başına `'` eklenir
  (CSV/formül enjeksiyonuna karşı, `common/csv.ts`; `earnings.test.ts` sınar).

### 3.9 Takım, yaratıcı girdi, jam ve oyun

`GET E/jam/theme` ile organizatör ve sistem yöneticisi yarışma temasını önceden görebilir.
Katılımcı açıklanma anına kadar yalnızca planlanan zamanı görür. `PUT E/jam/theme` yetkisi
organizatörde ve sistem yöneticisindedir. Arşivde değişiklik yapılamaz.

| Uç                                                                                                                                                 | Anon. | Başv. |    Kat.     | Eğt. | Yrd. | Jüri | Org. | Yön. |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | :---: | :---: | :---------: | :--: | :--: | :--: | :--: | :--: |
| `E/creative-inputs*` (tür yönetimi, genel bakış)                                                                                                   |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `GET/PUT E/my/creative-inputs`                                                                                                                     |   ✗   |   ✗   | kendi kaydı |  ✗   |  ✗   |  ✗   |  ✗   |  ✗   |
| `GET E/teams`, `POST E/teams/generations`, `.../approve`, `POST E/teams/members/move`                                                              |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `GET/PATCH E/my/team`, `PATCH E/my/team/members/:participantId`, `POST E/my/team/logo`                                                             |   ✗   |   ✗   | takım üyesi |  ✗   |  ✗   |  ✗   |  ✗   |  ✗   |
| `GET E/jam`                                                                                                                                        |   ✗   |   ✗   |      ✓      |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `PUT E/jam/schedule`, `POST E/jam/extensions`, `GET E/jam/submissions`                                                                             |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `GET/PUT E/game`, `POST E/game/screenshots`, `DELETE E/game/screenshots/:fileId`, `POST E/game/versions/html5`, `.../link`, `.../:versionId/final` |   ✗   |   ✗   | takım üyesi |  ✗   |  ✗   |  ✗   |  ✗   |  ✗   |
| `GET E/games/:gameId`, `POST E/games/:gameId/publish`, `.../unpublish`                                                                             |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |

- Takım çalışma alanına ve oyun teslimine girmek için kişinin **aktif katılımcı** ve **aktif takım üyesi** olması gerekir;
  takım kimliği adresten değil üyelikten gelir. Takımdan çıkarılan ya da etkinlikten ayrılan kişi, eski sayfası açık olsa
  bile bir sonraki istekte yetkisini kaybeder (`jam.test.ts`: "takımdan ayrılan kişi bir sonraki istekte yetkisini
  kaybeder; takım arkadaşı etkilenmez").
- Takımlar onaylanana kadar katılımcı yalnızca kendi girdilerini görür; onaydan sonra yalnızca kendi aktif takımının
  üyelerinin girdileri görünür (`creative-inputs.test.ts`).
- Başka takımın sürümü ve kaydı adresle ya da kimlikle değiştirilemez (`jam.test.ts`).
- Teslim süresi dolunca takım oyunu değiştiremez; organizatör takıma özel süre uzatabilir.
- Oyunu herkese açık galeriye koymak (yayımlamak) yalnızca organizatörün işidir; takım yalnızca sürümü "final" yapar.

| Uç                                                                | Anon. | Başv. |           Kat.           | Eğt. | Yrd. | Jüri | Org. | Yön. |
| ----------------------------------------------------------------- | :---: | :---: | :----------------------: | :--: | :--: | :--: | :--: | :--: |
| `GET/POST E/my/team/tasks`, `PATCH/DELETE …/tasks/:id`            |   ✗   |   ✗   |       takım üyesi        |  ✗   |  ✗   |  ✗   |  ✗   |  ✗   |
| `GET/POST E/my/team/devlogs`                                      |   ✗   |   ✗   |       takım üyesi        |  ✗   |  ✗   |  ✗   |  ✗   |  ✗   |
| `PATCH/DELETE E/my/team/devlogs/:id`                              |   ✗   |   ✗   |    etkin üye ve yazar    |  ✗   |  ✗   |  ✗   |  ✗   |  ✗   |
| `GET E/teams/:teamId/devlogs`                                     |   ✗   |   ✗   |            ✗             |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `GET/POST E/my/team/support-tickets`                              |   ✗   |   ✗   |       takım üyesi        |  ✗   |  ✗   |  ✗   |  ✗   |  ✗   |
| `DELETE E/my/team/support-tickets/:id`                            |   ✗   |   ✗   | etkin üye ve talebi açan |  ✗   |  ✗   |  ✗   |  ✗   |  ✗   |
| `GET E/support-tickets`, `POST …/:id/claim`, `POST …/:id/resolve` |   ✗   |   ✗   |            ✗             |  ✓   |  ✓   |  ✗   |  ✓   |  ✓   |

- Destek görevlisi üstlendiği talebi cevaplayarak çözer. Üstlenilmiş talebi yalnız organizatör veya sistem yöneticisi devralabilir.
  Açan kişi talebi çözülene kadar geri çekebilir. Kendi kapsamı dışındaki kayıt kimliği, bulunmayan kayıt gibi cevaplanır.
- `GET E/jam/submissions` ayrıca bitmiş ve toplam görev sayısını, son günlük tarihini, açık ve üstlenilmiş destek talebi sayısını
  ve varsa takımın GitHub deposunu döndürür. Organizatör ve yönetici günlükleri bu ekrandan açar.

### 3.10 Dosyalar

| Uç                   | Anon. |    Başv.    |    Kat.     |    Eğt.     |    Yrd.     |    Jüri     |                Org.                 | Yön. |
| -------------------- | :---: | :---------: | :---------: | :---------: | :---------: | :---------: | :---------------------------------: | :--: |
| `GET /files/:fileId` |   ✗   | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı | kendi kaydı ve etkinliğin dosyaları |  ✓   |

- Dosyayı yalnızca sahibi (başvurucu oturumuyla bile) ve dosyanın etkinliğinin organizatörü ya da yönetici açabilir.
  Başkası için de var olmayan dosya için de cevap aynıdır (**404**): hangi dosyaların var olduğu anlaşılmaz.
- Sahibi dışındaki biri dosyayı açınca `file.opened` denetim kaydı düşer. Taranmamış dosya kimseye açılmaz.
- Test: `files.test.ts` "başka öğrenci ve başka etkinliğin organizatörü göremez; sahibi ve organizatör görür".
- Yükleme yetkisi, dosyanın amacına bağlı ucun yetkisidir: transkript (başvurucu), tema görseli (organizatör), takım logosu ve
  oyun görselleri/zip'i (takım üyesi), eğitim materyali (eğitimin ekibi).

### 3.11 Raporlar

| Uç                                                | Anon. | Başv. | Kat. | Eğt. | Yrd. | Jüri | Org. | Yön. |
| ------------------------------------------------- | :---: | :---: | :--: | :--: | :--: | :--: | :--: | :--: |
| `GET E/reports`, `E/reports.csv`, `E/reports.pdf` |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✓   |  ✓   |
| `GET /admin/reports`                              |   ✗   |   ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✗   |  ✓   |

- Organizatör kendi etkinliğinin, sistem yöneticisi bütün etkinliklerin toplu raporunu arşivde de açabilir.
- `reports.test.ts` başka etkinliğin organizatörünün ve diğer rollerin etkinlik raporuna erişemediğini sınar.
- CSV ve PDF indirmeleri `report.exported` denetim kaydına yazılır.

### 3.12 Sponsor logosu, bütçe, kaynaklar ve görev dağılımı

| Uç                                                                                                          | Anon. | Başv. |    Kat.     | Eğt. | Yrd. | Jüri |    Org.     |    Yön.     |
| ----------------------------------------------------------------------------------------------------------- | :---: | :---: | :---------: | :--: | :--: | :--: | :---------: | :---------: |
| `POST E/files/sponsor-logo`, `GET E/files/sponsor-logo/:fileId`                                             |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |      ✓      |      ✓      |
| `GET E/budget`, `GET E/budget.csv`                                                                          |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |      ✓      |      ✓      |
| `POST E/budget/categories`, `PATCH/DELETE E/budget/categories/:id`                                          |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |      ✓      |      ✓      |
| `POST E/budget/items`, `PATCH/DELETE E/budget/items/:id`                                                    |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |      ✓      |      ✓      |
| `GET/POST E/resources`, `PATCH/DELETE E/resources/:id`                                                      |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |      ✓      |      ✓      |
| `POST E/resource-allocations`, `PATCH E/resource-allocations/:id`, `POST E/resource-allocations/:id/return` |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |      ✓      |      ✓      |
| `GET E/my/team/resources`                                                                                   |   ✗   |   ✗   | takım üyesi |  ✗   |  ✗   |  ✗   | takım üyesi | takım üyesi |
| `GET E/meals` (öğün adı, zaman ve menü)                                                                     |   ✗   |   ✗   |      ✓      |  ✓   |  ✓   |  ✓   |      ✓      |      ✓      |
| `POST E/meals`, `PATCH/DELETE E/meals/:id`                                                                  |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |      ✓      |      ✓      |
| `GET/POST E/organizer-tasks`, `PATCH/DELETE E/organizer-tasks/:id`                                          |   ✗   |   ✗   |      ✗      |  ✗   |  ✗   |  ✗   |      ✓      |      ✓      |

Takım tahsisinde aktif katılımcılık ve aktif takım üyeliği aranır. Organizatör ve yönetici tüm tahsisleri
`GET E/resources` ile görür. Öğün kişi sayısı ve organizasyon notu da bu uçta döner. Bütçe ve kategori yazmaları
denetim kaydı oluşturur. Etkinlik arşivdeyken bu uçlardaki okuma yetkileri geçerlidir.

### 3.13 Medya ve sosyal paylaşım

| Uç                                                                                      | Anon. | Başv. |       Kat.       |       Eğt.       |       Yrd.       |       Jüri       |      Org.       |      Yön.       |
| --------------------------------------------------------------------------------------- | :---: | :---: | :--------------: | :--------------: | :--------------: | :--------------: | :-------------: | :-------------: |
| `GET E/media`, `GET E/media/options`, `POST E/media`                                    |   ✗   |   ✗   |        ✓         |        ✓         |        ✓         |        ✓         |        ✓        |        ✓        |
| `GET E/media/photos/:fileId/:size`                                                      |   ✗   |   ✗   | görünür fotoğraf | görünür fotoğraf | görünür fotoğraf | görünür fotoğraf | temiz fotoğraf  | temiz fotoğraf  |
| `PATCH/DELETE E/media/:id`, `DELETE E/media/:id/comments/:commentId`                    |   ✗   |   ✗   |   kendi kaydı    |   kendi kaydı    |   kendi kaydı    |   kendi kaydı    |   kendi kaydı   |   kendi kaydı   |
| `DELETE E/media/:id/tag`                                                                |   ✗   |   ✗   |  kendi etiketi   |  kendi etiketi   |  kendi etiketi   |  kendi etiketi   |  kendi etiketi  |  kendi etiketi  |
| `POST/DELETE E/media/:id/like`, `POST E/media/:id/comments`, `POST E/media/:id/reports` |   ✗   |   ✗   | görünür gönderi  | görünür gönderi  | görünür gönderi  | görünür gönderi  | görünür gönderi | görünür gönderi |
| `GET E/media/moderation`, `GET E/media/reports`, `GET E/media/wall`                     |   ✗   |   ✗   |        ✗         |        ✗         |        ✗         |        ✗         |        ✓        |        ✓        |
| `POST E/media/:id/moderate`, `POST E/media/reports/:id/close`                           |   ✗   |   ✗   |        ✗         |        ✗         |        ✗         |        ✗         |        ✓        |        ✓        |

- Panelde etkinliğe özel ve onaylı herkese açık gönderiler görünür. Yazar kendi onay bekleyen gönderisini ve
  temiz fotoğraflarını inceleyebilir. Gizlenen gönderinin durumunu yazarı görür ve temiz fotoğraflarını yalnızca
  moderasyon yetkisi olanlar açabilir. Ham dosya genel dosya uçlarından sunulmaz.
- Başka etkinliğe ait gönderi, fotoğraf, takım, yorum, etiket ve bildirim kimlikleri bulunamayan kayıt gibi davranır.
  Organizatör ve yönetici başkasının yorumunu da silebilir; bu silme denetim kaydına yazılır. Moderasyon kararları gerekçe ister. İçerik bildirimleri ilgili etkinliğin organizatörlerine ve etkin sistem yöneticilerine gider.
- Etkileşim panelde yapılır. Büyük ekran duvarı, yayımdaki veya arşivlenmiş etkinliğin onaylı herkese açık gönderilerini gösterir.
  Arşivlenen etkinlikte panel yalnızca okunur.

## 4. Yetkiyi sınayan testler

| Test dosyası                                                            | Neyi sınar                                                                                                                                                                                        |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api/test/access-rules.test.ts`                                    | **Her uç bir erişim kuralı bildirir**; herkese açık uçların izin listesi; oturumsuz istek bütün korumalı uçlarda 401; rolsüz kullanıcı yönetici ve etkinlik uçlarında 403; hata gövdesinin biçimi |
| `apps/api/test/event-access.test.ts`                                    | IDOR (başka etkinliğin kaydı), olmayan/bozuk/yetkisiz etkinliğin aynı cevabı, rol listesi, personel yönetimi, rolün oturum açıkken kalkması, arşivin değiştirilemezliği                           |
| `apps/api/test/auth.test.ts`                                            | Oturum açma/kapama, hız sınırları, sahte IP başlığı, CSRF (`Origin`), çerez öznitelikleri, kayıt kapalı                                                                                           |
| `apps/api/test/one-time-links.test.ts`                                  | Tek kullanımlık bağlantılar, başvurucu oturumunun sınırları                                                                                                                                       |
| `apps/api/test/applications.test.ts`, `applications-review.test.ts`     | Başvurucunun yalnızca kendi kaydı; incelemenin yalnızca organizatöre açık olması; arşivde yazma yok                                                                                               |
| `apps/api/test/admission.test.ts`                                       | Davetin sahibine özel olması, katılımcı rolünün kabulle gelip ayrılışta düşmesi                                                                                                                   |
| `apps/api/test/selection-assignments.test.ts`                           | Atamanın sahibine özel olması, bağımsız puanlama, başka etkinliğin kaydının bulunamaması                                                                                                          |
| `apps/api/test/training.test.ts`, `attendance.test.ts`                  | Eğitim ve yoklama yetkileri, "atandığı eğitim" kuralı, QR jetonunun geçerlilik ve etkinlik denetimi                                                                                               |
| `apps/api/test/earnings.test.ts`                                        | Eğitmenin yalnızca kendi hakedişi, onay sonrası değişmezlik                                                                                                                                       |
| `apps/api/test/teams.test.ts`, `creative-inputs.test.ts`, `jam.test.ts` | Takım üyeliğine bağlı erişim, görünürlük, takımdan ayrılınca yetki kaybı                                                                                                                          |
| `apps/api/test/team-workspace.test.ts`                                  | Görev ataması, günlük sahipliği ve sayfalama, destek talebi erişimi, eşzamanlı üstlenme ve bildirim alıcıları                                                                                     |
| `apps/api/test/files.test.ts`                                           | Dosya okuma yetkisi, tema görseli yükleme yetkisi                                                                                                                                                 |
| `apps/api/test/database-rules.test.ts`                                  | Etkinlikler arası kayıt bağlanamaması, değişmez tablolar (veritabanı seviyesi)                                                                                                                    |

Bir yetki kuralı unutulursa üç yerde yakalanır: erişim bildirimi olmayan uç `access-rules.test.ts` içinde test olarak kırılır,
çalışma zamanında bildirimsiz uç 403 verir, serviste de kayıt sahibi kontrolü yapılır.

Yetki kuralları API testlerinde sınanır. Tarayıcı testleri hesap ve etkinlik akışlarının yanında jüri ve duyuru
ekranlarındaki belirli yetki farklarını da kontrol eder (bkz. `docs/test-raporu.md`). `raporlar.spec.ts` yönetici
oturumuyla arşiv etkinliğinin menüsünden raporu açar. Matris koddan çıkarılmıştır. Her uç ve rol eşleşmesi ayrı
ayrı sınanmadı.
