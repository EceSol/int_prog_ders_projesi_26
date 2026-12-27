# Veri modeli (ER diyagramı)

Bu belge `apps/api/src/db/schema/*.ts` dosyalarından çıkarıldı. Veritabanı PostgreSQL, şema Drizzle ile tanımlı ve
`apps/api/drizzle/0000` ile `0009` arasındaki on migration dosyasıyla kuruluyor. Şemada **83 tablo** bulunur.

Tablolar konu gruplarına bölündü. Her diyagramda grubun
dışından gelen tablolar (`events`, `users`, `participants` gibi) yalnızca ilişki ucu olarak görünür.

## Okuma notları

- Bütün sütun adları veritabanında `snake_case`. Kimlik sütunları `uuid`, varsayılan `gen_random_uuid()`.
- `PK` birincil anahtar, `FK` yabancı anahtar, `UK` tekil anahtar. Diyagramlarda yalnızca anahtar ve önemli sütunlar
  var; her sütun gösterilmedi.
- **Aynı etkinlik kuralı.** Etkinliğe bağlı hemen her tablo `event_id` taşır. Alt tablolardan üst tabloya giden
  yabancı anahtarların çoğu `(event_id, id)` ikilisine bağlanır (`sameEvent` yardımcısı, `schema/helpers.ts`). Üst
  tablolarda bunun için `unique (event_id, id)` kısıtı var. Sonuç: bir başvurunun, takımın ya da dosyanın başka
  bir etkinliğin kaydına bağlanması **veritabanı seviyesinde** reddedilir; uygulama hatası bile bunu açamaz.
  Diyagramda bu ilişkiler tek çizgi olarak gösterildi.
- Durum ve tür sütunları metin tipinde; izin verilen değerler `packages/shared` içindeki sabitlerden alınır ve her
  sütunda `CHECK (... in (...))` kısıtıyla (`oneOf` yardımcısı) veritabanına da yazılır.
- Zaman damgaları `timestamptz`. Para tutarları kuruş cinsinden `bigint` (`*_kurus`).
- Kısmi tekil indeksler (tek aktif kayıt kuralları) ilgili grubun altında anlatıldı.

## 1. Kimlik ve oturum

```mermaid
erDiagram
    users ||--o{ sessions : "oturumlar"
    users ||--o{ accounts : "parola kaydı"
    users ||--o{ one_time_tokens : "tek kullanımlık jeton"

    users {
        uuid id PK
        text email UK "küçük harf zorunlu"
        text name
        text status "pending, active, disabled"
        boolean is_admin "sistem yöneticisi"
        boolean email_verified
        text bio
    }
    sessions {
        uuid id PK
        uuid user_id FK
        text token UK
        text scope "applicant, full"
        timestamptz expires_at
    }
    accounts {
        uuid id PK
        uuid user_id FK
        text provider_id
        text account_id
        text password "argon2id özeti"
    }
    one_time_tokens {
        uuid id PK
        uuid user_id FK
        text purpose "applicant_sign_in, account_activation, password_reset"
        text token_hash UK "SHA-256, düz jeton saklanmaz"
        timestamptz expires_at
        timestamptz used_at
        timestamptz revoked_at
    }
    sign_in_failures {
        uuid id PK
        text email "FK yok"
        timestamptz created_at
    }
    verifications {
        uuid id PK
        text identifier "FK yok"
        text value
        timestamptz expires_at
    }
```

- `users`: hesap kaydı. `status` `pending` iken kişi parolasını belirlememiştir; `disabled` hesap giriş yapamaz.
  `is_admin` sistem yöneticisini işaretler (etkinlik rolü değildir, bütün etkinliklerde geçerlidir).
- `sessions`, `accounts`, `verifications` Better Auth tarafından kullanılan tablolar. `sessions.scope` iki değer alır:
  `full` (7 gün) ve `applicant` (2 saat, yalnızca başvuru ekranları).
- `one_time_tokens`: etkinleştirme, parola sıfırlama ve başvurucu giriş bağlantısı. Veritabanında yalnızca SHA-256
  özeti durur. Tüketim tek bir `UPDATE` sorgusuyla (kullanılmamış, iptal edilmemiş, süresi dolmamış koşuluyla) yapılır; aynı
  bağlantı aynı anda iki kez gelirse yalnızca biri satır bulur.
- `sign_in_failures`: e-posta başına başarısız giriş kaydı; 15 dakikada 10 hatadan sonra o e-posta için giriş
  denemesi geçici olarak reddedilir, başarılı girişte kayıtlar silinir. Kullanıcıya yabancı anahtarla bağlı
  değildir: hesabı olmayan bir e-posta da aynı sayaçtan geçer.

## 2. Etkinlik, rol, takvim, ayar, dosya

```mermaid
erDiagram
    users ||--o{ events : "created_by"
    events ||--o{ event_stages : "4 aşama"
    events ||--o{ event_roles : "rol atamaları"
    users ||--o{ event_roles : "roller"
    events ||--o{ category_quotas : "kategori kontenjanı"
    events ||--|| event_settings : "ayarlar"
    events ||--o{ theme_versions : "tema sürümleri"
    event_settings }o--o| theme_versions : "aktif tema"
    events ||--o{ files : "dosyalar"
    users ||--o{ files : "owner_id"
    theme_versions }o--o| files : "logo, kapak, arka plan"
    events ||--o{ storage_usage : "kota kullanımı"
    users ||--o{ storage_usage : "kişi başına"
    events ||--o{ faqs : "sık sorulanlar"
    events ||--o{ sponsors : "sponsorlar"
    sponsors }o--o| files : "logo_file_id"

    events {
        uuid id PK
        text slug UK "herkese açık adres"
        text name
        smallint year "2020 ile 2100 arası"
        text status "draft, published, archived"
        text rules
        timestamptz published_at
        timestamptz archived_at
        uuid created_by FK
    }
    event_stages {
        uuid event_id PK, FK
        text stage PK "application, training, jam, results"
        timestamptz starts_at
        timestamptz ends_at "starts_at küçüktür ends_at"
    }
    event_roles {
        uuid id PK
        uuid event_id FK
        uuid user_id FK
        text role "organizer, instructor, assistant, jury, participant"
        uuid granted_by FK
    }
    category_quotas {
        uuid event_id PK, FK
        text category PK "programmer, designer"
        int capacity
        int waitlist_capacity
        int occupied "0 ile capacity arası"
    }
    event_settings {
        uuid event_id PK, FK
        uuid active_theme_version_id FK
        text_array allowed_email_domains
        smallint evaluators_per_application
        smallint invitation_hours
        smallint attendance_threshold
        smallint team_count
        bigint user_storage_limit_bytes
        bigint event_storage_limit_bytes
    }
    theme_versions {
        uuid id PK
        uuid event_id FK
        int version "event_id ile birlikte tekil"
        jsonb tokens
        uuid logo_file_id FK
        uuid cover_file_id FK
        uuid background_file_id FK
    }
    files {
        uuid id PK
        uuid event_id FK
        uuid owner_id FK
        text purpose "transcript, theme_image, game_build, ..."
        text area "private, public, games"
        text status "quarantined, clean, rejected, scan_failed"
        text storage_key UK "rastgele UUID, yol değil"
        text mime_type
        bigint size_bytes
        text sha256
        timestamptz deleted_at
    }
    storage_usage {
        uuid event_id PK, FK
        uuid user_id PK, FK
        bigint used_bytes
    }
    faqs {
        uuid id PK
        uuid event_id FK
        text question
        text answer
        int position
    }
    sponsors {
        uuid id PK
        uuid event_id FK
        text name
        uuid logo_file_id FK
        text support_kind "cash, in_kind"
        bigint amount_kurus
    }
```

- **Roller.** `event_roles` kişi başına, etkinlik başına, rol başına tek satır tutar (`unique (user_id, event_id,
role)`); bir kişi aynı etkinlikte birden çok rol taşıyabilir. Sistem yöneticisi `users.is_admin` ile ayrıdır ve
  `event_roles` satırı gerektirmez. Katılımcı rolü yalnızca kabul edilen davetle oluşur (`participants` ile birlikte).
- **Takvim.** `event_stages` her etkinlik için en çok dört satırdır; birincil anahtar `(event_id, stage)`.
- **Kontenjan.** `category_quotas.occupied <= capacity` kuralı `CHECK` ile veritabanında; kontenjan aşımı yarış durumunda
  bile mümkün değil.
- **Tema.** `theme_versions` değişmez (güncelleme ve silme tetikleyiciyle reddedilir). Tema değişince yeni sürüm yazılır,
  `event_settings.active_theme_version_id` yeni sürüme çevrilir.
- **Dosyalar.** `files.storage_key` diskteki adı belirler ve rastgeledir. Dosya, tarayıcıdan gelen adı yalnızca
  `original_name` olarak taşır. `files_pending_idx` kısmi indeksi taranmayı bekleyen (`quarantined`, `scan_failed`)
  dosyaları hızlı bulmak içindir. `storage_usage` kişi ve etkinlik başına kota hesabıdır; yükleme sırasında
  `event_settings` satırı kilitlenerek kota ayrılır.
- **Ayarlar.** `event_settings` etkinlik başına tek satırdır (birincil anahtar aynı zamanda yabancı anahtar). Seçim
  puanlaması, davet süreleri, devam eşiği, takım dağıtım kuralları ve kota sınırları burada durur. `jury_results_at`,
  `voting_starts_at`, `voting_ends_at` sütunları sonuç açıklama zamanını ve halk oylamasının aralığını belirler.

## 3. Başvuru, davet ve katılım

```mermaid
erDiagram
    faculties ||--o{ departments : "bölümler"
    events ||--o{ form_versions : "form sürümleri"
    form_versions ||--o{ form_fields : "alanlar"
    events ||--o{ applications : "başvurular"
    users ||--o{ applications : "applicant_id"
    applications }o--o| departments : "faculty_id, department_id"
    applications }o--o| form_versions : "doldurulan sürüm"
    applications }o--o| files : "transkript, doğrulanan dosya"
    applications ||--o{ application_status_history : "durum geçmişi"
    applications ||--o{ document_requests : "belge talepleri"
    applications ||--o{ invitations : "davetler"
    applications ||--o| participants : "kabul edilince"
    users ||--o{ participants : "user_id"
    events ||--o{ participants : "katılımcılar"

    faculties {
        uuid id PK
        text name UK
        boolean is_active
    }
    departments {
        uuid id PK
        uuid faculty_id FK
        text name "fakülte içinde tekil"
        boolean is_active
    }
    form_versions {
        uuid id PK
        uuid event_id FK
        int version
        boolean is_active "etkinlikte tek aktif sürüm"
    }
    form_fields {
        uuid id PK
        uuid form_version_id FK
        text key "sürüm içinde tekil"
        text label
        text type "short_text, select, url, ..."
        boolean required
        jsonb options
    }
    applications {
        uuid id PK
        int number "otomatik sıra numarası"
        uuid event_id FK
        uuid applicant_id FK
        text status "16 durum, bkz. not"
        text category "programmer, designer"
        text student_no "etkinlikte tekil"
        text email
        uuid faculty_id FK
        uuid department_id FK
        numeric gpa "0 ile 4 arası"
        uuid transcript_file_id FK
        uuid verified_file_id FK
        uuid form_version_id FK
        jsonb extra_answers
        timestamptz consent_at
        timestamptz submitted_at
        timestamptz student_verified_at
        uuid student_verified_by FK
    }
    application_status_history {
        uuid id PK
        uuid application_id FK
        text from_status
        text to_status
        uuid actor_id FK
        text reason
    }
    document_requests {
        uuid id PK
        uuid application_id FK
        text reason
        timestamptz expires_at
        timestamptz fulfilled_at
        uuid created_by FK
    }
    invitations {
        uuid id PK
        uuid application_id FK
        smallint attempt "başvuru ile birlikte tekil"
        text status "pending, accepted, declined, expired, revoked"
        timestamptz sent_at
        timestamptz expires_at
        timestamptz responded_at
    }
    participants {
        uuid id PK
        uuid event_id FK
        uuid user_id FK
        uuid application_id FK, UK
        text category
        text status "active, left, cancelled"
        timestamptz confirmed_at
        timestamptz ended_at
    }
```

- **Başvuru sahibi tek kez başvurur.** `applications` üzerinde `unique (event_id, applicant_id)` ve `unique (event_id,
student_no)` var; aynı öğrenci numarasıyla ikinci başvuru veritabanında reddedilir.
- **Tamlık kuralı.** `applications_complete_check`: durum `draft` ya da `withdrawn` değilse kategori, ad, öğrenci numarası,
  telefon, fakülte, bölüm, sınıf, not ortalaması, transkript, onay metni ve gönderim zamanı boş olamaz.
  `applications_verified_check`: öğrenci durumu doğrulanmış (ve sonraki) bir başvuruda doğrulama zamanı ve doğrulanan
  dosya dolu olmalı, doğrulanan dosya başvurudaki transkriptle aynı olmalı. Yani transkript doğrulandıktan sonra
  değiştirilirse kayıt kısıtı bozar.
- **Durum makinesi.** 16 durum (`draft`, `submitted`, `verified`, `in_review`, `selected`, `waitlisted`, `invited`,
  `confirmed` ve diğerleri) ve izinli geçişler `packages/shared/src/statuses.ts` içindeki `APPLICATION_TRANSITIONS` ile
  tanımlı. Geçişler `application_status_history` tablosuna eklenir; tablo değişmezdir.
- **Davet.** `invitations_one_pending_key` kısmi tekil indeksi bir başvuruda aynı anda yalnızca bir bekleyen davete izin
  verir. Süresi dolan bekleyen davetler `invitations_expiry_idx` ile bulunur.
- **Katılımcı.** `participants.application_id` tekildir: bir başvurudan en çok bir katılımcı doğar. `unique (event_id,
user_id)` aynı kişinin aynı etkinlikte ikinci katılımcı kaydını engeller.
- **Form sürümleri.** `form_versions_one_active_key` kısmi tekil indeksi etkinlikte tek aktif form sürümüne izin verir.
  Başvuru, doldurulduğu sürümü `form_version_id` ile hatırlar; ek cevaplar `extra_answers` jsonb sütununda durur.
- `faculties` ve `departments` etkinlikten bağımsız ortak listedir (`event_id` yok). `applications` bölümü
  `(faculty_id, department_id)` birleşik anahtarıyla bağlar, yani bölüm başka bir fakülteye ait olamaz.

## 4. Aday seçimi

```mermaid
erDiagram
    events ||--o{ criteria_sets : "ölçüt setleri"
    criteria_sets ||--o{ criteria : "ölçütler"
    applications ||--o{ evaluator_assignments : "değerlendirme atamaları"
    users ||--o{ evaluator_assignments : "evaluator_id"
    criteria_sets ||--o{ evaluator_assignments : "kullanılan set"
    evaluator_assignments ||--o{ evaluation_scores : "puanlar"
    criteria ||--o{ evaluation_scores : "ölçüt başına"
    events ||--o{ selection_lists : "seçim listeleri"
    criteria_sets ||--o{ selection_lists : "kullanılan set"
    selection_lists ||--o{ selection_entries : "satırlar"
    applications ||--o{ selection_entries : "başvuru"

    criteria_sets {
        uuid id PK
        uuid event_id FK
        text kind "selection, jury"
        int version
        text status "draft, active, retired"
        timestamptz locked_at
    }
    criteria {
        uuid id PK
        uuid set_id FK
        text name "set içinde tekil"
        smallint min_score
        smallint max_score
        smallint weight "1 ile 100 arası"
    }
    evaluator_assignments {
        uuid id PK
        uuid application_id FK
        uuid evaluator_id FK
        uuid criteria_set_id FK
        text status "pending, submitted, recused"
        text private_note
        text recused_reason
        timestamptz submitted_at
    }
    evaluation_scores {
        uuid assignment_id PK, FK
        uuid criterion_id PK, FK
        smallint score
    }
    selection_lists {
        uuid id PK
        uuid event_id FK
        int version
        text status "draft, final, superseded"
        uuid criteria_set_id FK
        uuid created_by FK
        uuid finalized_by FK
        timestamptz finalized_at
        timestamptz published_at
    }
    selection_entries {
        uuid id PK
        uuid list_id FK
        uuid application_id FK
        text category
        text outcome "selected, waitlisted, rejected"
        int rank "liste ve kategori içinde tekil"
        numeric score
        jsonb breakdown
        boolean is_manual
        text manual_reason
    }
    github_profiles {
        text username PK
        jsonb summary
        timestamptz fetched_at
        timestamptz last_attempt_at
        text last_error
    }
```

- `criteria_sets_one_active_key`: aynı etkinlikte, aynı türden (`kind`) yalnızca bir aktif ölçüt seti olabilir. İlk
  değerlendirme gönderildiğinde `locked_at` dolar ve set değişmez; değişiklik yeni sürümle yapılır.
- `evaluator_assignments` `unique (application_id, evaluator_id, criteria_set_id)` ile aynı değerlendiricinin aynı
  başvuruya aynı set altında iki atamasını engeller. Değerlendiriciler organizatör rolü taşıyan aktif kullanıcılardır.
- `selection_lists_one_final_key`: etkinlikte tek `final` liste. `selection_entries` üzerinde elle yapılan her
  değişiklik gerekçe ister (`is_manual` ise `manual_reason` boş olamaz).
- `github_profiles` etkinlikten bağımsız bir önbellektir (kullanıcı adı birincil anahtar). GitHub API'sine ulaşılamazsa
  son hata ve deneme zamanı burada tutulur.
- `criteria_sets.kind` ile aday seçimi (`selection`) ve oyun değerlendirmesi (`jury`) birbirinden ayrılır.

## 5. Eğitim, yoklama ve hakediş

```mermaid
erDiagram
    events ||--o{ trainings : "eğitimler"
    trainings ||--o{ training_staff : "eğitmen ve yardımcılar"
    users ||--o{ training_staff : "user_id"
    trainings ||--o{ training_materials : "materyaller"
    trainings ||--o{ training_questions : "sorular"
    trainings ||--o{ training_feedback : "geri bildirim"
    participants ||--o{ training_feedback : "participant_id"
    training_materials }o--o| files : "file_id"
    events ||--o{ rate_cards : "saatlik ücret tarifesi"
    training_staff ||--o| earnings : "hakediş"
    earnings ||--o{ earning_adjustments : "düzeltmeler"
    trainings ||--o{ attendance_sessions : "yoklama oturumları"
    attendance_sessions ||--o{ attendance_records : "kayıtlar"
    participants ||--o{ attendance_records : "participant_id"
    attendance_records ||--o{ attendance_changes : "değişiklikler"

    trainings {
        uuid id PK
        uuid event_id FK
        text title
        timestamptz starts_at
        timestamptz ends_at
        text status "planned, completed, cancelled"
    }
    training_staff {
        uuid id PK
        uuid training_id FK
        uuid user_id FK
        text role "instructor, assistant"
    }
    training_materials {
        uuid id PK
        uuid training_id FK
        text kind "note, slides, pdf, source_code, video, link"
        text body "body, url ve file_id yalnızca biri dolu"
        text url
        uuid file_id FK
        uuid uploaded_by FK
    }
    training_questions {
        uuid id PK
        uuid training_id FK
        uuid author_id FK
        text body
        text answer
        uuid answered_by FK
    }
    training_feedback {
        uuid id PK
        uuid training_id FK
        uuid participant_id FK
        smallint rating "1 ile 5 arası"
        text comment
    }
    rate_cards {
        uuid id PK
        uuid event_id FK
        text role "instructor, assistant"
        uuid user_id FK
        uuid training_id FK
        bigint hourly_rate_kurus
        timestamptz retired_at
    }
    earnings {
        uuid id PK
        uuid training_staff_id FK, UK
        uuid user_id FK
        int planned_minutes
        int actual_minutes
        int approved_minutes
        bigint hourly_rate_kurus
        bigint amount_kurus
        text status "pending, approved, paid"
        uuid approved_by FK
        timestamptz paid_at
    }
    earning_adjustments {
        uuid id PK
        uuid earning_id FK
        int previous_minutes
        int new_minutes
        bigint delta_kurus
        text reason
        uuid created_by FK
    }
    attendance_sessions {
        uuid id PK
        uuid training_id FK
        text title
        timestamptz starts_at
        timestamptz ends_at
        smallint late_after_minutes
        timestamptz qr_open_until
        smallint qr_rotation_seconds "10 ile 120 arası"
    }
    attendance_records {
        uuid id PK
        uuid session_id FK
        uuid participant_id FK
        text status "present, late, excused, absent"
        text method "qr, manual"
        text note
        uuid recorded_by FK
    }
    attendance_changes {
        uuid id PK
        uuid record_id FK
        text from_status
        text to_status
        text reason
        uuid changed_by FK
    }
```

- `training_materials_content_check`: bir materyal yalnızca metin (`body`), yalnızca bağlantı (`url`) ya da yalnızca
  dosya (`file_id`) taşır; tam olarak biri dolu olmalıdır.
- `training_feedback` `unique (training_id, participant_id)` ile katılımcı başına tek geri bildirime izin verir.
  Geri bildirim, yalnızca o eğitime katıldığı kaydedilmiş kişiler tarafından verilebilir (uygulama kuralı,
  `feedback.service.ts`).
- `attendance_records` `unique (session_id, participant_id)`: aynı oturumda aynı kişi için tek kayıt. Sonradan yapılan
  her durum değişikliği `attendance_changes` satırı yazar (gerekçe zorunlu); bu tablo değişmezdir.
- **Hakediş.** `earnings.training_staff_id` tekildir: her atamanın tek hakedişi vardır. `earnings_approved_check`
  hakediş `pending` dışındaysa onaylanan süre, ücret, tutar ve onaylayan bilgisinin dolu olmasını şart koşar. Onay
  sonrası `protect_approved_earning` tetikleyicisi süre, ücret, tutar ve onay bilgisinin değişmesini ve kaydın
  silinmesini reddeder; ödenmiş kaydın durumu ve ödeme zamanı da değiştirilemez. Düzeltme gerekiyorsa
  `earning_adjustments` tablosuna (değişmez) satır eklenir. `earnings` tablosuna `TRUNCATE` da engelli.
- `rate_cards`: ücret tarifesi rol, kişi ya da eğitim düzeyinde tanımlanabilir (`user_id` ve `training_id` boş
  olabilir). Bir hakediş için geçerli tarifelerden en özel olan seçilir: kişi ve eğitim, sonra kişi, sonra eğitim,
  en sonda yalnızca rol (`modules/earnings/rates.ts`). Eskiyen tarife `retired_at` ile kapatılır, silinmez.

## 6. Takım, yaratıcı girdi ve jam takvimi

```mermaid
erDiagram
    events ||--o{ creative_input_types : "girdi türleri"
    creative_input_types ||--o{ creative_inputs : "girdiler"
    participants ||--o{ creative_inputs : "participant_id"
    events ||--o{ team_generations : "dağıtım sürümleri"
    team_generations ||--o{ teams : "takımlar"
    teams }o--o| files : "logo_file_id"
    teams ||--o{ team_members : "üyeler"
    participants ||--o{ team_members : "participant_id"
    participants ||--o{ team_changes : "taşıma geçmişi"
    teams ||--o{ team_changes : "from_team_id, to_team_id"
    events ||--|| jams : "jam takvimi"
    events ||--o{ deadline_extensions : "süre uzatmaları"
    teams ||--o{ deadline_extensions : "takıma özel uzatma"

    creative_input_types {
        uuid id PK
        uuid event_id FK
        text kind "concept, color, sentence"
        text label
        smallint count "1 ile 10 arası"
        smallint max_length
        int position
    }
    creative_inputs {
        uuid id PK
        uuid participant_id FK
        uuid type_id FK
        smallint slot "katılımcı ve türle birlikte tekil"
        text value
    }
    team_generations {
        uuid id PK
        uuid event_id FK
        int version
        text status "preview, approved, discarded"
        text seed
        jsonb rules
        text roster_hash
        jsonb preview
        uuid created_by FK
        uuid approved_by FK
    }
    teams {
        uuid id PK
        uuid event_id FK
        uuid generation_id FK
        smallint number "etkinlikte tekil"
        text name "etkinlikte tekil"
        text bio
        uuid logo_file_id FK
        text repository_url
    }
    team_members {
        uuid id PK
        uuid team_id FK
        uuid participant_id FK
        text category
        text duty
        timestamptz joined_at
        timestamptz left_at "boşsa aktif üye"
    }
    team_changes {
        uuid id PK
        uuid participant_id FK
        uuid from_team_id FK
        uuid to_team_id FK
        text reason
        uuid changed_by FK
    }
    jams {
        uuid event_id PK, FK
        text theme_title
        timestamptz reveal_at
        timestamptz starts_at
        timestamptz submission_deadline
        text rules
    }
    deadline_extensions {
        uuid id PK
        uuid event_id FK
        uuid team_id FK "boşsa herkese"
        timestamptz new_deadline
        text reason
        uuid created_by FK
    }
```

- **Takım dağıtımı.** Organizatör önce bir önizleme (`status = preview`) üretir; tohum (`seed`), kurallar ve katılımcı
  listesinin özeti (`roster_hash`) kayda yazılır, böylece aynı girdiyle aynı dağılım yeniden üretilebilir.
  `team_generations_one_approved_key` etkinlikte tek onaylı sürüme izin verir.
- `team_members_one_active_key`: bir katılımcının aynı anda yalnızca bir aktif takım üyeliği olabilir
  (`left_at IS NULL` olan satır tekil). Üyelikten çıkış satır silmek yerine `left_at` doldurarak yapılır; geçmiş
  korunur. Takımlar arası taşıma `team_changes` tablosuna gerekçeyle yazılır.
- `jams` etkinlik başına tek satırdır. `deadline_extensions.team_id` boşsa uzatma bütün takımlar için, doluysa yalnızca
  o takım için geçerlidir.

## 7. Oyun teslimi

```mermaid
erDiagram
    teams ||--o| games : "takım başına tek oyun"
    games ||--o{ game_screenshots : "ekran görüntüleri"
    files ||--o{ game_screenshots : "file_id"
    games }o--o| files : "cover_file_id"
    games ||--o{ game_versions : "sürümler"
    game_versions }o--o| files : "build_file_id"
    game_versions ||--o{ game_version_files : "açılmış dosyalar"

    games {
        uuid id PK
        uuid event_id FK
        uuid team_id FK, UK
        text slug UK "herkese açık adres"
        text title
        text status "draft, published, unpublished"
        uuid cover_file_id FK
        text video_url
        text source_url
        uuid published_by FK
        timestamptz published_at
    }
    game_screenshots {
        uuid game_id PK, FK
        uuid file_id PK, FK
        smallint position
    }
    game_versions {
        uuid id PK
        uuid game_id FK
        int version "oyun ile birlikte tekil"
        text status "processing, ready, invalid"
        text status_detail
        uuid build_file_id FK
        text download_url
        boolean is_playable_in_browser
        boolean is_final "oyunda tek final"
        boolean is_published "oyunda tek yayımlı"
        uuid submitted_by FK
        timestamptz submitted_at
    }
    game_version_files {
        uuid version_id PK, FK
        text path PK "zip içindeki yol"
        text storage_key UK "rastgele anahtar"
        bigint size_bytes
    }
```

- Bir takımın tek oyunu vardır (`games.team_id` tekil). Oyunun birden çok sürümü olabilir; `game_versions_one_final_key`
  ve `game_versions_one_published_key` kısmi tekil indeksleri her oyunda en çok bir final ve en çok bir yayımlı sürüme
  izin verir.
- `game_versions_source_check`: bir sürüm ya yüklenmiş bir derleme dosyasına (`build_file_id`) ya da dış bir indirme
  bağlantısına (`download_url`) sahip olmalı.
- **Zip içeriği disk yolu olarak tutulmaz.** Taranıp temiz çıkan HTML5 zip dosyası açılır; her dosya
  `game_version_files` tablosunda "zip içindeki yol -> rastgele depolama anahtarı" eşlemesiyle saklanır. İstek
  geldiğinde tarayıcının yolu bu tabloda aranır; dosya sistemi yolu istemciden hiç türetilmez (bkz. `docs/mimari.md`).
- `game_versions.status` açılma ve doğrulama sonucunu taşır: `processing` (tarama ya da açma sürüyor), `ready`
  (oynanabilir), `invalid` (virüs bulundu ya da arşiv kurallara uymadı; ayrıntı `status_detail` içinde).

## 8. İletişim, arşiv ve denetim

```mermaid
erDiagram
    events ||--o{ email_templates : "etkinliğe özel şablon"
    events ||--o{ email_deliveries : "gönderimler"
    users ||--o{ email_deliveries : "user_id"
    events ||--o{ event_archives : "arşiv görüntüleri"
    events ||--o{ audit_logs : "event_id"
    users ||--o{ audit_logs : "actor_id"

    email_templates {
        uuid id PK
        uuid event_id FK "boşsa genel şablon"
        text key "etkinlik ile birlikte tekil"
        text subject
        text body
        uuid updated_by FK
    }
    email_deliveries {
        uuid id PK
        uuid event_id FK
        uuid user_id FK
        text dedupe_key UK "aynı e-posta iki kez kuyruğa girmez"
        text template_key
        text to_email
        jsonb data
        text status "queued, sending, accepted, failed, uncertain"
        smallint attempts
        text last_error
        timestamptz accepted_at
    }
    event_archives {
        uuid id PK
        uuid event_id FK
        int version
        jsonb snapshot
        uuid created_by FK
    }
    audit_logs {
        uuid id PK
        uuid event_id FK
        uuid actor_id FK
        text action
        text entity_type
        uuid entity_id
        text reason
        jsonb details
        text request_id
        timestamptz created_at
    }
```

- **E-posta kutusu deseni (outbox).** `email_deliveries` satırı, e-postayı doğuran iş kuralıyla **aynı transaction**
  içinde yazılır; ardından kuyruk işi (`email.send`) bu satırı işler. İş geri alınırsa e-posta da hiç var olmaz.
  `dedupe_key` tekil olduğu için aynı olay için ikinci e-posta kuyruğa giremez. `uncertain` durumu, bağlantı gönderim
  sırasında koptuğunda "gitti mi gitmedi mi bilinmiyor" anlamına gelir ve otomatik yeniden gönderilmez.
  Bağlantı jetonu e-posta satırına yazılmaz; gönderim anında üretilir ve veritabanına yalnızca özeti girer
  (`one_time_tokens`).
- `email_templates` `unique (event_id, key)` kısıtını `NULLS NOT DISTINCT` ile taşır: `event_id` boş olan genel şablonlar
  da anahtar başına tek olur.
- `event_archives` etkinlik arşivlenirken herkese açık sayfanın bir anlık görüntüsünü saklar (kişi adı içermez). Arşivdeki
  etkinlik sayfası bu görüntüden sunulur. Tablo değişmezdir.
- `audit_logs` **yalnızca eklenir**: satır güncelleme, silme ve `TRUNCATE` veritabanı tetikleyicisiyle (`reject_change`)
  reddedilir. `details` içine parola, jeton gibi gizli bilgi yazılmaz. API yalnızca organizatöre ve yalnızca kendi
  etkinliğinin kayıtlarını gösterir (`GET /api/events/:eventId/audit-logs`).

### Değişmez tablolar

Aşağıdaki tablolarda `UPDATE` ve `DELETE` (ve `TRUNCATE`) `reject_change()` tetikleyicisiyle reddedilir. Bu, geçmişin korunmasını
uygulama koduna (ORM'e) bağlı bırakmaz; yanlış yazılmış bir sorgu bile geçmişi değiştiremez. Tablo sahibi bir
veritabanı hesabı tetikleyiciyi kaldırabilir: kısıt kod hatasına karşıdır, yetkili bir saldırgana karşı değil. Kısıtı `apps/api/test/database-rules.test.ts`
doğrular.

| Tablo                        | Neden değişmez                                     |
| ---------------------------- | -------------------------------------------------- |
| `audit_logs`                 | Denetim izi                                        |
| `theme_versions`             | Tema geçmişi, her değişiklik yeni sürüm            |
| `application_status_history` | Başvuru durum geçmişi                              |
| `earning_adjustments`        | Onaylı hakedişteki düzeltmelerin izi               |
| `attendance_changes`         | Yoklama değişikliklerinin izi                      |
| `event_archives`             | Arşiv anlık görüntüsü                              |
| `earnings` (onaydan sonra)   | Tutar ve onay bilgisi sabit; `TRUNCATE` de engelli |

## 9. Jüri, ödüller, duyurular ve takım çalışma alanı

`jury_evaluations` jüri üyesini kesin oyun sürümü ve ölçüt kümesiyle ilişkilendirir. Her ölçütün puanı
`jury_scores` içinde tutulur. `award_categories` jüri ve halk kategorilerini ayırır. Kategorideki dereceler
`awards` tablosuna, her hesabın tek oyu `public_votes` tablosuna yazılır.

`announcements` yayın planını ve hedef rolleri tutar. Her alıcı için `notifications` tablosundaki tekil kayıt
okunma zamanını saklar. İsteğe bağlı e-posta aynı işlemde gönderim kuyruğuna girer.

`certificate_templates` her etkinlik ve tür için sürümleri saklar. `certificates` belge sahibi, veriliş anındaki
ad, şablon sürümü, benzersiz doğrulama numarası ve varsa ödül kaydını bağlar. İptal, durum ve gerekçeyle kaydedilir.

`team_tasks` görevleri, durumlarını ve isteğe bağlı takım üyeliği atamasını tutar. Üyelik sona erince görev kalır ve atanmamış görünür.
`devlogs` düz metin günlük kayıtlarını yazar ve takımla ilişkilendirir. `support_tickets` talebi açan kişiyi,
üstlenen görevliyi ve çözüm cevabını saklar. Yeni talep ve çözüm bildirimleri `notifications` tablosuna yazılır.

```mermaid
erDiagram
    game_versions ||--o{ jury_evaluations : "gameVersionId"
    users ||--o{ jury_evaluations : "juror_id"
    criteria_sets ||--o{ jury_evaluations : "criteria_set_id"
    jury_evaluations ||--o{ jury_scores : "puanlar"
    criteria ||--o{ jury_scores : "ölçüt"
    award_categories ||--o{ awards : "ödüller"
    games ||--o{ awards : "game_id"
    award_categories ||--o{ public_votes : "oylar"
    games ||--o{ public_votes : "game_id"
    users ||--o{ public_votes : "voter_id"
    certificate_templates ||--o{ certificates : "şablon"
    awards ||--o{ certificates : "award_id"
    teams ||--o{ team_tasks : "görevler"
    team_members o|--o{ team_tasks : "atanan üye"
    teams ||--o{ devlogs : "günlükler"
    users ||--o{ devlogs : "yazar"
    teams ||--o{ support_tickets : "talepler"
    users ||--o{ support_tickets : "açan"
    users o|--o{ support_tickets : "üstlenen"
    events ||--o{ announcements : "duyurular"
    users ||--o{ notifications : "user_id"
    events ||--o{ notifications : "event_id"
    users ||--o{ certificates : "user_id"
    events ||--o{ certificate_templates : "event_id"
```

## 10. Bütçe, envanter, ikram ve organizatör görevleri

```mermaid
erDiagram
    events ||--o{ budget_categories : "kategoriler"
    events ||--o{ budget_items : "mali kalemler"
    budget_categories ||--o{ budget_items : "kategori"
    events ||--o{ inventory_resources : "envanter"
    events ||--o{ resource_allocations : "tahsisler"
    inventory_resources ||--o{ resource_allocations : "kaynak"
    teams ||--o{ resource_allocations : "takım"
    events ||--o{ meals : "öğünler"
    events ||--o{ organizer_tasks : "organizasyon görevleri"
    event_roles o|--o{ organizer_tasks : "atanan organizatör rolü"
    files o|--o{ sponsors : "sponsor logosu"
```

- `budget_items` tür, kategori, açıklama, tarih ve kuruş cinsinden planlanan ve gerçekleşen tutarı saklar.
  Kategori adları etkinlik içinde tekildir. Kullanımda olan kategori yabancı anahtarla korunur.
- Hakediş satırı `earnings` ve `earning_adjustments` üzerinden, nakdi gelir satırları `sponsors` üzerinden hesaplanır.
  Bu satırlar bütçe tablosuna yazılmaz.
- `inventory_resources` kaynak türünü ve toplam adedi, `resource_allocations` takım, adet, not ve iade zamanını
  saklar. İade zamanı boş tahsisler kapasiteyi kullanır. Açık toplam etkinlik kilidi altında denetlenir.
  İade edilen tahsisler de kaynak kaydını silinmeye karşı korur.
- `meals` öğün adı, zamanı, kişi sayısı, menü ve organizasyon notunu tutar.
- `organizer_tasks` başlık, açıklama, son tarih, durum ve isteğe bağlı rol kimliğini tutar. Atanan rol aynı
  etkinliğin organizatör rolüdür. Rol kaldırılırken görev ataması aynı işlemde boşaltılır.
- Sponsor logosunun kimliği aynı etkinliğin temiz taranmış `sponsor_logo` dosyasına bağlanır. Herkese açık arşiv
  görüntüsü logo kimliğini içerir.

## 11. Medya ve sosyal paylaşım

```mermaid
erDiagram
    events ||--o{ media_posts : "paylaşımlar"
    users ||--o{ media_posts : "yazar"
    teams o|--o{ media_posts : "etiketlenen takım"
    media_posts ||--o{ media_photos : "en çok altı fotoğraf"
    files ||--o| media_photos : "güvenlik taraması"
    media_posts ||--o{ media_tags : "kişi etiketleri"
    event_roles ||--o{ media_tags : "etiketlenen kişinin rolü"
    media_posts ||--o{ media_likes : "beğeniler"
    users ||--o{ media_likes : "beğenen"
    media_posts ||--o{ media_comments : "yorumlar"
    users ||--o{ media_comments : "yorum yazarı"
    media_posts ||--o{ media_reports : "bildirimler"
    users ||--o{ media_reports : "bildiren"

    media_posts {
        uuid id PK
        uuid event_id FK
        uuid author_id FK
        uuid team_id FK
        text album
        text description
        text visibility "event, public"
        text video_url
        timestamptz approved_at
        timestamptz hidden_at
        timestamptz deleted_at
    }
    media_photos {
        uuid post_id PK, FK
        integer position PK "0 ile 5 arası"
        uuid file_id UK, FK
        uuid small_key UK
        uuid medium_key UK
        integer small_width
        integer small_height
        integer width
        integer height
    }
    media_tags {
        uuid post_id PK, FK
        uuid event_role_id PK, FK
    }
    media_likes {
        uuid post_id PK, FK
        uuid user_id PK, FK
    }
    media_comments {
        uuid id PK
        uuid post_id FK
        uuid author_id FK
        text body
    }
    media_reports {
        uuid id PK
        uuid post_id FK
        uuid reporter_id FK
        text reason
        timestamptz closed_at
    }
```

Her medya tablosu `event_id` taşır. Gönderi, takım, dosya ve etiketlenen rol bağlantıları aynı etkinlik bileşik
yabancı anahtarını kullanır. Fotoğraf sırası gönderi başına tekildir. Fotoğraf kaydı iki WebP kopyasının depolama
anahtarlarını ve piksel ölçülerini tutar. Tarama durumu `files` tablosundadır. Beğeni anahtarı
`(post_id, user_id)`, bildirim kısıtı `(post_id, reporter_id)` ikilisini tekil kılar.
Onay, gizleme, geri açma ve bildirim kapatma gerekçeleri `audit_logs` tablosuna yazılır.
