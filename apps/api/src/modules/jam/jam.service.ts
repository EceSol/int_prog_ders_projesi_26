import type {
  CreateDeadlineExtensionInput,
  UpdateJamScheduleInput,
  UpdateJamThemeInput,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, max, ne, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow, formatIstanbul } from '../../common/time.js';
import { DB, type Db } from '../../db/client.js';
import {
  deadlineExtensions,
  devlogs,
  gameVersions,
  games,
  jams,
  supportTickets,
  teams,
  teamTasks,
  users,
} from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { effectiveDeadline, findActiveTeam, jamPhase, loadJam } from './jam-rules.js';

const invalidField = (field: string, message: string) =>
  new AppError('VALIDATION_FAILED', message, { [field]: [message] });

/**
 * Jam takvimi, süre uzatma ve organizatörün teslim takibi (yönerge §11, kabul testi 13).
 * Kilit sırası her yerde aynıdır: etkinlik → jam → takım → oyun. Takvimi ve uzatmaları yazan herkes önce etkinlik
 * satırını kilitler; teslim yapan takım da aynı kilitten geçtiği için son tarih değişirken teslim yarışamaz.
 */
@Injectable()
export class JamService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  /**
   * Jam sayfasının verisi. Organizatör bütün uzatmaları görür; katılımcı yalnızca kendi takımının geçerli
   * son tarihini görür. Tema ve yaratıcı girdi alanları buraya konmaz.
   */
  async overview(actor: Actor, event: EventContext) {
    const now = await databaseNow(this.db);
    const jam = await loadJam(this.db, event.id);
    const organizer = actor.isAdmin || event.roles.includes('organizer');
    const member = await findActiveTeam(this.db, actor.userId, event.id);
    const team =
      member && jam
        ? { ...member, ...(await effectiveDeadline(this.db, event.id, member.teamId, jam)) }
        : null;
    const deadline = team?.deadline ?? jam?.submissionDeadline;
    const extensions = organizer && jam ? await this.listExtensions(event.id) : [];
    return {
      now,
      schedule: jam
        ? { startsAt: jam.startsAt, submissionDeadline: jam.submissionDeadline, rules: jam.rules }
        : null,
      phase: jamPhase(jam, deadline, now),
      team: team
        ? {
            id: team.teamId,
            name: team.name,
            number: team.number,
            deadline: team.deadline,
            extended: team.extended,
          }
        : null,
      extensions,
      canManage: organizer,
    };
  }

  async theme(actor: Actor, event: EventContext) {
    const organizer = actor.isAdmin || event.roles.includes('organizer');
    return this.db.transaction(async (tx) => {
      // Okuma ve düzenleme aynı jam satırında sıralanır. Saat kilit alındıktan sonra okunur.
      const [jam] = await tx.select().from(jams).where(eq(jams.eventId, event.id)).for('share');
      const now = await databaseNow(tx);
      const revealed = Boolean(jam?.themeTitle && jam.revealAt <= now);
      const canRead = organizer || revealed;
      return {
        now,
        revealAt: jam && (organizer || jam.themeTitle) ? jam.revealAt : null,
        revealed,
        themeTitle: canRead && jam?.themeTitle ? jam.themeTitle : null,
        themeDescription: canRead && jam?.themeTitle ? jam.themeDescription : null,
      };
    });
  }

  async updateTheme(actor: Actor, eventId: string, input: UpdateJamThemeInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const [jam] = await tx.select().from(jams).where(eq(jams.eventId, eventId)).for('no key update');
      if (!jam) throw invalidState('Önce jam takvimini gir.');

      const now = await databaseNow(tx);
      const revealed = Boolean(jam.themeTitle && jam.revealAt <= now);
      if (revealed && input.revealAt.getTime() !== jam.revealAt.getTime()) {
        throw invalidField('revealAt', 'Açıklanan temanın açıklanma zamanı değiştirilemez.');
      }
      if (!revealed && input.revealAt <= now) {
        throw invalidField('revealAt', 'Açıklanma zamanı gelecekte olmalı.');
      }
      if (input.revealAt >= jam.submissionDeadline) {
        throw invalidField(
          'revealAt',
          `Açıklanma zamanı, teslim son tarihinden (${formatIstanbul(jam.submissionDeadline)}) önce olmalı.`,
        );
      }

      await tx.update(jams).set(input).where(eq(jams.eventId, eventId));
      await this.audit.record(tx, actor, {
        action: 'jam.theme_updated',
        entityType: 'jam',
        entityId: eventId,
        eventId,
        details: { revealAt: input.revealAt, previousRevealAt: jam.themeTitle ? jam.revealAt : null },
      });
      return { now, ...input, revealed };
    });
  }

  private async listExtensions(eventId: string) {
    return this.db
      .select({
        id: deadlineExtensions.id,
        teamId: deadlineExtensions.teamId,
        teamName: teams.name,
        newDeadline: deadlineExtensions.newDeadline,
        reason: deadlineExtensions.reason,
        createdAt: deadlineExtensions.createdAt,
        createdByName: users.name,
      })
      .from(deadlineExtensions)
      .leftJoin(teams, eq(teams.id, deadlineExtensions.teamId))
      .innerJoin(users, eq(users.id, deadlineExtensions.createdBy))
      .where(eq(deadlineExtensions.eventId, eventId))
      .orderBy(desc(deadlineExtensions.createdAt));
  }

  /**
   * Başlangıç, teslim son tarihi ve kurallar. Mevcut bir son tarihi değiştirmek gerekçe ister ve denetim kaydına
   * yazılır: son tarih herkesin teslim hakkını belirler. Tema açıklanma zamanına dokunulmaz; yalnızca ilk kurulumda,
   * tema ayarı yoksa, başlangıçla aynı değer yazılır.
   */
  async updateSchedule(actor: Actor, eventId: string, input: UpdateJamScheduleInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const jam = await loadJam(tx, eventId);
      if (jam && jam.submissionDeadline.getTime() !== input.submissionDeadline.getTime() && !input.reason) {
        throw invalidField('reason', 'Teslim son tarihini değiştirmek için gerekçe yaz.');
      }
      if (jam && jam.revealAt >= input.submissionDeadline) {
        throw invalidField(
          'submissionDeadline',
          `Teslim son tarihi, temanın açıklanma zamanından (${formatIstanbul(jam.revealAt)}) sonra olmalı.`,
        );
      }
      if (jam) {
        await tx
          .update(jams)
          .set({
            startsAt: input.startsAt,
            submissionDeadline: input.submissionDeadline,
            ...(input.rules === undefined ? {} : { rules: input.rules }),
          })
          .where(eq(jams.eventId, eventId));
      } else {
        await tx.insert(jams).values({
          eventId,
          revealAt: input.startsAt,
          startsAt: input.startsAt,
          submissionDeadline: input.submissionDeadline,
          rules: input.rules ?? '',
        });
      }
      await this.audit.record(tx, actor, {
        action: 'jam.schedule_updated',
        entityType: 'jam',
        entityId: eventId,
        eventId,
        reason: input.reason,
        details: {
          startsAt: input.startsAt,
          submissionDeadline: input.submissionDeadline,
          previousStartsAt: jam?.startsAt ?? null,
          previousDeadline: jam?.submissionDeadline ?? null,
        },
      });
      return { startsAt: input.startsAt, submissionDeadline: input.submissionDeadline };
    });
  }

  /**
   * Süre uzatma: bir takıma ya da herkese. Uzatma yalnızca ileri alır ve geri alınamaz (yeni bir uzatma
   * öncekini aşar); her kayıt gerekçeli ve denetim kaydındadır. Yeni son tarih, takımın şimdiki geçerli son
   * tarihinden de, şu andan da sonra olmalıdır.
   */
  async createExtension(actor: Actor, eventId: string, input: CreateDeadlineExtensionInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, eventId);
      const jam = await loadJam(tx, eventId);
      if (!jam) throw invalidState('Önce jam takvimini gir.');
      if (input.teamId) {
        const [team] = await tx
          .select({ id: teams.id })
          .from(teams)
          .where(and(eq(teams.id, input.teamId), eq(teams.eventId, eventId)));
        if (!team) throw notFound('Takım');
      }
      const now = await databaseNow(tx);
      const current = await effectiveDeadline(tx, eventId, input.teamId, jam);
      if (input.newDeadline <= current.deadline) {
        throw invalidField(
          'newDeadline',
          `Yeni son tarih, şimdikinden (${formatIstanbul(current.deadline)}) sonra olmalı.`,
        );
      }
      if (input.newDeadline <= now) throw invalidField('newDeadline', 'Yeni son tarih geçmişte olamaz.');
      const [row] = await tx
        .insert(deadlineExtensions)
        .values({
          eventId,
          teamId: input.teamId,
          newDeadline: input.newDeadline,
          reason: input.reason,
          createdBy: actor.userId,
        })
        .returning();
      if (!row) throw new Error('Uzatma kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'jam.deadline_extended',
        entityType: 'deadline_extension',
        entityId: row.id,
        eventId,
        reason: input.reason,
        details: {
          teamId: input.teamId,
          newDeadline: input.newDeadline,
          previousDeadline: current.deadline,
        },
      });
      return { id: row.id, newDeadline: row.newDeadline };
    });
  }

  /**
   * Organizatörün teslim takibi: her takım için geçerli son tarih ve teslim durumu.
   * submitted: geçerli (geçersiz sayılmayan) bir sürümü var · waiting: teslim yok, süre sürüyor ·
   * late: teslim yok ve takımın son tarihi geçti.
   */
  async submissions(eventId: string) {
    const now = await databaseNow(this.db);
    const jam = await loadJam(this.db, eventId);
    const [teamRows, gameRows, versionRows, extensionRows, taskRows, logRows, ticketRows] = await Promise.all(
      [
        this.db.select().from(teams).where(eq(teams.eventId, eventId)).orderBy(asc(teams.number)),
        this.db.select().from(games).where(eq(games.eventId, eventId)),
        this.db
          .select({
            id: gameVersions.id,
            gameId: gameVersions.gameId,
            version: gameVersions.version,
            status: gameVersions.status,
            isFinal: gameVersions.isFinal,
            isPublished: gameVersions.isPublished,
            submittedAt: gameVersions.submittedAt,
            isPlayableInBrowser: gameVersions.isPlayableInBrowser,
            hasLink: gameVersions.downloadUrl,
          })
          .from(gameVersions)
          .where(eq(gameVersions.eventId, eventId))
          .orderBy(desc(gameVersions.version)),
        this.db
          .select({ teamId: deadlineExtensions.teamId, newDeadline: deadlineExtensions.newDeadline })
          .from(deadlineExtensions)
          .where(eq(deadlineExtensions.eventId, eventId)),
        this.db
          .select({
            teamId: teamTasks.teamId,
            total: count(),
            done: sql`count(*) filter (where ${teamTasks.status} = 'done')`.mapWith(Number),
          })
          .from(teamTasks)
          .where(eq(teamTasks.eventId, eventId))
          .groupBy(teamTasks.teamId),
        this.db
          .select({ teamId: devlogs.teamId, latest: max(devlogs.createdAt) })
          .from(devlogs)
          .where(eq(devlogs.eventId, eventId))
          .groupBy(devlogs.teamId),
        this.db
          .select({ teamId: supportTickets.teamId, open: count() })
          .from(supportTickets)
          .where(and(eq(supportTickets.eventId, eventId), ne(supportTickets.status, 'resolved')))
          .groupBy(supportTickets.teamId),
      ],
    );
    const taskStats = new Map(taskRows.map((row) => [row.teamId, row]));
    const lastLogs = new Map(logRows.map((row) => [row.teamId, row.latest]));
    const openTickets = new Map(ticketRows.map((row) => [row.teamId, row.open]));

    const rows = teamRows.map((team) => {
      const game = gameRows.find((item) => item.teamId === team.id);
      const versions = game ? versionRows.filter((version) => version.gameId === game.id) : [];
      let deadline = jam?.submissionDeadline;
      for (const extension of extensionRows) {
        if (extension.teamId !== null && extension.teamId !== team.id) continue;
        if (deadline && extension.newDeadline > deadline) deadline = extension.newDeadline;
      }
      const extended = Boolean(jam && deadline && deadline > jam.submissionDeadline);
      const valid = versions.some((version) => version.status !== 'invalid');
      // Genel son tarihten sonra, takıma verilen ek süre içinde yapılan teslim.
      const viaExtension = Boolean(
        jam &&
        versions.some(
          (version) => version.status !== 'invalid' && version.submittedAt > jam.submissionDeadline,
        ),
      );
      const state = valid ? 'submitted' : deadline && now > deadline ? 'late' : 'waiting';
      const latest = versions[0];
      return {
        teamId: team.id,
        number: team.number,
        name: team.name,
        repositoryUrl: team.repositoryUrl,
        tasks: { done: taskStats.get(team.id)?.done ?? 0, total: taskStats.get(team.id)?.total ?? 0 },
        latestDevlogAt: lastLogs.get(team.id) ?? null,
        openTickets: openTickets.get(team.id) ?? 0,
        deadline: deadline ?? null,
        extended,
        state,
        viaExtension,
        game: game ? { id: game.id, title: game.title, status: game.status } : null,
        versionCount: versions.length,
        latest: latest
          ? { version: latest.version, status: latest.status, submittedAt: latest.submittedAt }
          : null,
        finalVersion: versions.find((version) => version.isFinal)?.version ?? null,
        publishedVersion: versions.find((version) => version.isPublished)?.version ?? null,
      };
    });
    return {
      now,
      schedule: jam ? { startsAt: jam.startsAt, submissionDeadline: jam.submissionDeadline } : null,
      phase: jamPhase(jam, jam?.submissionDeadline, now),
      summary: {
        total: rows.length,
        submitted: rows.filter((row) => row.state === 'submitted').length,
        waiting: rows.filter((row) => row.state === 'waiting').length,
        late: rows.filter((row) => row.state === 'late').length,
      },
      teams: rows,
    };
  }
}
