import {
  CATEGORY_LABELS,
  type Category,
  type CreateGenerationInput,
  type MoveTeamMemberInput,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, isNull, max, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { conflict, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import {
  files,
  participants,
  teamChanges,
  teamGenerations,
  teamMembers,
  teams,
  users,
} from '../../db/schema/index.js';
import { lockEventForWrite } from '../events/event-lock.js';
import {
  assessRoster,
  describeProblems,
  planTeams,
  type RosterEntry,
  rosterHash,
  type TeamRules,
} from './distribution.js';
import { loadPeople, loadRoster, loadRules } from './roster.js';

const sameRules = (a: TeamRules, b: TeamRules) =>
  a.teamCount === b.teamCount &&
  a.programmersPerTeam === b.programmersPerTeam &&
  a.designersPerTeam === b.designersPerTeam;

const requiredFor = (category: Category, rules: TeamRules) =>
  category === 'programmer' ? rules.programmersPerTeam : rules.designersPerTeam;

/**
 * Takım oluşturma (yönerge §10), organizatör tarafı.
 *
 * Akış: önizleme (yalnızca team_generations'a yazılır) → onay (kilit altında kadro yeniden hesaplanır, takımlar ve
 * üyelikler yazılır) → gerekçeli elle değişiklik. Önizleme ve onayın hepsi etkinlik satırını FOR NO KEY UPDATE ile
 * kilitler; saat ve kadro kilitten sonra okunur. Kadro kurala uymuyorsa hata döner ve hiçbir satır yazılmaz:
 * hesap, yazmadan önce yapılır ve transaction geri alınır.
 */
@Injectable()
export class TeamsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  /** Organizatörün takımlar ekranı: kurallar, uygulanabilirlik, önizleme, takımlar, takımsızlar ve geçmiş. */
  async overview(event: EventContext) {
    const [now, rules, roster, generations, people] = await Promise.all([
      databaseNow(this.db),
      loadRules(this.db, event.id),
      loadRoster(this.db, event.id),
      this.db
        .select({
          id: teamGenerations.id,
          version: teamGenerations.version,
          status: teamGenerations.status,
          seed: teamGenerations.seed,
          rules: teamGenerations.rules,
          rosterHash: teamGenerations.rosterHash,
          preview: teamGenerations.preview,
          createdAt: teamGenerations.createdAt,
          approvedAt: teamGenerations.approvedAt,
          createdByName: users.name,
        })
        .from(teamGenerations)
        .innerJoin(users, eq(users.id, teamGenerations.createdBy))
        .where(eq(teamGenerations.eventId, event.id))
        .orderBy(desc(teamGenerations.version)),
      loadPeople(this.db, event.id),
    ]);

    const assessment = assessRoster(roster, rules);
    const currentHash = rosterHash(roster);
    const approved = generations.find((generation) => generation.status === 'approved');
    const pending = generations.find((generation) => generation.status === 'preview');
    const name = (participantId: string) => people.get(participantId)?.fullName ?? 'Bilinmeyen kişi';

    const teamRows = approved
      ? await this.db
          .select({
            id: teams.id,
            number: teams.number,
            name: teams.name,
            bio: teams.bio,
            repositoryUrl: teams.repositoryUrl,
            logoFileId: teams.logoFileId,
            logoStatus: files.status,
          })
          .from(teams)
          .leftJoin(files, eq(files.id, teams.logoFileId))
          .where(eq(teams.eventId, event.id))
          .orderBy(asc(teams.number))
      : [];
    const memberRows = approved
      ? await this.db
          .select({
            teamId: teamMembers.teamId,
            participantId: teamMembers.participantId,
            category: teamMembers.category,
            duty: teamMembers.duty,
          })
          .from(teamMembers)
          .where(and(eq(teamMembers.eventId, event.id), isNull(teamMembers.leftAt)))
      : [];
    const changeRows = await this.db
      .select({
        id: teamChanges.id,
        participantId: teamChanges.participantId,
        fromTeamId: teamChanges.fromTeamId,
        toTeamId: teamChanges.toTeamId,
        reason: teamChanges.reason,
        createdAt: teamChanges.createdAt,
        changedByName: users.name,
      })
      .from(teamChanges)
      .innerJoin(users, eq(users.id, teamChanges.changedBy))
      .where(eq(teamChanges.eventId, event.id))
      .orderBy(desc(teamChanges.createdAt), desc(teamChanges.id))
      .limit(100);

    const teamName = new Map(teamRows.map((team) => [team.id, team.name]));
    const assigned = new Set(memberRows.map((member) => member.participantId));

    let stale: string | null = null;
    if (pending) {
      if (!sameRules(pending.rules, rules)) {
        stale = 'Takım kuralları önizlemeden sonra değişti. Önizlemeyi yeniden oluştur.';
      } else if (pending.rosterHash !== currentHash) {
        stale = 'Kadro önizlemeden sonra değişti. Önizlemeyi yeniden oluştur.';
      }
    }

    return {
      now,
      rules,
      roster: {
        total: roster.length,
        programmers: assessment.programmers,
        designers: assessment.designers,
      },
      feasibility: {
        feasible: assessment.feasible,
        problems: assessment.problems,
        requiredProgrammers: assessment.requiredProgrammers,
        requiredDesigners: assessment.requiredDesigners,
      },
      approved: Boolean(approved),
      preview: pending
        ? {
            id: pending.id,
            version: pending.version,
            seed: pending.seed,
            createdAt: pending.createdAt,
            stale,
            teams: pending.preview.map((team) => {
              const members = team.participantIds.map((participantId) => ({
                participantId,
                fullName: name(participantId),
                category: people.get(participantId)?.category ?? ('programmer' as Category),
              }));
              return {
                number: team.number,
                members,
                programmers: members.filter((member) => member.category === 'programmer').length,
                designers: members.filter((member) => member.category === 'designer').length,
              };
            }),
          }
        : null,
      teams: teamRows.map((team) => {
        const members = memberRows
          .filter((member) => member.teamId === team.id)
          .map((member) => ({ ...member, fullName: name(member.participantId) }))
          .sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr'));
        const programmers = members.filter((member) => member.category === 'programmer').length;
        const designers = members.filter((member) => member.category === 'designer').length;
        return {
          id: team.id,
          number: team.number,
          name: team.name,
          bio: team.bio,
          repositoryUrl: team.repositoryUrl,
          logo: team.logoFileId ? { fileId: team.logoFileId, status: team.logoStatus } : null,
          members: members.map((member) => ({
            participantId: member.participantId,
            fullName: member.fullName,
            category: member.category,
            duty: member.duty,
          })),
          programmers,
          designers,
          /** Kuralın altında kalan kişi sayısı (kural bozulmuşsa sıfırdan büyük). */
          short: {
            programmers: Math.max(0, rules.programmersPerTeam - programmers),
            designers: Math.max(0, rules.designersPerTeam - designers),
          },
        };
      }),
      unassigned: approved
        ? roster
            .filter((entry) => !assigned.has(entry.participantId))
            .map((entry) => ({
              participantId: entry.participantId,
              fullName: name(entry.participantId),
              category: entry.category,
            }))
            .sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr'))
        : [],
      generations: generations.map((generation) => ({
        id: generation.id,
        version: generation.version,
        status: generation.status,
        seed: generation.seed,
        rules: generation.rules,
        teamCount: generation.preview.length,
        createdAt: generation.createdAt,
        approvedAt: generation.approvedAt,
        createdByName: generation.createdByName,
      })),
      changes: changeRows.map((change) => ({
        id: change.id,
        participantName: name(change.participantId),
        fromTeam: change.fromTeamId ? (teamName.get(change.fromTeamId) ?? null) : null,
        toTeam: change.toTeamId ? (teamName.get(change.toTeamId) ?? null) : null,
        reason: change.reason,
        changedByName: change.changedByName,
        createdAt: change.createdAt,
      })),
    };
  }

  /**
   * Yeni önizleme üretir ("yeniden oluştur" da budur: önceki önizleme geçersiz sayılır, yenisi yeni tohumla gelir).
   * Kadro kurala uymuyorsa neden yazılı hata döner ve hiçbir şey yazılmaz. Takımlar onaylandıysa önizleme açılmaz.
   */
  async createPreview(actor: Actor, event: EventContext, input: CreateGenerationInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      await this.requireNotApproved(tx, event.id);
      const rules = await loadRules(tx, event.id);
      const roster = await loadRoster(tx, event.id);
      const assessment = assessRoster(roster, rules);
      if (!assessment.feasible) throw invalidState(describeProblems(assessment));

      const seed = input.seed ?? randomBytes(8).toString('hex');
      const plan = planTeams(roster, rules, seed);
      await tx
        .update(teamGenerations)
        .set({ status: 'discarded' })
        .where(and(eq(teamGenerations.eventId, event.id), eq(teamGenerations.status, 'preview')));
      const [latest] = await tx
        .select({ version: max(teamGenerations.version) })
        .from(teamGenerations)
        .where(eq(teamGenerations.eventId, event.id));
      const [created] = await tx
        .insert(teamGenerations)
        .values({
          eventId: event.id,
          version: (latest?.version ?? 0) + 1,
          status: 'preview',
          seed,
          rules,
          rosterHash: rosterHash(roster),
          preview: plan,
          createdBy: actor.userId,
        })
        .returning({ id: teamGenerations.id, version: teamGenerations.version });
      if (!created) throw new Error('Önizleme kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'team_generation.previewed',
        entityType: 'team_generation',
        entityId: created.id,
        eventId: event.id,
        details: { version: created.version, seed, participants: roster.length, ...rules },
      });
      return { id: created.id, version: created.version, seed };
    });
  }

  /**
   * Önizlemeyi onaylar. Kadro kilit altında yeniden okunur ve takımlar o kadroyla yeniden hesaplanır; kadro ya da
   * kurallar önizlemeden sonra değiştiyse onay reddedilir. Aynı etkinlik için aynı anda gelen iki onaydan yalnızca
   * biri geçer: ikincisi, ilkinin yazdığı "onaylandı" durumunu görür (veritabanında da tek onaylı nesil kuralı var).
   */
  async approve(actor: Actor, event: EventContext, generationId: string) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [generation] = await tx
        .select()
        .from(teamGenerations)
        .where(and(eq(teamGenerations.id, generationId), eq(teamGenerations.eventId, event.id)))
        .for('update');
      if (!generation) throw notFound('Önizleme');
      if (generation.status === 'approved') throw invalidState('Bu önizleme zaten onaylandı.');
      await this.requireNotApproved(tx, event.id);
      if (generation.status !== 'preview') {
        throw invalidState('Bu önizleme yenisiyle değiştirildi. Güncel önizlemeyi onayla.');
      }

      const rules = await loadRules(tx, event.id);
      const roster = await loadRoster(tx, event.id, true);
      const assessment = assessRoster(roster, rules);
      if (!assessment.feasible) throw invalidState(describeProblems(assessment));
      if (!sameRules(generation.rules, rules)) {
        throw conflict('Takım kuralları değişti. Önizlemeyi yeniden oluşturup onayla.');
      }
      if (generation.rosterHash !== rosterHash(roster)) {
        throw conflict('Kadro değişti. Önizlemeyi yeniden oluşturup onayla.');
      }
      const plan = planTeams(roster, rules, generation.seed);
      if (JSON.stringify(plan) !== JSON.stringify(generation.preview)) {
        throw conflict('Önizleme güncel kadroyla uyuşmuyor. Önizlemeyi yeniden oluşturup onayla.');
      }

      const now = await databaseNow(tx);
      const created = await tx
        .insert(teams)
        .values(
          plan.map((team) => ({
            eventId: event.id,
            generationId: generation.id,
            number: team.number,
            name: `Takım ${team.number}`,
          })),
        )
        .returning({ id: teams.id, number: teams.number });
      const teamByNumber = new Map(created.map((team) => [team.number, team.id]));
      const categoryOf = new Map<string, RosterEntry['category']>(
        roster.map((entry) => [entry.participantId, entry.category]),
      );
      await tx.insert(teamMembers).values(
        plan.flatMap((team) =>
          team.participantIds.map((participantId) => ({
            eventId: event.id,
            teamId: teamByNumber.get(team.number)!,
            participantId,
            category: categoryOf.get(participantId)!,
          })),
        ),
      );
      await tx
        .update(teamGenerations)
        .set({ status: 'approved', approvedBy: actor.userId, approvedAt: now })
        .where(eq(teamGenerations.id, generation.id));
      await this.audit.record(tx, actor, {
        action: 'team_generation.approved',
        entityType: 'team_generation',
        entityId: generation.id,
        eventId: event.id,
        details: { version: generation.version, teams: plan.length, participants: roster.length },
      });
      return { generationId: generation.id, teams: plan.length, participants: roster.length };
    });
  }

  /**
   * Katılımcıyı takımdan takıma taşır; takımı olmayan katılımcıyı (yedekten gelen, takımından çıkarılan) takıma ekler.
   * Gerekçe zorunludur ve `team_changes` geçmişine yazılır. Taşıma, çıkarılan takımı kuralın altına düşürecekse
   * varsayılan olarak REDDEDİLİR; organizatör bunu bilerek yapacaksa `acknowledgeRuleBreak` ile onaylar ve uyarı
   * denetim kaydına da yazılır. Kuralın üstüne çıkmak (fazla kişi) kural bozmak sayılmaz: onayda fazlalık takımlara dağıtılır.
   */
  async moveMember(actor: Actor, event: EventContext, input: MoveTeamMemberInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      // Katılımcı satırı kilitlenir: aynı anda ayrılmakta olan kişi ya önce ayrılır (burada reddedilir) ya da taşıma biter.
      const [participant] = await tx
        .select({ id: participants.id, category: participants.category, status: participants.status })
        .from(participants)
        .where(and(eq(participants.id, input.participantId), eq(participants.eventId, event.id)))
        .for('update');
      if (!participant) throw notFound('Katılımcı');
      if (participant.status !== 'active') {
        throw invalidState('Etkinlikten ayrılan ya da katılımı iptal edilen kişi takıma eklenemez.');
      }
      const [target] = await tx
        .select({ id: teams.id, name: teams.name })
        .from(teams)
        .where(and(eq(teams.id, input.toTeamId), eq(teams.eventId, event.id)));
      if (!target) throw notFound('Takım');

      const [current] = await tx
        .select({ id: teamMembers.id, teamId: teamMembers.teamId })
        .from(teamMembers)
        .where(and(eq(teamMembers.participantId, participant.id), isNull(teamMembers.leftAt)))
        .for('update');
      if (current?.teamId === target.id) throw invalidState(`Katılımcı zaten ${target.name} takımında.`);

      const ruleBreaks: string[] = [];
      if (current) {
        const rules = await loadRules(tx, event.id);
        const required = requiredFor(participant.category, rules);
        const [source] = await tx
          .select({ name: teams.name })
          .from(teams)
          .where(eq(teams.id, current.teamId));
        const [{ total } = { total: 0 }] = await tx
          .select({ total: sql<number>`count(*)::int` })
          .from(teamMembers)
          .where(
            and(
              eq(teamMembers.teamId, current.teamId),
              isNull(teamMembers.leftAt),
              eq(teamMembers.category, participant.category),
            ),
          );
        if (total - 1 < required) {
          ruleBreaks.push(
            `${source?.name ?? 'Takım'} takımında ${CATEGORY_LABELS[participant.category].toLowerCase()} sayısı ` +
              `en az ${required} olmalı; bu taşımadan sonra ${total - 1} kalır.`,
          );
        }
      }
      if (ruleBreaks.length > 0 && !input.acknowledgeRuleBreak) {
        throw invalidState(
          `Bu taşıma takım kuralını bozar. ${ruleBreaks.join(' ')} ` +
            'Yine de taşımak için kuralı bozmayı onaylaman gerekiyor.',
        );
      }

      if (current) {
        await tx
          .update(teamMembers)
          .set({ leftAt: sql`now()` })
          .where(eq(teamMembers.id, current.id));
      }
      await tx.insert(teamMembers).values({
        eventId: event.id,
        teamId: target.id,
        participantId: participant.id,
        category: participant.category,
      });
      await tx.insert(teamChanges).values({
        eventId: event.id,
        participantId: participant.id,
        fromTeamId: current?.teamId ?? null,
        toTeamId: target.id,
        reason: input.reason,
        changedBy: actor.userId,
      });
      await this.audit.record(tx, actor, {
        action: 'team_member.moved',
        entityType: 'participant',
        entityId: participant.id,
        eventId: event.id,
        reason: input.reason,
        details: { fromTeamId: current?.teamId ?? null, toTeamId: target.id, ruleBreaks },
      });
      return { ruleBreaks };
    });
  }

  private async requireNotApproved(tx: Tx, eventId: string) {
    const [approved] = await tx
      .select({ id: teamGenerations.id })
      .from(teamGenerations)
      .where(and(eq(teamGenerations.eventId, eventId), eq(teamGenerations.status, 'approved')));
    if (approved) {
      throw invalidState('Takımlar zaten onaylandı. Değişiklik için üyeleri takımlar arasında taşı.');
    }
  }
}
