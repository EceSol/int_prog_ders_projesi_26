import {
  APPLICANT_WITHDRAWABLE_STATUSES,
  type ApplicationDraftInput,
  type ApplicationStatus,
  CONSENT,
  visibleApplicationStatus,
  type WithdrawApplicationInput,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNotNull, isNull } from 'drizzle-orm';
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
  checkAnswers,
  completenessProblems,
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
 * Başvuru sahibinin kendi başvurusu: görme, taslak, transkript, gönderme, geri çekme (yönerge §03).
 * Kurallar:
 * - Her yazma, etkinliğin satırını ve başvuru aşamasının satırını paylaşımlı kilitler (arşivleme ve tarih değişikliği
 *   bunları bekler), sonra adayın kendi başvuru satırını kilitler. Kilit sırası hep aynıdır.
 * - Son tarih veritabanının saatiyle denetlenir. Transkriptte ise dosyanın sunucuya TAMAMEN ulaştığı an (receivedAt)
 *   karşılaştırılır: son saniyede ulaşan dosya, işlem birkaç saniye sonra bitse de geçerlidir.
 * - Adaya gösterilen her durum visibleApplicationStatus'tan geçer: sonuçlar açıklanmadan asil, yedek ve ret
 *   "değerlendiriliyor" görünür; bu bilgi hata mesajlarından da sızmaz.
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
    const transcript = app?.transcriptFileId ? await this.transcriptOf(this.db, app.transcriptFileId) : null;
    const request = app ? await this.activeRequest(this.db, app.id, window.now) : undefined;
    const published = await resultsPublished(this.db, event.id);
    const status = app ? visibleApplicationStatus(app.status, published) : null;

    const state = windowState(window);
    const writable = event.status === 'published';
    const editable = !app || isEditableByApplicant(app.status);
    const canEdit = writable && editable && state === 'open';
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
            extraAnswers: app.extraAnswers,
            consentVersion: app.consentVersion,
            consentAt: app.consentAt,
            submittedAt: app.submittedAt,
            updatedAt: app.updatedAt,
          }
        : null,
      form: {
        versionId: form.versionId,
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
        uploadTranscript: writable && editable && (state === 'open' || onRequest),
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

        const answers = checkAnswers(form.fields, { ...app.extraAnswers, ...input.extraAnswers }, 'draft');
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

  /** Taslağı gönderir: zorunlu alanlar, ek sorular, transkript ve KVKK onayı eksiksiz olmalı. */
  async submit(actor: Actor, eventId: string) {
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

  /** Geri çekme. Davet edilmiş aday bu yoldan değil, daveti reddederek çıkar (kabul modülü yönetir). */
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
      // Açıklanmamış ret "değerlendiriliyor" görünür ve geri çekilebilir görünür: hata vererek ret bilgisi sızdırılmaz.
      if (app.status === 'rejected' && !(await resultsPublished(tx, event.id))) {
        return { status: 'in_review' as const };
      }
      if (!WITHDRAWABLE.includes(app.status)) {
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
   */
  private async ensureOwn(tx: Tx, eventId: string, actor: Actor): Promise<Application> {
    const existing = await this.findOwn(tx, eventId, actor.userId);
    if (existing) return existing;
    const [user] = await tx.select({ email: users.email }).from(users).where(eq(users.id, actor.userId));
    if (!user) throw notFound('Kullanıcı');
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

  /** Henüz karşılanmamış, süresi geçmemiş "belgeyi yeniden yükle" talebi. `at` süre karşılaştırmasının anı. */
  private async activeRequest(db: DbOrTx, applicationId: string, at: Date) {
    const [request] = await db
      .select({
        id: documentRequests.id,
        reason: documentRequests.reason,
        expiresAt: documentRequests.expiresAt,
      })
      .from(documentRequests)
      .where(
        and(
          eq(documentRequests.applicationId, applicationId),
          isNull(documentRequests.fulfilledAt),
          gt(documentRequests.expiresAt, at),
        ),
      )
      .orderBy(desc(documentRequests.createdAt))
      .limit(1);
    return request;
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
