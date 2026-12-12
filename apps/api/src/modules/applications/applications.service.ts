import {
  APPLICANT_WITHDRAWABLE_STATUSES,
  type ApplicationDraftInput,
  type ApplicationStatus,
  CONSENT,
  type SubmitApplicationInput,
  visibleApplicationStatus,
  type WithdrawApplicationInput,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNotNull } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, invalidState, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg-error.js';
import { databaseNow, formatIstanbul } from '../../common/time.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db, type DbOrTx, type Tx } from '../../db/client.js';
import {
  applications,
  departments,
  documentRequests,
  events,
  eventSettings,
  eventStages,
  faculties,
  files,
  selectionLists,
  users,
} from '../../db/schema/index.js';
import { resultsPublished } from '../admission/results.js';
import { FilesService, type StoredFile, type UploadedFileData } from '../files/files.service.js';
import { MailService } from '../mail/mail.service.js';
import {
  assertWindowOpen,
  carryOverAnswers,
  checkAnswers,
  completenessProblems,
  emailAllowed,
  invalidFields,
  isEditableByApplicant,
  LOCKED_MESSAGE,
  readApplicationWindow,
  VERIFIED_FIELDS,
  windowProblem,
  windowState,
} from './application-rules.js';
import { loadActiveForm, loadFacultyTree, loadForm, moveApplication } from './application-support.js';

type Application = typeof applications.$inferSelect;

/** Taslakta olduğu gibi yazılan sütunlar. Fakülte, bölüm, onay ve ek yanıtlar ayrıca işlenir. */
const DRAFT_COLUMNS = [
  'category',
  'fullName',
  'studentNo',
  'phone',
  'classYear',
  'gpa',
  'githubUsername',
  'portfolioUrl',
  'experience',
  'motivation',
] as const;

const WITHDRAWABLE = APPLICANT_WITHDRAWABLE_STATUSES as readonly ApplicationStatus[];

/** Aday aynı öğrenci numarasını başkası kullanıyorsa ne yapacağını bilmeli: sessizce reddetmek yetmez. */
const studentNoTaken = () =>
  new AppError(
    'CONFLICT',
    'Bu öğrenci numarasıyla bu etkinliğe daha önce başvuru yapılmış. Numaranı kontrol et; sana ait olduğunu düşünüyorsan organizatörle iletişime geç.',
    { studentNo: ['Bu öğrenci numarasıyla zaten bir başvuru var'] },
  );

/**
 * Ekrandaki form sürümü etkin sürümle uyuşmuyor: organizatör araya yeni sürüm koymuş. Alan adı, ekranın hatayı
 * "formVersionId" kutusundan tanıyıp "yeni sorular var, gözden geçir" demesi içindir; 409.
 */
const staleForm = () =>
  new AppError(
    'CONFLICT',
    'Başvuru formundaki sorular güncellendi. Yeni soruları gözden geçirip yeniden dene; yazdıkların kaybolmadı.',
    { formVersionId: ['Başvuru formundaki sorular güncellendi'] },
  );

/**
 * Başvuru sahibinin kendi başvurusu: görme, taslak, transkript, gönderme, geri çekme (yönerge §03).
 * Kurallar:
 * - Her yazma, etkinliğin satırını ve başvuru aşamasının satırını paylaşımlı kilitler (arşivleme ve tarih değişikliği
 *   bunları bekler), sonra adayın kendi başvuru satırını kilitler. Kilit sırası hep aynıdır.
 * - Son tarih veritabanının saatiyle denetlenir. Transkriptte ise dosyanın sunucuya TAMAMEN ulaştığı an (receivedAt)
 *   karşılaştırılır: son saniyede ulaşan dosya, işlem birkaç saniye sonra bitse de geçerlidir.
 * - Adaya gösterilen her durum visibleApplicationStatus'tan geçer: sonuçlar açıklanmadan asil, yedek ve ret
 *   "değerlendiriliyor" görünür; bu bilgi hata mesajlarından da sızmaz. Geri çekme de görünen duruma göre karar verir:
 *   gizli sonuç davranışı değiştirmez.
 * - Başvuru oluşturma ve gönderme, etkinliğin e-posta alan adı kuralına bağlıdır (boş liste = kısıtsız). Oturum bir
 *   etkinliğe bağlı olmadığı için kural her yazmada sunucuda denetlenir. Gönderilmiş başvurunun sahibi alan adı sonradan
 *   çıkarılsa da başvurusunu görür, günceller ve geri çekebilir.
 * - Taslak ve gönderim, ekranda görülen form sürümünü taşır; sürüm değişmişse 409 döner, yazılanlar korunur.
 */
@Injectable()
export class ApplicationsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly files: FilesService,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- okuma

  /** Başvuru ekranının tek veri kaynağı: form, kişinin başvurusu, tarihler ve yapabilecekleri. */
  async get(actor: Actor, eventId: string) {
    const event = await this.event(this.db, eventId, 'read');
    const window = await readApplicationWindow(this.db, event.id, { lock: false });
    const [app] = await this.db
      .select()
      .from(applications)
      .where(and(eq(applications.eventId, event.id), eq(applications.applicantId, actor.userId)));
    const [user] = await this.db
      .select({ email: users.email, emailVerified: users.emailVerified })
      .from(users)
      .where(eq(users.id, actor.userId));
    if (!user) throw notFound('Kullanıcı');

    // Taslak her zaman etkin formu doldurur; gönderilmiş başvuru, gönderildiği sürüme bağlı kalır.
    const form =
      app && app.status !== 'draft'
        ? await loadForm(this.db, event.id, app.formVersionId)
        : await loadActiveForm(this.db, event.id);
    // Taslak başka bir form sürümünde kaydedilmişse yalnızca değişmemiş soruların yanıtı gösterilir: yeni sürümde aynı
    // anahtarı taşıyan başka bir sorunun kutusuna eski yanıt yazılmış gibi görünmez.
    let extraAnswers: Record<string, unknown> = app?.extraAnswers ?? {};
    let reviewNeeded = false;
    if (app?.status === 'draft' && app.formVersionId && app.formVersionId !== form.versionId) {
      const previous = await loadForm(this.db, event.id, app.formVersionId);
      extraAnswers = carryOverAnswers(extraAnswers, previous.fields, form.fields);
      reviewNeeded = true;
    }
    const domains = await this.allowedDomains(this.db, event.id);
    const transcript = app?.transcriptFileId ? await this.transcriptOf(this.db, app.transcriptFileId) : null;
    const request = app ? await this.activeRequest(this.db, app.id, window.now) : undefined;
    const published = await resultsPublished(this.db, event.id);
    const status = app ? visibleApplicationStatus(app.status, published) : null;

    const state = windowState(window);
    const writable = event.status === 'published';
    const editable = !app || isEditableByApplicant(app.status);
    // Yeni ve taslak başvuru alan adı kuralına bağlıdır; gönderilmiş başvuru, alan adı çıkarılsa da sahibinde kalır.
    const blocked = (!app || app.status === 'draft') && !emailAllowed(domains, user.email);
    const canEdit = writable && editable && state === 'open' && !blocked;
    const onRequest = request !== undefined && (app?.status === 'submitted' || app?.status === 'verified');
    return {
      event,
      window: { state, startsAt: window.startsAt, endsAt: window.endsAt, now: window.now },
      email: user.email,
      emailVerified: user.emailVerified,
      /** Adaya gösterilen durum. Başvurusu yoksa null. */
      status,
      application: app
        ? {
            number: app.number,
            category: app.category,
            fullName: app.fullName,
            studentNo: app.studentNo,
            phone: app.phone,
            facultyId: app.facultyId,
            departmentId: app.departmentId,
            classYear: app.classYear,
            gpa: app.gpa,
            githubUsername: app.githubUsername,
            portfolioUrl: app.portfolioUrl,
            experience: app.experience,
            technologies: app.technologies,
            motivation: app.motivation,
            extraAnswers,
            consentVersion: app.consentVersion,
            consentAt: app.consentAt,
            submittedAt: app.submittedAt,
            updatedAt: app.updatedAt,
          }
        : null,
      /** Adayın bu etkinliğe başvurma hakkı: kural alan adı listesidir, boş liste kısıtsız demektir. */
      eligibility: { blocked, domains },
      form: {
        versionId: form.versionId,
        /** Taslak başka bir form sürümünde kaydedilmiş: ekran "yeni sorular var, gözden geçir" der. */
        reviewNeeded,
        fields: form.fields.map(({ key, label, helpText, type, required, options }) => ({
          key,
          label,
          helpText,
          type,
          required,
          options,
        })),
      },
      faculties: await loadFacultyTree(this.db),
      consent: { version: CONSENT.version, text: CONSENT.text },
      transcript,
      documentRequest: request ? { reason: request.reason, expiresAt: request.expiresAt } : null,
      can: {
        edit: canEdit,
        submit: canEdit && (!app || app.status === 'draft'),
        uploadTranscript: writable && editable && !blocked && (state === 'open' || onRequest),
        // Geri çekme görünen duruma göre sorulur: açıklanmamış ret de "değerlendiriliyor" gibi davranır.
        withdraw: writable && status !== null && WITHDRAWABLE.includes(status),
      },
    };
  }

  /** "Başvurularım": kişinin bütün etkinliklerdeki başvuruları, görünen durumlarıyla. */
  async overview(actor: Actor) {
    const [user] = await this.db
      .select({ email: users.email, name: users.name })
      .from(users)
      .where(eq(users.id, actor.userId));
    if (!user) throw notFound('Kullanıcı');
    const now = await databaseNow(this.db);
    const rows = await this.db
      .select({
        eventId: events.id,
        eventName: events.name,
        eventSlug: events.slug,
        year: events.year,
        eventStatus: events.status,
        status: applications.status,
        submittedAt: applications.submittedAt,
        startsAt: eventStages.startsAt,
        endsAt: eventStages.endsAt,
      })
      .from(applications)
      .innerJoin(events, eq(events.id, applications.eventId))
      .leftJoin(eventStages, and(eq(eventStages.eventId, events.id), eq(eventStages.stage, 'application')))
      .where(
        and(eq(applications.applicantId, actor.userId), inArray(events.status, ['published', 'archived'])),
      )
      .orderBy(desc(events.year), desc(applications.createdAt));

    const eventIds = rows.map((row) => row.eventId);
    const publishedRows = eventIds.length
      ? await this.db
          .selectDistinct({ eventId: selectionLists.eventId })
          .from(selectionLists)
          .where(and(inArray(selectionLists.eventId, eventIds), isNotNull(selectionLists.publishedAt)))
      : [];
    const published = new Set(publishedRows.map((row) => row.eventId));

    return {
      email: user.email,
      name: user.name,
      applications: rows.map((row) => ({
        eventId: row.eventId,
        eventName: row.eventName,
        eventSlug: row.eventSlug,
        year: row.year,
        eventStatus: row.eventStatus,
        status: visibleApplicationStatus(row.status, published.has(row.eventId)),
        submittedAt: row.submittedAt,
        windowState: windowState({ startsAt: row.startsAt, endsAt: row.endsAt, now }),
        endsAt: row.endsAt,
      })),
    };
  }

  faculties() {
    return loadFacultyTree(this.db);
  }

  // ---------------------------------------------------------------- taslak

  /**
   * Taslağı kaydeder ya da gönderilmiş başvuruyu günceller. Yalnızca gelen alanlar değişir; boş gelen alan temizlenir.
   * Gönderilmiş başvuruda sonuç hâlâ eksiksiz olmak zorundadır. Doğrulanmış başvuruda doğrulanan bilgiler değişirse
   * doğrulama düşer ve başvuru yeniden kontrol sırasına girer.
   */
  async saveDraft(actor: Actor, eventId: string, input: ApplicationDraftInput) {
    await this.event(this.db, eventId, 'write');
    try {
      return await this.db.transaction(async (tx) => {
        const event = await this.event(tx, eventId, 'write');
        const window = await readApplicationWindow(tx, event.id, { lock: true });
        assertWindowOpen(window);
        const app = await this.ensureOwn(tx, event.id, actor);
        this.assertEditable(app);
        const submitted = app.status !== 'draft';
        const form = submitted
          ? await loadForm(tx, event.id, app.formVersionId)
          : await loadActiveForm(tx, event.id);
        // Ekranda görülen sürüm etkin sürümle aynı olmalı: yoksa kaldırılan sorunun yanıtı sessizce düşer ya da
        // aynı anahtarı kullanan başka bir sorunun yanıtı olarak saklanırdı. Ek soru yanıtı gönderen istek sürümü
        // söylemek zorundadır (söylemezse "form yok" sayılır): eski sayfa yeni soruya yanıt yazamaz.
        const shownVersion =
          input.formVersionId !== undefined
            ? input.formVersionId
            : input.extraAnswers !== undefined
              ? null
              : undefined;
        if (shownVersion !== undefined && shownVersion !== form.versionId) throw staleForm();

        const changes: Partial<typeof applications.$inferInsert> = {};
        for (const key of DRAFT_COLUMNS) {
          if (input[key] !== undefined) Object.assign(changes, { [key]: input[key] });
        }
        if (input.technologies !== undefined) changes.technologies = input.technologies;

        if (input.facultyId !== undefined || input.departmentId !== undefined) {
          const facultyId = input.facultyId !== undefined ? input.facultyId : app.facultyId;
          // Fakülte değişip bölüm gelmediyse eski bölüm yeni fakülteye ait olamaz.
          const departmentId =
            input.departmentId !== undefined
              ? input.departmentId
              : input.facultyId !== app.facultyId
                ? null
                : app.departmentId;
          await this.assertDepartment(tx, facultyId, departmentId);
          changes.facultyId = facultyId;
          changes.departmentId = departmentId;
        }

        if (input.consentVersion === null) {
          changes.consentVersion = null;
          changes.consentAt = null;
        } else if (input.consentVersion !== undefined) {
          if (input.consentVersion !== CONSENT.version) {
            throw invalidFields({
              consentVersion: ['Aydınlatma metni güncellenmiş. Sayfayı yenileyip yeniden onayla.'],
            });
          }
          if (app.consentVersion !== CONSENT.version || !app.consentAt) {
            changes.consentVersion = CONSENT.version;
            changes.consentAt = window.now;
          }
        }

        // Taslak başka bir sürümde kaydedilmişse yalnızca değişmemiş soruların yanıtı yeni sürüme taşınır.
        const stored =
          !submitted && app.formVersionId && app.formVersionId !== form.versionId
            ? carryOverAnswers(
                app.extraAnswers,
                (await loadForm(tx, event.id, app.formVersionId)).fields,
                form.fields,
              )
            : app.extraAnswers;
        const answers = checkAnswers(form.fields, { ...stored, ...input.extraAnswers }, 'draft');
        if (Object.keys(answers.problems).length > 0) throw invalidFields(answers.problems);
        changes.extraAnswers = answers.values;
        if (!submitted) changes.formVersionId = form.versionId;

        if (submitted) {
          const transcript = app.transcriptFileId
            ? await this.transcriptRow(tx, app.transcriptFileId)
            : undefined;
          const problems = completenessProblems({
            application: { ...app, ...changes } as Application,
            transcript,
            form: form.fields,
          });
          if (Object.keys(problems).length > 0) throw invalidFields(problems);
        }

        const verifiedChanged = VERIFIED_FIELDS.some((key) => key in changes && changes[key] !== app[key]);
        if (app.status === 'verified' && verifiedChanged) {
          await moveApplication(
            tx,
            app,
            'submitted',
            actor.userId,
            'Doğrulanan bilgiler değişti; öğrenci durumu yeniden doğrulanacak.',
            { ...changes, studentVerifiedAt: null, studentVerifiedBy: null, verifiedFileId: null },
          );
          await this.record(tx, actor, 'application.verification_dropped', app, { cause: 'fields_changed' });
          return { status: 'submitted' as const, savedAt: window.now };
        }
        await tx.update(applications).set(changes).where(eq(applications.id, app.id));
        return { status: app.status, savedAt: window.now };
      });
    } catch (error) {
      if (isUniqueViolation(error, 'applications_event_student_no_key')) throw studentNoTaken();
      throw error;
    }
  }

  // ---------------------------------------------------------------- transkript

  /**
   * Transkripti yükler ve başvuruya bağlar. Dosya kaydı ile başvuruya bağlanması aynı transaction'dadır:
   * bağlama reddedilirse (süre dolmuş, başvuru kilitli) dosya da diskte kalmaz.
   * Son tarih geçtiyse yalnızca organizatörün açtığı süreli "belgeyi yeniden yükle" talebi olan aday yükleyebilir.
   */
  async uploadTranscript(actor: Actor, eventId: string, upload: UploadedFileData | undefined) {
    await this.event(this.db, eventId, 'write');
    const { file, attached } = await this.files.store(
      actor,
      { eventId, purpose: 'transcript', upload },
      (tx, stored) => this.attachTranscript(tx, actor, eventId, stored),
    );
    return {
      status: attached?.status ?? ('draft' as ApplicationStatus),
      transcript: {
        id: file.id,
        name: file.originalName,
        sizeBytes: file.sizeBytes,
        mimeType: file.mimeType,
        status: file.status,
        receivedAt: file.receivedAt,
      },
    };
  }

  private async attachTranscript(tx: Tx, actor: Actor, eventId: string, file: StoredFile) {
    const event = await this.event(tx, eventId, 'write');
    const window = await readApplicationWindow(tx, event.id, { lock: true });
    const app = await this.ensureOwn(tx, event.id, actor);
    this.assertEditable(app);

    // Süre, dosyanın sunucuya ulaştığı ana göre denetlenir (yükleme yavaş bitse de adayın aleyhine işlemez).
    const request = await this.activeRequest(tx, app.id, file.receivedAt);
    const onRequest = request !== undefined && (app.status === 'submitted' || app.status === 'verified');
    const problem = windowProblem(window, file.receivedAt);
    if (problem && !onRequest) throw problem;

    let status: ApplicationStatus = app.status;
    if (app.status === 'verified') {
      // Onay dosyaya bağlıdır: yeni dosya eski dosyanın onayını taşımaz.
      status = 'submitted';
      await moveApplication(
        tx,
        app,
        'submitted',
        actor.userId,
        'Transkript değişti; öğrenci durumu yeniden doğrulanacak.',
        { transcriptFileId: file.id, studentVerifiedAt: null, studentVerifiedBy: null, verifiedFileId: null },
      );
    } else {
      await tx.update(applications).set({ transcriptFileId: file.id }).where(eq(applications.id, app.id));
    }
    if (request) {
      await tx
        .update(documentRequests)
        .set({ fulfilledAt: window.now })
        .where(eq(documentRequests.id, request.id));
    }
    await this.record(tx, actor, 'application.transcript_uploaded', app, {
      fileId: file.id,
      previousFileId: app.transcriptFileId,
      verificationDropped: app.status === 'verified',
      viaDocumentRequest: Boolean(problem),
    });
    return { status };
  }

  // ---------------------------------------------------------------- gönderme ve geri çekme

  /**
   * Taslağı gönderir: zorunlu alanlar, ek sorular, transkript ve KVKK onayı eksiksiz olmalı. İstek, adayın ekranında
   * görünen form sürümünü taşır; etkin sürüm farklıysa ya da taslak başka bir sürümde kaydedilmişse gönderilmez
   * (aday yeni soruları görüp taslağı o sürümde yeniden kaydetmeli).
   */
  async submit(actor: Actor, eventId: string, input: SubmitApplicationInput) {
    await this.event(this.db, eventId, 'write');
    return this.db.transaction(async (tx) => {
      const event = await this.event(tx, eventId, 'write');
      const window = await readApplicationWindow(tx, event.id, { lock: true });
      assertWindowOpen(window);
      const app = await this.ensureOwn(tx, event.id, actor);
      if (app.status === 'submitted' || app.status === 'verified') {
        throw invalidState('Başvurun zaten gönderildi. Değişiklik yapmak için formu güncelleyebilirsin.');
      }
      this.assertEditable(app);

      const [user] = await tx
        .select({ email: users.email, emailVerified: users.emailVerified })
        .from(users)
        .where(eq(users.id, actor.userId));
      if (!user?.emailVerified) {
        throw invalidState(
          'E-posta adresin doğrulanmadığı için başvuru gönderilemez. E-postana gelen giriş bağlantısıyla oturum aç.',
        );
      }

      const form = await loadActiveForm(tx, event.id);
      if (input.formVersionId !== form.versionId) throw staleForm();
      if (app.formVersionId !== null && app.formVersionId !== form.versionId) throw staleForm();
      const transcript = app.transcriptFileId
        ? await this.transcriptRow(tx, app.transcriptFileId)
        : undefined;
      const problems = completenessProblems({ application: app, transcript, form: form.fields });
      if (Object.keys(problems).length > 0) throw invalidFields(problems);

      const { values } = checkAnswers(form.fields, app.extraAnswers, 'submit');
      await moveApplication(tx, app, 'submitted', actor.userId, null, {
        submittedAt: window.now,
        formVersionId: form.versionId,
        extraAnswers: values,
      });
      await this.record(tx, actor, 'application.submitted', app, { formVersionId: form.versionId });
      await this.mail.enqueue(tx, {
        dedupeKey: `application_received:${app.id}`,
        template: 'application_received',
        to: { userId: actor.userId, email: user.email },
        eventId: event.id,
        data: {
          name: app.fullName ?? '',
          eventName: event.name,
          deadline: window.endsAt ? formatIstanbul(window.endsAt) : '',
          url: `${this.env.APP_URL}/basvuru/${event.id}`,
        },
      });
      return { status: 'submitted' as const, submittedAt: window.now };
    });
  }

  /**
   * Geri çekme. Davet edilmiş aday bu yoldan değil, daveti reddederek çıkar (kabul modülü yönetir).
   * Karar, adaya GÖRÜNEN duruma göre verilir: sonuçlar açıklanmadan asil, yedek ve ret aynı "değerlendiriliyor" görünür
   * ve aynı davranır (hepsi geri çekilir). Gizli sonuca göre dallanan bir cevap ya da durum, reddi sızdırırdı.
   */
  async withdraw(actor: Actor, eventId: string, input: WithdrawApplicationInput) {
    await this.event(this.db, eventId, 'write');
    return this.db.transaction(async (tx) => {
      const event = await this.event(tx, eventId, 'write');
      const app = await this.findOwn(tx, event.id, actor.userId);
      if (!app) throw notFound('Başvuru');
      if (app.status === 'invited') {
        throw invalidState(
          'Davet edildin. Katılmayacaksan e-postandaki davet bağlantısından daveti reddet; başvurun o zaman kapanır.',
        );
      }
      const visible = visibleApplicationStatus(app.status, await resultsPublished(tx, event.id));
      if (!WITHDRAWABLE.includes(visible)) {
        throw invalidState('Başvurun şu anki durumunda geri çekilemez.');
      }
      await moveApplication(tx, app, 'withdrawn', actor.userId, input.reason || null);
      await this.record(tx, actor, 'application.withdrawn', app, { from: app.status });
      return { status: 'withdrawn' as const };
    });
  }

  // ---------------------------------------------------------------- yardımcılar

  /**
   * Etkinlik adayın önüne çıkabilir mi? Taslak "yok" gibi davranır. Yazma yalnızca yayındaki etkinlikte olur;
   * transaction içinde etkinliğin satırı paylaşımlı kilitlenir, arşivleme bitene kadar yazma bekler.
   */
  private async event(db: DbOrTx, eventId: string, access: 'read' | 'write') {
    const query = db
      .select({
        id: events.id,
        slug: events.slug,
        name: events.name,
        year: events.year,
        status: events.status,
      })
      .from(events)
      .where(eq(events.id, eventId));
    const [event] = await (access === 'write' ? query.for('share') : query);
    if (!event || event.status === 'draft') throw notFound('Etkinlik');
    if (access === 'write' && event.status === 'archived') {
      throw invalidState('Arşivlenen etkinlik değiştirilemez.');
    }
    return event;
  }

  private assertEditable(app: Application) {
    if (!isEditableByApplicant(app.status)) throw invalidState(LOCKED_MESSAGE);
  }

  private async findOwn(tx: Tx, eventId: string, userId: string): Promise<Application | undefined> {
    const [app] = await tx
      .select()
      .from(applications)
      .where(and(eq(applications.eventId, eventId), eq(applications.applicantId, userId)))
      .for('update');
    return app;
  }

  /**
   * Kişinin başvurusunu kilitleyerek döndürür; yoksa boş taslak açar. Aynı anda iki istek gelse de tek kayıt oluşur:
   * ikinci INSERT, birincinin sonucunu bekler, çakışınca hiçbir şey yazmaz ve var olan kaydı okur
   * (UNIQUE (etkinlik, aday) kısıtı veritabanında durur).
   * Yeni ve taslak başvuru, etkinliğin e-posta alan adı kuralına bağlıdır (kural ihlalinde hiçbir şey yazılmaz).
   */
  private async ensureOwn(tx: Tx, eventId: string, actor: Actor): Promise<Application> {
    const existing = await this.findOwn(tx, eventId, actor.userId);
    const [user] = await tx.select({ email: users.email }).from(users).where(eq(users.id, actor.userId));
    if (!user) throw notFound('Kullanıcı');
    if (existing) {
      if (existing.status === 'draft') await this.assertEmailAllowed(tx, eventId, user.email);
      return existing;
    }
    await this.assertEmailAllowed(tx, eventId, user.email);
    const [created] = await tx
      .insert(applications)
      .values({ eventId, applicantId: actor.userId, email: user.email })
      .onConflictDoNothing({ target: [applications.eventId, applications.applicantId] })
      .returning();
    if (created) {
      await this.record(tx, actor, 'application.created', created, {});
      return created;
    }
    const raced = await this.findOwn(tx, eventId, actor.userId);
    if (!raced) throw invalidState('Başvuru oluşturulamadı. Yeniden dene.');
    return raced;
  }

  private async allowedDomains(db: DbOrTx, eventId: string): Promise<string[]> {
    const [settings] = await db
      .select({ domains: eventSettings.allowedEmailDomains })
      .from(eventSettings)
      .where(eq(eventSettings.eventId, eventId));
    return settings?.domains ?? [];
  }

  /** Etkinliğin e-posta alan adı kuralı (boş liste = kısıtsız); sunucuda her yeni ya da taslak başvuru yazmasında denetlenir. */
  private async assertEmailAllowed(tx: Tx, eventId: string, email: string) {
    const domains = await this.allowedDomains(tx, eventId);
    if (!emailAllowed(domains, email)) {
      throw new AppError(
        'FORBIDDEN',
        `Bu etkinlik yalnızca şu e-posta adresleriyle başvuru alıyor: ${domains.map((domain) => `@${domain}`).join(', ')}.`,
      );
    }
  }

  /** Bölüm seçilen fakülteye ait ve etkin olmalı. Veritabanı yalnızca ikisi de doluysa ilişkiyi denetler. */
  private async assertDepartment(tx: Tx, facultyId: string | null, departmentId: string | null) {
    if (departmentId && !facultyId) throw invalidFields({ facultyId: ['Önce fakülteyi seç'] });
    if (facultyId) {
      const [faculty] = await tx
        .select({ id: faculties.id })
        .from(faculties)
        .where(and(eq(faculties.id, facultyId), eq(faculties.isActive, true)));
      if (!faculty) throw invalidFields({ facultyId: ['Listeden bir fakülte seç'] });
    }
    if (facultyId && departmentId) {
      const [department] = await tx
        .select({ id: departments.id })
        .from(departments)
        .where(
          and(
            eq(departments.id, departmentId),
            eq(departments.facultyId, facultyId),
            eq(departments.isActive, true),
          ),
        );
      if (!department) throw invalidFields({ departmentId: ['Bu bölüm seçilen fakülteye ait değil'] });
    }
  }

  private async transcriptRow(db: DbOrTx, fileId: string) {
    const [file] = await db
      .select({ status: files.status, deletedAt: files.deletedAt })
      .from(files)
      .where(eq(files.id, fileId));
    return file;
  }

  /** Adaya gösterilen transkript bilgisi: taranmadan açılmaz, reddedilen dosya "reddedildi" görünür. */
  private async transcriptOf(db: DbOrTx, fileId: string) {
    const [file] = await db
      .select({
        id: files.id,
        name: files.originalName,
        sizeBytes: files.sizeBytes,
        mimeType: files.mimeType,
        status: files.status,
        deletedAt: files.deletedAt,
        receivedAt: files.receivedAt,
      })
      .from(files)
      .where(eq(files.id, fileId));
    if (!file) return null;
    const { deletedAt, ...rest } = file;
    return { ...rest, status: deletedAt ? ('rejected' as const) : file.status };
  }

  /**
   * Süresi geçmemiş "belgeyi yeniden yükle" talebi. `at` süre karşılaştırmasının anı.
   * Talep, yeni dosya yüklenince "karşılandı" olur; ama yeni dosya güvenlik taramasından geçemezse (reddedilirse) talep
   * süresi bitene kadar yeniden açık sayılır: aday, ana son tarih geçmiş olsa da kullanılabilir bir dosya yükleyebilir.
   */
  private async activeRequest(db: DbOrTx, applicationId: string, at: Date) {
    const requests = await db
      .select({
        id: documentRequests.id,
        reason: documentRequests.reason,
        expiresAt: documentRequests.expiresAt,
        fulfilledAt: documentRequests.fulfilledAt,
      })
      .from(documentRequests)
      .where(and(eq(documentRequests.applicationId, applicationId), gt(documentRequests.expiresAt, at)))
      .orderBy(desc(documentRequests.createdAt));
    const open = requests.find((request) => !request.fulfilledAt);
    const latest = requests[0];
    if (open || !latest) return open;
    const [current] = await db
      .select({ status: files.status, deletedAt: files.deletedAt })
      .from(applications)
      .innerJoin(files, eq(files.id, applications.transcriptFileId))
      .where(eq(applications.id, applicationId));
    return current && (current.status === 'rejected' || current.deletedAt) ? latest : undefined;
  }

  private record(
    tx: Tx,
    actor: Actor,
    action: string,
    app: Pick<Application, 'id' | 'eventId'>,
    details: Record<string, unknown>,
  ) {
    return this.audit.record(tx, actor, {
      action,
      entityType: 'application',
      entityId: app.id,
      eventId: app.eventId,
      details,
    });
  }
}
