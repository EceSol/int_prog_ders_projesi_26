import {
  type AcceptInvitationInput,
  type ApplicationStatus,
  CATEGORIES,
  CATEGORY_LABELS,
  type Category,
  canTransition,
} from '@gamejam/shared';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { Actor } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { QueueService } from '../../common/queue/queue.service.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db, type DbOrTx, type Tx } from '../../db/client.js';
import {
  applications,
  applicationStatusHistory,
  categoryQuotas,
  emailDeliveries,
  eventRoles,
  events,
  eventSettings,
  eventStages,
  invitations,
  participants,
  selectionEntries,
  selectionLists,
  users,
} from '../../db/schema/index.js';
import { type AcceptedDelivery, MailHooks } from '../mail/mail.hooks.js';
import { MailService } from '../mail/mail.service.js';
import type { MailTemplateKey } from '../mail/templates.js';
import { closeActiveMembership } from '../teams/roster.js';
import {
  type AdmissionLimits,
  invitationDue,
  loadLimits,
  REMINDER_BEFORE_MS,
  responseDeadline,
  unsentDue,
  waitlistOpen,
} from './limits.js';

type Who = Pick<Actor, 'userId' | 'requestId'> | null;
type Application = typeof applications.$inferSelect;
type Invitation = typeof invitations.$inferSelect;

const INVITATION_TEMPLATES = ['invitation', 'invitation_activate'] as const;
const WAITLIST_CLOSED = 'Yedek davet tarihi geçti ya da son yanıt tarihine yeterli süre kalmadı.';
const dateText = new Intl.DateTimeFormat('tr-TR', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Europe/Istanbul',
});

/**
 * Kabul, davet ve yedek (yönerge §05). Kurallar:
 * - Yer, davet açıldığı anda kategori kontenjanından koşullu UPDATE ile ayrılır; e-posta beklerken de dolu sayılır.
 *   Kontenjanı aşan davet hiç oluşmaz (kabul testi 02); veritabanı da occupied <= capacity kısıtıyla korur.
 * - Onay süresi davet e-postası SMTP'ye kabul ettirildiği anda başlar (kabul testi 04).
 * - Katılımcı rolü yalnızca onay anında verilir; ret, süre dolması, ayrılma ve iptalde yer aynı transaction'da bırakılır.
 * - Yer açılınca aynı kategorideki sıradaki yedek davet edilir: önce kategori satırı kilitlenir, sonra sıradaki
 *   ilk yedek seçilir. SKIP LOCKED kullanılmaz; aynı anda açılan iki yer iki farklı yedeğe gider.
 * - Kilit sırası hep aynı: davet/başvuru → kontenjan → yedeğin başvurusu. Yedek tarafı yalnızca 'waitlisted' ve
 *   'selected' başvurulara dokunduğu için iki transaction birbirini karşılıklı beklemez.
 * - Davet yalnızca yayındaki etkinlikte açılır; taslak ya da arşivdeki etkinlikte yer ayrılmaz, e-posta gitmez.
 * - Davet e-postası gönderilmeden hemen önce davetin hâlâ geçerli olduğuna bakılır. SMTP kabul ettikten sonra
 *   süreyi başlatan iş ayrı bir transaction'dadır; yarıda kalırsa zamanlı iş tamamlar (recoverResponseWindows).
 */
@Injectable()
export class AdmissionService implements OnModuleInit {
  private readonly logger = new Logger(AdmissionService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly mail: MailService,
    private readonly hooks: MailHooks,
    private readonly queue: QueueService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.hooks.onAccepted([...INVITATION_TEMPLATES], (tx, delivery) =>
      this.startResponseWindow(tx, delivery),
    );
    this.hooks.onBeforeSend([...INVITATION_TEMPLATES], (db, delivery) =>
      this.invitationSendBlock(db, delivery.data),
    );
  }

  // ---------------------------------------------------------------- sonuç açıklama

  /**
   * Sonuçları açıklar: asillere davet, yedeklere ve reddedilenlere sonuç e-postası. Tekrar çağrılabilir
   * (zamanlı iş her dakika dener): davet edilmiş kişi yeniden davet edilmez, e-postalar tekilleştirilir.
   * immediately: organizatör "şimdi açıkla" dedi; açıklanma zamanı şu an olarak kaydedilir.
   */
  async publish(who: Who, eventId: string, immediately: boolean) {
    return this.db.transaction(async (tx) => {
      const [list] = await tx
        .select()
        .from(selectionLists)
        .where(and(eq(selectionLists.eventId, eventId), eq(selectionLists.status, 'final')))
        .for('update');
      if (!list) throw invalidState('Kesinleşmiş bir seçim listesi yok. Önce listeyi kesinleştir.');
      if (!(await this.isPublished(tx, eventId))) {
        throw invalidState('Etkinlik yayında değil; sonuçlar açıklanamaz.');
      }
      if (immediately) {
        await tx
          .update(eventSettings)
          .set({ selectionResultsAt: sql`now()` })
          .where(
            and(
              eq(eventSettings.eventId, eventId),
              or(isNull(eventSettings.selectionResultsAt), sql`${eventSettings.selectionResultsAt} > now()`),
            ),
          );
      }
      const l = await loadLimits(tx, eventId);
      if (!l.selectionResultsAt || l.selectionResultsAt > l.now) {
        throw invalidState('Sonuçların açıklanma zamanı henüz gelmedi.');
      }
      const firstTime = list.publishedAt === null;
      if (firstTime) {
        await tx
          .update(selectionLists)
          .set({ publishedAt: sql`now()` })
          .where(eq(selectionLists.id, list.id));
      }

      const entries = await tx
        .select({ entry: selectionEntries, application: applications })
        .from(selectionEntries)
        .innerJoin(applications, eq(applications.id, selectionEntries.applicationId))
        .where(eq(selectionEntries.listId, list.id))
        .orderBy(asc(selectionEntries.category), asc(selectionEntries.rank));

      let invited = 0;
      let unplaced = 0;
      for (const category of CATEGORIES) {
        const inCategory = entries.filter(({ entry }) => entry.category === category);
        if (inCategory.length === 0) continue;
        await this.lockQuota(tx, eventId, category);
        for (const { application } of inCategory) {
          if (application.status !== 'selected') continue;
          const locked = await this.lockApplication(tx, application.id, ['selected']);
          if (!locked) continue;
          try {
            await this.invite(tx, who, locked);
            invited++;
          } catch (error) {
            const expected =
              error instanceof AppError && ['QUOTA_FULL', 'DEADLINE_PASSED'].includes(error.code);
            if (!expected) throw error;
            unplaced++; // Kontenjan küçültülmüş ya da son yanıt tarihi geçmiş olabilir; organizatör panelde görür.
          }
        }
        invited += (await this.fillSeats(tx, who, eventId, category, l)).length;
        await this.sendResultMails(tx, list.id, category, l);
      }
      if (firstTime) {
        await this.audit.record(tx, who, {
          action: 'selection.results_published',
          entityType: 'selection_list',
          entityId: list.id,
          eventId,
          details: { invited, unplaced },
        });
      }
      return { invited, unplaced };
    });
  }

  /**
   * Yedeklere sıra numarası (panelden açıksa), reddedilenlere nazik ret. E-postalar tekilleştirilir.
   * Sıra, boş yerler doldurulduktan SONRA hâlâ yedekte bekleyenler arasından hesaplanır: listenin ilk yedeği
   * davet edildiyse ikinci yedek "sıran: 1" okur.
   */
  private async sendResultMails(tx: Tx, listId: string, category: Category, l: AdmissionLimits) {
    const current = await tx
      .select({ id: applications.id, status: applications.status })
      .from(selectionEntries)
      .innerJoin(applications, eq(applications.id, selectionEntries.applicationId))
      .where(
        and(
          eq(selectionEntries.listId, listId),
          eq(selectionEntries.category, category),
          inArray(applications.status, ['waitlisted', 'rejected']),
        ),
      )
      .orderBy(asc(selectionEntries.rank));
    let rank = 0;
    for (const application of current) {
      const waitlisted = application.status === 'waitlisted';
      if (waitlisted) rank++;
      await this.mailApplicant(tx, application.id, {
        dedupeKey: `result:${application.id}:${application.status}`,
        template: waitlisted ? 'result_waitlisted' : 'result_rejected',
        data: {
          category: CATEGORY_LABELS[category],
          rankText: waitlisted && l.showWaitlistRank && rank > 0 ? ` (sıran: ${rank})` : '',
          url: this.url('/basvuru'),
        },
      });
    }
  }

  // ---------------------------------------------------------------- davet

  /** Organizatör belirli bir başvuruyu davet eder (asil, yedek ya da süresi dolmuş). */
  async inviteApplication(actor: Actor, eventId: string, applicationId: string) {
    return this.db.transaction(async (tx) => {
      const [peek] = await tx
        .select({ category: applications.category })
        .from(applications)
        .where(and(eq(applications.id, applicationId), eq(applications.eventId, eventId)));
      if (!peek?.category) throw notFound('Başvuru');
      await this.assertPublished(tx, eventId);
      await this.lockQuota(tx, eventId, peek.category); // Kilit sırası: önce kontenjan, sonra başvuru.
      const application = await this.lockApplication(tx, applicationId, [
        'selected',
        'waitlisted',
        'expired',
      ]);
      if (!application) throw invalidState('Bu başvuru davet edilebilecek durumda değil.');
      const l = await loadLimits(tx, eventId); // Saat, kilitler alındıktan sonra okunur.
      if (application.status !== 'selected' && !waitlistOpen(l)) {
        throw new AppError('DEADLINE_PASSED', WAITLIST_CLOSED);
      }
      return this.invite(tx, actor, application, 'Organizatör davet etti');
    });
  }

  /** Elle mod (otomatik yedek daveti kapalıyken): sıradaki yedeği davet eder. */
  async inviteNext(actor: Actor, eventId: string, category: Category) {
    return this.db.transaction(async (tx) => {
      await this.assertPublished(tx, eventId);
      await this.lockQuota(tx, eventId, category);
      const l = await loadLimits(tx, eventId); // Saat, kilit alındıktan sonra okunur.
      if (!waitlistOpen(l)) throw new AppError('DEADLINE_PASSED', WAITLIST_CLOSED);
      const [invitation] = await this.fillSeats(tx, actor, eventId, category, l, { force: true, limit: 1 });
      if (invitation) return invitation;
      const quota = await this.lockQuota(tx, eventId, category);
      if (quota.occupied >= quota.capacity) {
        throw new AppError('QUOTA_FULL', `${CATEGORY_LABELS[category]} kontenjanı dolu.`);
      }
      throw invalidState('Yedek listede davet edilecek kimse kalmadı.');
    });
  }

  /**
   * Boş yerleri sıradaki yedeklerle doldurur. Kategori satırı kilitliyken çalışır: aynı anda açılan iki yer
   * sırayla doldurulur, ikinci transaction ilkinin davet ettiği kişiyi görür ve bir sonrakine geçer.
   * Kontenjan artırıldığında da çağrılır (yedek sırası yürür).
   */
  async fillSeats(
    tx: Tx,
    who: Who,
    eventId: string,
    category: Category,
    l: AdmissionLimits,
    options: { force?: boolean; limit?: number } = {},
  ): Promise<Invitation[]> {
    if (!options.force && !l.autoInviteWaitlist) return [];
    if (!waitlistOpen(l)) return [];
    // Arşivlenmiş (ya da taslağa dönmüş) etkinlikte yer açılsa da yeni davet çıkmaz.
    if (!(await this.isPublished(tx, eventId))) return [];
    const quota = await this.lockQuota(tx, eventId, category);
    // Kilit beklerken yedek süresi kapanmış olabilir: saat yeniden okunur. Kapandıysa yer bırakma (ret, süre
    // dolması, katılım iptali) yine işlenir, yalnızca yerine yeni davet çıkmaz.
    if (!waitlistOpen(await loadLimits(tx, eventId))) {
      if (options.force) throw new AppError('DEADLINE_PASSED', WAITLIST_CLOSED);
      return [];
    }
    const invited: Invitation[] = [];
    let free = quota.capacity - quota.occupied;
    while (free > 0 && (options.limit === undefined || invited.length < options.limit)) {
      const [next] = await tx
        .select({ application: applications })
        .from(selectionEntries)
        .innerJoin(
          selectionLists,
          and(
            eq(selectionLists.id, selectionEntries.listId),
            eq(selectionLists.status, 'final'),
            isNotNull(selectionLists.publishedAt),
          ),
        )
        .innerJoin(applications, eq(applications.id, selectionEntries.applicationId))
        .where(
          and(
            eq(selectionEntries.eventId, eventId),
            eq(selectionEntries.category, category),
            eq(applications.status, 'waitlisted'),
          ),
        )
        .orderBy(asc(selectionEntries.rank))
        .limit(1)
        .for('update', { of: applications });
      if (!next) break;
      try {
        invited.push(
          await this.invite(tx, who, next.application, 'Yer açıldı, yedek listeden sıradaki kişi'),
        );
      } catch (error) {
        // Otomatik doldurma, kendisini çağıran işi (ret, süre dolması, iptal) geri aldırmaz.
        if (options.force || !(error instanceof AppError && error.code === 'DEADLINE_PASSED')) throw error;
        break;
      }
      free--;
    }
    return invited;
  }

  /** Yeri ayırır, başvuruyu "davet edildi" yapar, daveti açar ve e-postayı sıraya koyar. */
  private async invite(tx: Tx, who: Who, application: Application, reason?: string) {
    const category = application.category;
    if (!category) throw invalidState('Başvurunun kategorisi yok.');
    if (!(await this.isPublished(tx, application.eventId))) {
      throw invalidState('Etkinlik yayında değil; davet açılamaz.');
    }
    // Son yanıt anı geçtiyse davetin e-postası zaten gitmez; boşuna yer ayrılmaz. Saat burada, kontenjan ve
    // başvuru kilitleri alındıktan sonra yeniden okunur: kilit beklerken kesim geçmiş olabilir.
    if (unsentDue(await loadLimits(tx, application.eventId))) {
      throw new AppError('DEADLINE_PASSED', 'Son yanıt tarihi geçti; yeni davet açılamaz.');
    }
    const [seat] = await tx
      .update(categoryQuotas)
      .set({ occupied: sql`${categoryQuotas.occupied} + 1` })
      .where(
        and(
          eq(categoryQuotas.eventId, application.eventId),
          eq(categoryQuotas.category, category),
          sql`${categoryQuotas.occupied} < ${categoryQuotas.capacity}`,
        ),
      )
      .returning({ occupied: categoryQuotas.occupied });
    if (!seat) throw new AppError('QUOTA_FULL', `${CATEGORY_LABELS[category]} kontenjanı dolu.`);

    await this.transition(tx, who, application, 'invited', reason);
    const [previous] = await tx
      .select({ attempt: sql<number>`coalesce(max(${invitations.attempt}), 0)`.mapWith(Number) })
      .from(invitations)
      .where(eq(invitations.applicationId, application.id));
    const [invitation] = await tx
      .insert(invitations)
      .values({
        eventId: application.eventId,
        applicationId: application.id,
        attempt: (previous?.attempt ?? 0) + 1,
      })
      .returning();
    if (!invitation) throw new Error('Davet kaydı dönmedi');
    await this.sendInvitationMail(tx, invitation, application, 1);
    await this.audit.record(tx, who, {
      action: 'invitation.created',
      entityType: 'invitation',
      entityId: invitation.id,
      eventId: application.eventId,
      reason,
      details: { applicationId: application.id, attempt: invitation.attempt, category },
    });
    return invitation;
  }

  /**
   * Parolası olmayan kişiye aktivasyon bağlantılı davet gider (önce parolasını belirler); önceki yıllardan
   * hesabı olana yeni hesap açılmaz, giriş bağlantısı gider. E-postada süre "X saat" diye yazılmaz: süre
   * gönderim anında başlar ve son yanıt tarihine göre kısalabilir; kesin son an davet sayfasında görünür.
   */
  private async sendInvitationMail(
    tx: Tx,
    invitation: Invitation,
    application: Application,
    sequence: number,
  ) {
    const [user] = await tx
      .select({ status: users.status })
      .from(users)
      .where(eq(users.id, application.applicantId));
    await this.mailApplicant(tx, application.id, {
      dedupeKey: `invitation:${invitation.id}:${sequence}`,
      template: user?.status === 'pending' ? 'invitation_activate' : 'invitation',
      data: {
        invitationId: invitation.id,
        category: CATEGORY_LABELS[application.category!],
        url: this.url(`/davet/${invitation.id}`),
      },
    });
  }

  /**
   * Davet e-postası SMTP'ye kabul ettirildi: onay süresi kabul anında başlar, hatırlatma zamanlanır.
   * E-posta son yanıt anından sonra kabul edildiyse süre başlamaz; davet zamanlı işte kapanır. Böylece kuyrukta
   * gecikmiş bir e-posta, süresi dolmuş daveti yeniden yanıtlanabilir yapamaz.
   */
  private async startResponseWindow(tx: Tx, delivery: Pick<AcceptedDelivery, 'data' | 'acceptedAt'>) {
    const invitationId = delivery.data.invitationId;
    if (typeof invitationId !== 'string') return;
    const [invitation] = await tx
      .select()
      .from(invitations)
      .where(
        and(eq(invitations.id, invitationId), eq(invitations.status, 'pending'), isNull(invitations.sentAt)),
      )
      .for('update');
    if (!invitation) return; // Süre zaten başlamış (yeniden gönderim) ya da davet kapanmış.
    const l = await loadLimits(tx, invitation.eventId);
    // Yeniden gönderim olduysa süre İLK kabul edilen e-postadan başlar (ilkinin kancası yarıda kalmış olabilir).
    const first = await this.firstAcceptance(tx, invitation.id);
    const sentAt = first && first < delivery.acceptedAt ? first : delivery.acceptedAt;
    if (unsentDue(l, sentAt)) return;
    const expiresAt = responseDeadline(l, sentAt);
    await tx.update(invitations).set({ sentAt, expiresAt }).where(eq(invitations.id, invitation.id));
    await this.scheduleReminder(tx, { ...invitation, expiresAt }, l.now);
  }

  private async isSending(tx: Tx, invitationId: string) {
    const [row] = await tx
      .select({ id: emailDeliveries.id })
      .from(emailDeliveries)
      .where(
        and(
          inArray(emailDeliveries.templateKey, [...INVITATION_TEMPLATES]),
          eq(emailDeliveries.status, 'sending'),
          sql`${emailDeliveries.data} ->> 'invitationId' = ${invitationId}::text`,
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  /** Davet e-postalarından SMTP'nin ilk kabul ettiği an; hiç kabul edilmediyse null. */
  private async firstAcceptance(tx: Tx, invitationId: string): Promise<Date | null> {
    const [first] = await tx
      .select({ acceptedAt: emailDeliveries.acceptedAt })
      .from(emailDeliveries)
      .where(
        and(
          inArray(emailDeliveries.templateKey, [...INVITATION_TEMPLATES]),
          eq(emailDeliveries.status, 'accepted'),
          isNotNull(emailDeliveries.acceptedAt),
          sql`${emailDeliveries.data} ->> 'invitationId' = ${invitationId}::text`,
        ),
      )
      .orderBy(asc(emailDeliveries.acceptedAt))
      .limit(1);
    return first?.acceptedAt ?? null;
  }

  /** Gönderimden hemen önce: davet hâlâ açık mı? Değilse nedenini döner, e-posta gitmez. */
  private async invitationSendBlock(db: DbOrTx, data: Record<string, unknown>): Promise<string | null> {
    const invitationId = data.invitationId;
    if (typeof invitationId !== 'string') return null;
    const [row] = await db
      .select({ invitation: invitations, eventStatus: events.status })
      .from(invitations)
      .innerJoin(events, eq(events.id, invitations.eventId))
      .where(eq(invitations.id, invitationId));
    if (!row || row.invitation.status !== 'pending') return 'Davet artık açık değil; e-posta gönderilmedi.';
    if (row.eventStatus !== 'published') return 'Etkinlik yanıt kabul etmiyor; e-posta gönderilmedi.';
    if (invitationDue(row.invitation, await loadLimits(db, row.invitation.eventId))) {
      return 'Davetin yanıt süresi doldu; e-posta gönderilmedi.';
    }
    return null;
  }

  /**
   * E-postası kabul edildiği hâlde süresi başlamamış davetler (e-posta sonrası iş yarıda kaldıysa). Süre,
   * e-postanın gerçekten kabul edildiği andan başlatılır.
   */
  async recoverResponseWindows() {
    const stuck = await this.db
      .select({ data: emailDeliveries.data, acceptedAt: emailDeliveries.acceptedAt })
      .from(invitations)
      .innerJoin(
        emailDeliveries,
        and(
          inArray(emailDeliveries.templateKey, [...INVITATION_TEMPLATES]),
          eq(emailDeliveries.status, 'accepted'),
          sql`${emailDeliveries.data} ->> 'invitationId' = ${invitations.id}::text`,
        ),
      )
      .where(and(eq(invitations.status, 'pending'), isNull(invitations.sentAt)))
      .orderBy(asc(emailDeliveries.acceptedAt));
    for (const { data, acceptedAt } of stuck) {
      if (!acceptedAt) continue;
      await this.safely('Davet süresi başlatılamadı', () =>
        this.db.transaction((tx) => this.startResponseWindow(tx, { data, acceptedAt })),
      );
    }
  }

  private async scheduleReminder(tx: Tx, invitation: Invitation, now: Date) {
    if (!invitation.expiresAt) return;
    const at = invitation.expiresAt.getTime() - REMINDER_BEFORE_MS;
    if (at <= now.getTime()) return; // Süre bir günden kısaysa ayrıca hatırlatılmaz.
    await this.queue.send(
      tx,
      'invitation.remind',
      { invitationId: invitation.id, deadlineVersion: invitation.deadlineVersion },
      { startAfter: new Date(at) },
    );
  }

  /** Hatırlatma. Süre uzatıldıysa (sürüm değiştiyse) ya da davet yanıtlandıysa eski iş hiçbir şey yapmaz. */
  async remind({ invitationId, deadlineVersion }: { invitationId: string; deadlineVersion: number }) {
    await this.db.transaction(async (tx) => {
      const [invitation] = await tx
        .select()
        .from(invitations)
        .where(
          and(
            eq(invitations.id, invitationId),
            eq(invitations.status, 'pending'),
            eq(invitations.deadlineVersion, deadlineVersion),
            sql`${invitations.expiresAt} > now()`,
          ),
        );
      if (!invitation?.expiresAt) return;
      await this.mailApplicant(tx, invitation.applicationId, {
        dedupeKey: `invitation-reminder:${invitation.id}:${deadlineVersion}`,
        template: 'invitation_reminder',
        data: { expiresAt: dateText.format(invitation.expiresAt), url: this.url(`/davet/${invitation.id}`) },
      });
    });
  }

  /** Gönderilemeyen ya da kaybolan davet e-postasını yeniden sıraya koyar. Süre baştan başlamaz. */
  async resend(actor: Actor, eventId: string, invitationId: string) {
    return this.db.transaction(async (tx) => {
      const { invitation, application } = await this.lockInvitation(tx, invitationId, eventId);
      const l = await loadLimits(tx, eventId);
      if (invitation.status !== 'pending' || invitationDue(invitation, l)) {
        throw invalidState('Yalnızca yanıt bekleyen davetin e-postası yeniden gönderilebilir.');
      }
      const deliveries = await tx
        .select({ status: emailDeliveries.status })
        .from(emailDeliveries)
        .where(
          and(
            inArray(emailDeliveries.templateKey, [...INVITATION_TEMPLATES]),
            sql`${emailDeliveries.data} ->> 'invitationId' = ${invitation.id}::text`,
          ),
        )
        .orderBy(desc(emailDeliveries.createdAt));
      const last = deliveries[0]?.status;
      if (last === 'queued' || last === 'sending') {
        throw invalidState('Davet e-postası zaten gönderilmeyi bekliyor.');
      }
      await this.sendInvitationMail(tx, invitation, application, deliveries.length + 1);
      await this.audit.record(tx, actor, {
        action: 'invitation.resent',
        entityType: 'invitation',
        entityId: invitation.id,
        eventId,
      });
      return { ok: true };
    });
  }

  /** Yanıt süresini uzatır. Sürüm artar: eski hatırlatma işi kendini geçersiz sayar. */
  async extend(
    actor: Actor,
    eventId: string,
    invitationId: string,
    input: { hours: number; reason: string },
  ) {
    return this.db.transaction(async (tx) => {
      const { invitation } = await this.lockInvitation(tx, invitationId, eventId);
      const l = await loadLimits(tx, eventId);
      if (invitation.status !== 'pending' || invitationDue(invitation, l)) {
        throw invalidState('Süresi dolmuş ya da yanıtlanmış davet uzatılamaz.');
      }
      if (!invitation.expiresAt) {
        throw invalidState('Yanıt süresi davet e-postası gönderilince başlar; henüz başlamadı.');
      }
      const [updated] = await tx
        .update(invitations)
        .set({
          expiresAt: sql`${invitations.expiresAt} + make_interval(hours => ${input.hours})`,
          deadlineVersion: sql`${invitations.deadlineVersion} + 1`,
        })
        .where(eq(invitations.id, invitation.id))
        .returning();
      if (!updated) throw new Error('Davet güncellenemedi');
      await this.scheduleReminder(tx, updated, l.now);
      await this.audit.record(tx, actor, {
        action: 'invitation.extended',
        entityType: 'invitation',
        entityId: invitation.id,
        eventId,
        reason: input.reason,
        details: { hours: input.hours, expiresAt: updated.expiresAt?.toISOString() },
      });
      return updated;
    });
  }

  // ---------------------------------------------------------------- yanıt

  /** Daveti kabul eder: başvuru onaylanır, katılımcı kaydı ve rolü aynı anda açılır. */
  async accept(actor: Actor, invitationId: string, input: AcceptInvitationInput) {
    // Şema da bunu ister; servis başka yoldan çağrılsa bile kurallar onaylanmadan katılım açılmaz.
    if (input.acceptRules !== true) throw invalidState('Kuralları ve devam koşulunu onaylaman gerekiyor.');
    return this.db.transaction(async (tx) => {
      const { invitation, application } = await this.lockOwnInvitation(tx, actor, invitationId);
      const l = await loadLimits(tx, invitation.eventId);
      this.assertAnswerable(invitation, l);
      await tx
        .update(invitations)
        .set({ status: 'accepted', respondedAt: sql`now()` })
        .where(eq(invitations.id, invitation.id));
      await this.transition(tx, actor, application, 'confirmed');
      const [participant] = await tx
        .insert(participants)
        .values({
          eventId: application.eventId,
          userId: actor.userId,
          applicationId: application.id,
          category: application.category!,
          confirmedAt: sql`now()`,
        })
        .returning({ id: participants.id });
      if (!participant) throw new Error('Katılımcı kaydı dönmedi');
      await tx
        .insert(eventRoles)
        .values({ eventId: application.eventId, userId: actor.userId, role: 'participant' })
        .onConflictDoNothing();
      await this.mailApplicant(tx, application.id, {
        dedupeKey: `participation:${application.id}`,
        template: 'participation_confirmed',
        data: { url: this.url(`/panel/${application.eventId}`) },
      });
      await this.audit.record(tx, actor, {
        action: 'invitation.accepted',
        entityType: 'invitation',
        entityId: invitation.id,
        eventId: application.eventId,
        details: { participantId: participant.id },
      });
      return { eventId: application.eventId, participantId: participant.id };
    });
  }

  /** Daveti reddeder: yer bırakılır, otomatik moddaysa sıradaki yedek davet edilir. */
  async decline(actor: Actor, invitationId: string) {
    return this.db.transaction(async (tx) => {
      const { invitation, application } = await this.lockOwnInvitation(tx, actor, invitationId);
      const l = await loadLimits(tx, invitation.eventId);
      this.assertAnswerable(invitation, l);
      await tx
        .update(invitations)
        .set({ status: 'declined', respondedAt: sql`now()` })
        .where(eq(invitations.id, invitation.id));
      await this.transition(tx, actor, application, 'declined');
      await this.releaseSeat(tx, application);
      await this.audit.record(tx, actor, {
        action: 'invitation.declined',
        entityType: 'invitation',
        entityId: invitation.id,
        eventId: application.eventId,
      });
      await this.fillSeats(tx, null, application.eventId, application.category!, l);
      return { ok: true };
    });
  }

  private assertAnswerable(invitation: Invitation, l: AdmissionLimits) {
    if (invitation.status !== 'pending') throw invalidState('Bu davet zaten yanıtlanmış ya da kapanmış.');
    if (invitationDue(invitation, l)) throw new AppError('DEADLINE_PASSED', 'Davetin yanıt süresi doldu.');
  }

  // ---------------------------------------------------------------- süre dolumu ve kesim

  /** Süresi dolan daveti kapatır, yeri bırakır, sıradaki yedeği davet eder. Saat yine burada kontrol edilir. */
  async expire(invitationId: string) {
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ invitation: invitations, application: applications })
        .from(invitations)
        .innerJoin(applications, eq(applications.id, invitations.applicationId))
        .where(and(eq(invitations.id, invitationId), eq(invitations.status, 'pending')))
        .for('update', { of: [invitations, applications] });
      if (!row) return;
      const { invitation, application } = row;
      const l = await loadLimits(tx, invitation.eventId);
      if (!invitationDue(invitation, l)) return;
      const neverSent = invitation.sentAt === null;
      if (neverSent) {
        // E-postası şu an gönderiliyorsa beklenir: SMTP zamanında kabul etmiş olabilir. Gönderim yarıda
        // kaldıysa kayıt yarım saat içinde "belirsiz" olur ve davet ondan sonraki taramada kapanır.
        if (await this.isSending(tx, invitation.id)) return;
        // E-posta son yanıt anından önce kabul edilmiş ama süreyi başlatan iş henüz yapılmamış olabilir
        // (kurtarma taramasından sonra kabul edildi). O zaman davet kapanmaz, süresi kabul anından başlar.
        const accepted = await this.firstAcceptance(tx, invitation.id);
        if (accepted && !unsentDue(l, accepted)) {
          await this.startResponseWindow(tx, { data: { invitationId: invitation.id }, acceptedAt: accepted });
          return;
        }
      }
      await tx.update(invitations).set({ status: 'expired' }).where(eq(invitations.id, invitation.id));
      await this.transition(
        tx,
        null,
        application,
        'expired',
        neverSent ? 'Davet e-postası son yanıt tarihine kadar ulaştırılamadı' : 'Yanıt süresi doldu',
      );
      await this.releaseSeat(tx, application);
      await this.audit.record(tx, null, {
        action: 'invitation.expired',
        entityType: 'invitation',
        entityId: invitation.id,
        eventId: invitation.eventId,
        details: { neverSent },
      });
      await this.fillSeats(tx, null, invitation.eventId, application.category!, l);
    });
  }

  /** Yedek kesim tarihi geçti: kalan yedekler "kontenjan doldu" olur ve bilgilendirilir. */
  async closeWaitlist(eventId: string) {
    await this.db.transaction(async (tx) => {
      const waiting = await tx
        .select()
        .from(applications)
        .where(and(eq(applications.eventId, eventId), eq(applications.status, 'waitlisted')))
        .for('update');
      if (waiting.length === 0) return;
      const l = await loadLimits(tx, eventId); // Saat, kilitten sonra okunur.
      if (!l.waitlistCutoff || l.now < l.waitlistCutoff) return;
      for (const application of waiting) {
        await this.transition(
          tx,
          null,
          application,
          'quota_filled',
          'Yedek davet tarihi geçti, kontenjan doldu',
        );
        await this.mailApplicant(tx, application.id, {
          dedupeKey: `waitlist-closed:${application.id}`,
          template: 'waitlist_closed',
          data: {},
        });
      }
      await this.audit.record(tx, null, {
        action: 'waitlist.closed',
        entityType: 'event',
        entityId: eventId,
        eventId,
        details: { count: waiting.length },
      });
    });
  }

  /** Zamanlı iş (dakikada bir): açıklama zamanı gelen sonuçlar, süresi dolan davetler, kesimi geçen yedekler. */
  async tick() {
    const due = await this.db
      .selectDistinct({ eventId: selectionLists.eventId })
      .from(selectionLists)
      .innerJoin(eventSettings, eq(eventSettings.eventId, selectionLists.eventId))
      .innerJoin(events, eq(events.id, selectionLists.eventId))
      .where(
        and(
          eq(selectionLists.status, 'final'),
          isNull(selectionLists.publishedAt),
          lte(eventSettings.selectionResultsAt, sql`now()`),
          eq(events.status, 'published'),
        ),
      );
    for (const { eventId } of due) {
      await this.safely('Sonuç açıklanamadı', () => this.publish(null, eventId, false));
    }

    await this.recoverResponseWindows(); // Önce: e-postası gitmiş davet "hiç gönderilmedi" diye kapanmasın.

    const expiring = await this.db
      .select({ id: invitations.id })
      .from(invitations)
      .where(
        and(
          eq(invitations.status, 'pending'),
          or(lte(invitations.expiresAt, sql`now()`), isNull(invitations.sentAt)),
        ),
      );
    for (const { id } of expiring) await this.safely('Davet kapatılamadı', () => this.expire(id));

    const closing = await this.db
      .selectDistinct({ eventId: applications.eventId })
      .from(applications)
      .innerJoin(eventSettings, eq(eventSettings.eventId, applications.eventId))
      .leftJoin(
        eventStages,
        and(eq(eventStages.eventId, applications.eventId), eq(eventStages.stage, 'training')),
      )
      .where(
        and(
          eq(applications.status, 'waitlisted'),
          sql`coalesce(${eventSettings.lastWaitlistInviteAt}, ${eventStages.startsAt}) <= now()`,
          sql`exists (select 1 from ${selectionLists} where ${selectionLists.eventId} = ${applications.eventId} and ${selectionLists.publishedAt} is not null)`,
        ),
      );
    for (const { eventId } of closing) {
      await this.safely('Yedek listesi kapatılamadı', () => this.closeWaitlist(eventId));
    }
  }

  private async safely(message: string, work: () => Promise<unknown>) {
    try {
      await work();
    } catch (error) {
      this.logger.error({ err: error }, message); // Bir etkinlikteki hata ötekileri bekletmez.
    }
  }

  // ---------------------------------------------------------------- onaydan sonra çıkış

  /** Katılımcı kendisi ayrılır. Yer, kesim tarihinden önceyse yedeğe geçer; yoklama geçmişi silinmez. */
  async leave(actor: Actor, eventId: string, reason: string) {
    return this.db.transaction(async (tx) => {
      const [participant] = await tx
        .select()
        .from(participants)
        .where(
          and(
            eq(participants.eventId, eventId),
            eq(participants.userId, actor.userId),
            eq(participants.status, 'active'),
          ),
        )
        .for('update');
      if (!participant) throw notFound('Katılım');
      await this.endParticipation(tx, actor, participant, 'left', reason || undefined);
      return { ok: true };
    });
  }

  /** Organizatör, onaylamış bir katılımcının katılımını gerekçeyle iptal eder. */
  async cancelParticipant(actor: Actor, eventId: string, participantId: string, reason: string) {
    return this.db.transaction(async (tx) => {
      const [participant] = await tx
        .select()
        .from(participants)
        .where(and(eq(participants.id, participantId), eq(participants.eventId, eventId)))
        .for('update');
      if (!participant) throw notFound('Katılımcı');
      if (participant.status !== 'active') throw invalidState('Bu katılım zaten sona ermiş.');
      await this.endParticipation(tx, actor, participant, 'cancelled', reason);
      return { ok: true };
    });
  }

  /** Durum, rol ve ayrılmış yer aynı transaction'da kalkar. Rol her istekte okunduğu için anında geçerli olur. */
  private async endParticipation(
    tx: Tx,
    actor: Actor,
    participant: typeof participants.$inferSelect,
    to: 'left' | 'cancelled',
    reason: string | undefined,
  ) {
    const application = await this.lockApplication(tx, participant.applicationId, ['confirmed']);
    if (!application) throw conflict('Başvuru bu sırada değişti. Sayfayı yenileyip yeniden dene.');
    await tx
      .update(participants)
      .set({ status: to, endedAt: sql`now()` })
      .where(eq(participants.id, participant.id));
    await this.transition(tx, actor, application, to, reason);
    // Takımdaki aktif üyelik de aynı işlemde kapanır: ayrılan kişi takım alanından ve takım listesinden düşer.
    await closeActiveMembership(
      tx,
      actor,
      participant,
      to === 'left'
        ? `Katılımcı etkinlikten ayrıldı.${reason ? ` ${reason}` : ''}`
        : `Katılım iptal edildi. ${reason ?? ''}`.trim(),
    );
    await tx
      .delete(eventRoles)
      .where(
        and(
          eq(eventRoles.eventId, participant.eventId),
          eq(eventRoles.userId, participant.userId),
          eq(eventRoles.role, 'participant'),
        ),
      );
    await this.releaseSeat(tx, application);
    await this.audit.record(tx, actor, {
      action: to === 'left' ? 'participant.left' : 'participant.cancelled',
      entityType: 'participant',
      entityId: participant.id,
      eventId: participant.eventId,
      reason,
    });
    const l = await loadLimits(tx, participant.eventId);
    await this.fillSeats(tx, null, participant.eventId, participant.category, l);
  }

  // ---------------------------------------------------------------- yardımcılar

  private async transition(
    tx: Tx,
    who: Who,
    application: Pick<Application, 'id' | 'eventId' | 'status'>,
    to: ApplicationStatus,
    reason?: string,
  ) {
    if (!canTransition(application.status, to)) throw invalidState('Başvuru bu duruma geçemez.');
    const [row] = await tx
      .update(applications)
      .set({ status: to })
      .where(and(eq(applications.id, application.id), eq(applications.status, application.status)))
      .returning({ id: applications.id });
    if (!row) throw conflict('Başvuru bu sırada değişti. Sayfayı yenileyip yeniden dene.');
    await tx.insert(applicationStatusHistory).values({
      eventId: application.eventId,
      applicationId: application.id,
      fromStatus: application.status,
      toStatus: to,
      actorId: who?.userId ?? null,
      reason: reason ?? null,
    });
  }

  private async releaseSeat(tx: Tx, application: Pick<Application, 'eventId' | 'category'>) {
    await tx
      .update(categoryQuotas)
      .set({ occupied: sql`${categoryQuotas.occupied} - 1` })
      .where(
        and(
          eq(categoryQuotas.eventId, application.eventId),
          eq(categoryQuotas.category, application.category!),
          sql`${categoryQuotas.occupied} > 0`,
        ),
      );
  }

  private async lockQuota(tx: Tx, eventId: string, category: Category) {
    const [quota] = await tx
      .select()
      .from(categoryQuotas)
      .where(and(eq(categoryQuotas.eventId, eventId), eq(categoryQuotas.category, category)))
      .for('update');
    if (!quota) throw invalidState(`${CATEGORY_LABELS[category]} kontenjanı tanımlanmamış.`);
    return quota;
  }

  private async lockApplication(tx: Tx, id: string, statuses: ApplicationStatus[]) {
    const [application] = await tx
      .select()
      .from(applications)
      .where(and(eq(applications.id, id), inArray(applications.status, statuses)))
      .for('update');
    return application;
  }

  private async lockInvitation(tx: Tx, invitationId: string, eventId: string) {
    const [row] = await tx
      .select({ invitation: invitations, application: applications })
      .from(invitations)
      .innerJoin(applications, eq(applications.id, invitations.applicationId))
      .where(and(eq(invitations.id, invitationId), eq(invitations.eventId, eventId)))
      .for('update', { of: [invitations, applications] });
    if (!row) throw notFound('Davet');
    return row;
  }

  /** Davet yalnızca sahibine açık; başkasınınki "yok" gibi görünür. Etkinlik yayında olmalı. */
  private async lockOwnInvitation(tx: Tx, actor: Actor, invitationId: string) {
    const [row] = await tx
      .select({ invitation: invitations, application: applications, eventStatus: events.status })
      .from(invitations)
      .innerJoin(applications, eq(applications.id, invitations.applicationId))
      .innerJoin(events, eq(events.id, invitations.eventId))
      .where(eq(invitations.id, invitationId))
      .for('update', { of: [invitations, applications] });
    if (!row || row.application.applicantId !== actor.userId) throw notFound('Davet');
    if (row.eventStatus !== 'published') throw invalidState('Bu etkinlik artık yanıt kabul etmiyor.');
    return row;
  }

  /**
   * Etkinlik yayında mı? Satır bilerek kilitlenmez: etkinlik modülü önce etkinliği sonra kontenjanı kilitler,
   * burada ise kontenjan çoktan kilitli olabilir; ters sıra kilitlenmeye yol açar. Arşivleme ile aynı anda
   * açılan nadir bir davet zararsızdır: yanıt kabul edilmez (lockOwnInvitation), e-postası gitmez
   * (invitationSendBlock), süresi dolunca yeri bırakılır ve arşivdeki etkinlikte yerine kimse çağrılmaz.
   */
  private async isPublished(tx: Tx, eventId: string) {
    const [event] = await tx.select({ status: events.status }).from(events).where(eq(events.id, eventId));
    return event?.status === 'published';
  }

  private async assertPublished(tx: Tx, eventId: string) {
    const [list] = await tx
      .select({ id: selectionLists.id })
      .from(selectionLists)
      .where(and(eq(selectionLists.eventId, eventId), isNotNull(selectionLists.publishedAt)))
      .limit(1);
    if (!list) throw invalidState('Sonuçlar henüz açıklanmadı.');
  }

  /** Başvuru sahibine e-posta: adı başvurudan, adresi hesabından, etkinlik adı etkinlikten. */
  private async mailApplicant(
    tx: Tx,
    applicationId: string,
    mail: { dedupeKey: string; template: MailTemplateKey; data: Record<string, string | number> },
  ) {
    const [row] = await tx
      .select({
        userId: users.id,
        email: users.email,
        fullName: applications.fullName,
        eventId: events.id,
        eventName: events.name,
      })
      .from(applications)
      .innerJoin(users, eq(users.id, applications.applicantId))
      .innerJoin(events, eq(events.id, applications.eventId))
      .where(eq(applications.id, applicationId));
    if (!row) throw notFound('Başvuru');
    await this.mail.enqueue(tx, {
      dedupeKey: mail.dedupeKey,
      template: mail.template,
      to: { userId: row.userId, email: row.email },
      eventId: row.eventId,
      data: { name: row.fullName ?? '', eventName: row.eventName, ...mail.data },
    });
  }

  private url(path: string) {
    return `${this.env.APP_URL}${path}`;
  }
}
