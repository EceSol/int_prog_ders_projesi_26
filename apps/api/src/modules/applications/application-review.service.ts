import type {
  ApplicationStatus,
  ApplicationsQuery,
  DocumentRequestInput,
  MarkIneligibleInput,
  Page,
  VerifyApplicationInput,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, gt, ilike, isNull, ne, or, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow, formatIstanbul } from '../../common/time.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import {
  applications,
  applicationStatusHistory,
  departments,
  documentRequests,
  events,
  faculties,
  files,
  users,
} from '../../db/schema/index.js';
import { MailService } from '../mail/mail.service.js';
import { dbNow } from './application-rules.js';
import { loadForm, lockEventForWrite, moveApplication } from './application-support.js';

type Application = typeof applications.$inferSelect;

/**
 * Başvurunun "sürümü": organizatörün detay ekranını açtığı anda gördüğü hal. Başvuruyu değiştiren her yazma
 * updatedAt'i yeniler; karar isteği bunu geri gönderir, kilit altında karşılaştırılır.
 */
const revisionOf = (app: Pick<Application, 'updatedAt'>) => app.updatedAt.toISOString();

/** Organizatörün gördüğü durumlar gerçektir: sonuç gizliliği yalnızca adaya gösterilen yüzeyler içindir. */
@Injectable()
export class ApplicationReviewService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly mail: MailService,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- okuma

  /** Başvuru listesi. Taslaklar yalnızca açıkça istenirse görünür: yarım kalmış form değerlendirme sırası değildir. */
  async list(eventId: string, query: ApplicationsQuery): Promise<Page<unknown>> {
    // % ve _ joker karakterdir; yazılan metin düz metin olarak aranır.
    const pattern = query.search ? `%${query.search.replace(/[\\%_]/g, '\\$&')}%` : undefined;
    const where = and(
      eq(applications.eventId, eventId),
      query.status ? eq(applications.status, query.status) : ne(applications.status, 'draft'),
      query.category ? eq(applications.category, query.category) : undefined,
      pattern
        ? or(
            ilike(applications.fullName, pattern),
            ilike(applications.email, pattern),
            ilike(applications.studentNo, pattern),
          )
        : undefined,
    );
    const [items, [total]] = await Promise.all([
      this.db
        .select({
          id: applications.id,
          number: applications.number,
          status: applications.status,
          category: applications.category,
          fullName: applications.fullName,
          email: applications.email,
          studentNo: applications.studentNo,
          classYear: applications.classYear,
          gpa: applications.gpa,
          submittedAt: applications.submittedAt,
          facultyName: faculties.name,
          departmentName: departments.name,
          transcriptStatus: files.status,
          verified: sql<boolean>`${applications.studentVerifiedAt} is not null`,
        })
        .from(applications)
        .leftJoin(faculties, eq(faculties.id, applications.facultyId))
        .leftJoin(departments, eq(departments.id, applications.departmentId))
        .leftJoin(files, eq(files.id, applications.transcriptFileId))
        .where(where)
        .orderBy(asc(applications.number))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      this.db.select({ value: count() }).from(applications).where(where),
    ]);
    return { items, page: query.page, pageSize: query.pageSize, total: total?.value ?? 0 };
  }

  /** Tek başvurunun her şeyi: alanlar, ek yanıtlar, transkript, durum geçmişi ve belge talepleri. */
  async detail(eventId: string, applicationId: string) {
    const [app] = await this.db
      .select()
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.eventId, eventId)));
    if (!app) throw notFound('Başvuru');
    const now = await databaseNow(this.db);

    const [[faculty], [department], [verifier], [transcript], form, history, requests] = await Promise.all([
      app.facultyId
        ? this.db.select({ name: faculties.name }).from(faculties).where(eq(faculties.id, app.facultyId))
        : [],
      app.departmentId
        ? this.db
            .select({ name: departments.name })
            .from(departments)
            .where(eq(departments.id, app.departmentId))
        : [],
      app.studentVerifiedBy
        ? this.db.select({ name: users.name }).from(users).where(eq(users.id, app.studentVerifiedBy))
        : [],
      app.transcriptFileId
        ? this.db
            .select({
              id: files.id,
              name: files.originalName,
              sizeBytes: files.sizeBytes,
              mimeType: files.mimeType,
              status: files.status,
              scanDetail: files.scanDetail,
              receivedAt: files.receivedAt,
              deletedAt: files.deletedAt,
            })
            .from(files)
            .where(eq(files.id, app.transcriptFileId))
        : [],
      loadForm(this.db, eventId, app.formVersionId),
      this.db
        .select({
          id: applicationStatusHistory.id,
          fromStatus: applicationStatusHistory.fromStatus,
          toStatus: applicationStatusHistory.toStatus,
          reason: applicationStatusHistory.reason,
          createdAt: applicationStatusHistory.createdAt,
          actorName: users.name,
        })
        .from(applicationStatusHistory)
        .leftJoin(users, eq(users.id, applicationStatusHistory.actorId))
        .where(eq(applicationStatusHistory.applicationId, app.id))
        .orderBy(asc(applicationStatusHistory.createdAt), asc(applicationStatusHistory.id)),
      this.db
        .select({
          id: documentRequests.id,
          reason: documentRequests.reason,
          expiresAt: documentRequests.expiresAt,
          fulfilledAt: documentRequests.fulfilledAt,
          createdAt: documentRequests.createdAt,
        })
        .from(documentRequests)
        .where(eq(documentRequests.applicationId, app.id))
        .orderBy(desc(documentRequests.createdAt)),
    ]);

    const scanned = transcript?.status === 'clean' && !transcript.deletedAt;
    const reviewable = app.status === 'submitted' || app.status === 'verified';
    const hasOpenRequest = requests.some((request) => !request.fulfilledAt && request.expiresAt > now);
    return {
      now,
      /** Karar isteği (doğrula, uygun değil) bu değeri ve transkriptin kimliğini geri gönderir. */
      revision: revisionOf(app),
      application: {
        id: app.id,
        number: app.number,
        status: app.status,
        category: app.category,
        fullName: app.fullName,
        studentNo: app.studentNo,
        phone: app.phone,
        email: app.email,
        facultyName: faculty?.name ?? null,
        departmentName: department?.name ?? null,
        classYear: app.classYear,
        gpa: app.gpa,
        githubUsername: app.githubUsername,
        portfolioUrl: app.portfolioUrl,
        experience: app.experience,
        technologies: app.technologies,
        motivation: app.motivation,
        consentVersion: app.consentVersion,
        consentAt: app.consentAt,
        submittedAt: app.submittedAt,
        createdAt: app.createdAt,
        updatedAt: app.updatedAt,
        studentVerifiedAt: app.studentVerifiedAt,
        studentVerifiedByName: verifier?.name ?? null,
        verifiedFileId: app.verifiedFileId,
      },
      transcript: transcript
        ? {
            id: transcript.id,
            name: transcript.name,
            sizeBytes: transcript.sizeBytes,
            mimeType: transcript.mimeType,
            status: transcript.deletedAt ? ('rejected' as const) : transcript.status,
            scanDetail: transcript.scanDetail,
            receivedAt: transcript.receivedAt,
          }
        : null,
      /** Ek soruların yanıtları, başvurunun doldurduğu form sürümündeki sırayla. */
      answers: form.fields.map((field) => ({
        key: field.key,
        label: field.label,
        type: field.type,
        value: app.extraAnswers[field.key] ?? null,
      })),
      history,
      documentRequests: requests,
      can: {
        verify: app.status === 'submitted' && scanned,
        ineligible: reviewable,
        requestDocument: reviewable && !hasOpenRequest,
      },
    };
  }

  // ---------------------------------------------------------------- kararlar

  /**
   * Öğrenci durumunu doğrular. Doğrulama, incelenen DOSYAYA ve başvurunun incelenen SÜRÜMÜNE bağlanır: aday bu arada
   * dosyayı, adını, öğrenci numarasını ya da not ortalamasını değiştirdiyse (fileId ya da revision uyuşmuyorsa) reddedilir.
   * Taranmamış ya da zararlı bulunmuş dosya doğrulanamaz.
   */
  async verify(actor: Actor, event: EventContext, applicationId: string, input: VerifyApplicationInput) {
    await this.db.transaction(async (tx) => {
      const app = await this.lock(tx, event.id, applicationId);
      if (app.status === 'verified') throw invalidState('Bu başvuru zaten doğrulanmış.');
      if (app.status !== 'submitted') {
        throw invalidState('Yalnızca gönderilmiş başvurunun öğrenci durumu doğrulanabilir.');
      }
      if (!app.transcriptFileId) throw invalidState('Başvuruda transkript yok.');
      this.assertReviewed(app, input);
      const [file] = await tx
        .select({ status: files.status, deletedAt: files.deletedAt })
        .from(files)
        .where(eq(files.id, app.transcriptFileId));
      if (!file || file.deletedAt || file.status !== 'clean') {
        throw invalidState('Transkript güvenlik taramasından geçmeden doğrulanamaz.');
      }
      await moveApplication(tx, app, 'verified', actor.userId, null, {
        studentVerifiedAt: dbNow,
        studentVerifiedBy: actor.userId,
        verifiedFileId: app.transcriptFileId,
      });
      await this.record(tx, actor, 'application.verified', app, { fileId: app.transcriptFileId });
    });
  }

  /**
   * Başvuru uygun değil: gerekçe zorunludur ve denetim kaydına yazılır. Bu durumdan geri dönüş yoktur. Karar da
   * incelenen dosyaya ve sürüme bağlıdır: aday bilgilerini düzeltmişse kapalı karar, düzeltilmiş hale verilmiş olmaz.
   */
  async markIneligible(actor: Actor, event: EventContext, applicationId: string, input: MarkIneligibleInput) {
    await this.db.transaction(async (tx) => {
      const app = await this.lock(tx, event.id, applicationId);
      if (app.status !== 'submitted' && app.status !== 'verified') {
        throw invalidState('Yalnızca gönderilmiş ya da doğrulanmış başvuru uygun değil işaretlenebilir.');
      }
      this.assertReviewed(app, input);
      await moveApplication(tx, app, 'ineligible', actor.userId, input.reason);
      await this.record(tx, actor, 'application.ineligible', app, { from: app.status }, input.reason);
    });
  }

  /**
   * Tek başvuruya süreli "belgeyi yeniden yükle" talebi. Süre içinde aday, başvuru tarihi geçmiş olsa bile
   * yalnızca transkriptini yükleyebilir; başka bir alanı değiştiremez.
   */
  async requestDocument(
    actor: Actor,
    event: EventContext,
    applicationId: string,
    input: DocumentRequestInput,
  ) {
    return this.db.transaction(async (tx) => {
      const app = await this.lock(tx, event.id, applicationId);
      if (app.status !== 'submitted' && app.status !== 'verified') {
        throw invalidState('Yalnızca gönderilmiş ya da doğrulanmış başvuru için belge istenebilir.');
      }
      const [open] = await tx
        .select({ id: documentRequests.id })
        .from(documentRequests)
        .where(
          and(
            eq(documentRequests.applicationId, app.id),
            isNull(documentRequests.fulfilledAt),
            gt(documentRequests.expiresAt, dbNow),
          ),
        );
      if (open) throw invalidState('Bu başvuru için süresi dolmamış bir belge talebi zaten var.');

      const [request] = await tx
        .insert(documentRequests)
        .values({
          eventId: event.id,
          applicationId: app.id,
          reason: input.reason,
          expiresAt: sql`now() + make_interval(hours => ${input.hours})`,
          createdBy: actor.userId,
        })
        .returning({ id: documentRequests.id, expiresAt: documentRequests.expiresAt });
      if (!request) throw new AppError('INTERNAL', 'Belge talebi oluşturulamadı.');
      await this.record(
        tx,
        actor,
        'application.document_requested',
        app,
        { hours: input.hours },
        input.reason,
      );

      const [row] = await tx
        .select({ userId: users.id, email: users.email, eventName: events.name })
        .from(applications)
        .innerJoin(users, eq(users.id, applications.applicantId))
        .innerJoin(events, eq(events.id, applications.eventId))
        .where(eq(applications.id, app.id));
      if (row) {
        await this.mail.enqueue(tx, {
          dedupeKey: `document_requested:${request.id}`,
          template: 'document_requested',
          to: { userId: row.userId, email: row.email },
          eventId: event.id,
          data: {
            name: app.fullName ?? '',
            eventName: row.eventName,
            reason: input.reason,
            expiresAt: formatIstanbul(request.expiresAt),
            url: `${this.env.APP_URL}/basvuru/${event.id}`,
          },
        });
      }
      return { id: request.id, expiresAt: request.expiresAt };
    });
  }

  // ---------------------------------------------------------------- yardımcılar

  /**
   * Organizatörün karar verdiği dosya ve sürüm, kilit altındaki güncel başvuruyla aynı mı? Değilse karar verilmez:
   * organizatör yeni halini yeniden inceler.
   */
  private assertReviewed(app: Application, input: { fileId: string; revision: string }) {
    if (input.fileId !== app.transcriptFileId) {
      throw conflict('Aday transkripti değiştirmiş. Yeni dosyayı inceleyip yeniden dene.');
    }
    if (input.revision !== revisionOf(app)) {
      throw conflict('Aday başvurusunu sen incelerken güncellemiş. Sayfayı yenileyip yeni halini incele.');
    }
  }

  /**
   * Başvuruyu bu etkinlikte arar ve kilitler: başka etkinliğin başvurusu "yok" gibi davranır. Önce etkinlik satırı
   * kilitlenir ve arşivlenmediği yeniden okunur; yoksa istek erişim kapısından yayındayken geçip kilidi beklerken
   * etkinlik arşivlenebilir ve karar arşivdeki etkinlikte yazılırdı.
   */
  private async lock(tx: Tx, eventId: string, applicationId: string): Promise<Application> {
    await lockEventForWrite(tx, eventId);
    const [app] = await tx
      .select()
      .from(applications)
      .where(and(eq(applications.id, applicationId), eq(applications.eventId, eventId)))
      .for('update');
    if (!app) throw notFound('Başvuru');
    return app;
  }

  private record(
    tx: Tx,
    actor: Actor,
    action: string,
    app: Pick<Application, 'id' | 'eventId'> & { status: ApplicationStatus },
    details: Record<string, unknown>,
    reason?: string,
  ) {
    return this.audit.record(tx, actor, {
      action,
      entityType: 'application',
      entityId: app.id,
      eventId: app.eventId,
      reason,
      details,
    });
  }
}
