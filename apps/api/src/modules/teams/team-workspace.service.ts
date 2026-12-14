import type { UpdateTeamDutyInput, UpdateTeamInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, forbidden, notFound } from '../../common/errors/app-error.js';
import { isUniqueViolation } from '../../common/errors/pg-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db, type DbOrTx } from '../../db/client.js';
import { creativeInputs, creativeInputTypes, files, teamMembers, teams } from '../../db/schema/index.js';
import { diffFields } from '../events/changes.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { FilesService, type UploadedFileData } from '../files/files.service.js';
import { findActiveTeam, loadPeople, requireActiveParticipant } from './roster.js';

const NAME_TAKEN = 'Bu takım adı bu etkinlikte kullanılıyor.';

/**
 * Takım alanı (yönerge §10): profil, üyeler ve görevleri, takım üyelerinin yaratıcı girdileri, depo bağlantısı.
 *
 * Yetki her istekte veritabanından okunur: kişi aktif katılımcı olmalı VE aktif bir takım üyeliği taşımalı.
 * Etkinlikten ayrılan ya da takımından çıkarılan kişi, tarayıcısında eski sayfa açık olsa bile buraya giremez.
 * Başka takımın üyesi ya da takımsız katılımcı hiçbir şey göremez: takım kimliği adresten değil üyelikten gelir.
 */
@Injectable()
export class TeamWorkspaceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
    private readonly fileService: FilesService,
  ) {}

  /** Aktif katılımcı ve aktif takım üyeliği; ikisinden biri yoksa içeri alınmaz. */
  private async membership(db: DbOrTx, eventId: string, userId: string) {
    const participant = await requireActiveParticipant(db, eventId, userId);
    const member = await findActiveTeam(db, eventId, participant.id);
    if (!member) throw notFound('Takım');
    return { participantId: participant.id, teamId: member.teamId };
  }

  async get(actor: Actor, event: EventContext) {
    const { participantId, teamId } = await this.membership(this.db, event.id, actor.userId);
    const [now, [team], memberRows, types] = await Promise.all([
      databaseNow(this.db),
      this.db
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
        .where(and(eq(teams.id, teamId), eq(teams.eventId, event.id))),
      this.db
        .select({
          participantId: teamMembers.participantId,
          category: teamMembers.category,
          duty: teamMembers.duty,
        })
        .from(teamMembers)
        .where(and(eq(teamMembers.teamId, teamId), isNull(teamMembers.leftAt))),
      this.db
        .select({
          id: creativeInputTypes.id,
          kind: creativeInputTypes.kind,
          label: creativeInputTypes.label,
          count: creativeInputTypes.count,
        })
        .from(creativeInputTypes)
        .where(eq(creativeInputTypes.eventId, event.id))
        .orderBy(asc(creativeInputTypes.position), asc(creativeInputTypes.id)),
    ]);
    if (!team) throw notFound('Takım');

    const memberIds = memberRows.map((member) => member.participantId);
    // Girdiler yalnızca bu takımın şu an aktif üyelerinin girdileridir; eski üyelerin ya da başka takımların girdisi sorguya girmez.
    const [people, inputs] = await Promise.all([
      loadPeople(this.db, event.id, memberIds),
      this.db
        .select({
          participantId: creativeInputs.participantId,
          typeId: creativeInputs.typeId,
          slot: creativeInputs.slot,
          value: creativeInputs.value,
        })
        .from(creativeInputs)
        .where(and(eq(creativeInputs.eventId, event.id), inArray(creativeInputs.participantId, memberIds)))
        .orderBy(asc(creativeInputs.slot)),
    ]);
    const countOf = new Map(types.map((type) => [type.id, type.count]));

    return {
      now,
      me: participantId,
      team: {
        id: team.id,
        number: team.number,
        name: team.name,
        bio: team.bio,
        repositoryUrl: team.repositoryUrl,
        logo: team.logoFileId ? { fileId: team.logoFileId, status: team.logoStatus } : null,
      },
      members: memberRows
        .map((member) => ({
          participantId: member.participantId,
          fullName: people.get(member.participantId)?.fullName ?? 'Bilinmeyen kişi',
          category: member.category,
          duty: member.duty,
        }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr')),
      types,
      inputs: inputs.filter((input) => input.slot <= (countOf.get(input.typeId) ?? 0)),
    };
  }

  /** Takımın adı, tanıtımı ve depo bağlantısı. Yalnızca kendi takımının üyesi değiştirebilir. */
  async updateProfile(actor: Actor, event: EventContext, patch: UpdateTeamInput) {
    try {
      await this.db.transaction(async (tx) => {
        // Ad etkinlik içinde tekildir: iki takım aynı adı aynı anda alamasın diye etkinlik kilidi alınır.
        await lockEventForWrite(tx, event.id);
        const { teamId } = await this.membership(tx, event.id, actor.userId);
        const [team] = await tx
          .select()
          .from(teams)
          .where(and(eq(teams.id, teamId), eq(teams.eventId, event.id)))
          .for('update');
        if (!team) throw notFound('Takım');
        const change = diffFields(team, patch);
        if (change.isEmpty) return;
        if (change.changed.name !== undefined)
          await this.requireFreeName(tx, event.id, teamId, change.changed.name);
        await tx
          .update(teams)
          .set({ ...change.changed, updatedAt: sql`now()` })
          .where(eq(teams.id, teamId));
        await this.audit.record(tx, actor, {
          action: 'team.updated',
          entityType: 'team',
          entityId: teamId,
          eventId: event.id,
          details: { before: change.before, after: change.after },
        });
      });
    } catch (error) {
      // Büyük/küçük harf ayrımı yapmayan kontrolden geçip ikinci bir yarışta aynı tam ad yazılırsa veritabanı durdurur.
      if (isUniqueViolation(error, 'teams_event_name_key')) {
        throw new AppError('VALIDATION_FAILED', NAME_TAKEN, { name: [NAME_TAKEN] });
      }
      throw error;
    }
  }

  /** Takım arkadaşının görevi (örn. "Oyun mekaniği"). Yalnızca aynı takımın aktif üyeleri için. */
  async updateDuty(actor: Actor, event: EventContext, participantId: string, input: UpdateTeamDutyInput) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const { teamId } = await this.membership(tx, event.id, actor.userId);
      const [member] = await tx
        .select({ id: teamMembers.id, duty: teamMembers.duty })
        .from(teamMembers)
        .where(
          and(
            eq(teamMembers.teamId, teamId),
            eq(teamMembers.participantId, participantId),
            isNull(teamMembers.leftAt),
          ),
        )
        .for('update');
      if (!member) throw notFound('Takım üyesi');
      if (member.duty === input.duty) return;
      await tx.update(teamMembers).set({ duty: input.duty }).where(eq(teamMembers.id, member.id));
      await this.audit.record(tx, actor, {
        action: 'team_member.duty_updated',
        entityType: 'participant',
        entityId: participantId,
        eventId: event.id,
        details: { teamId, before: member.duty, after: input.duty },
      });
    });
  }

  /**
   * Takım logosu: dosya denetlenip karantinaya alınır, takıma aynı işlemde bağlanır. Logo taranıp temiz çıkana
   * kadar gösterilmez; zararlı çıkarsa reddedilir (durumu takım ekranında görünür). Bağlama tek bir koşullu
   * UPDATE'tir: üyelik o anda da aktif değilse hiçbir satır değişmez, dosya kaydı ve diskteki dosya geri alınır.
   */
  async uploadLogo(actor: Actor, event: EventContext, upload: UploadedFileData | undefined) {
    const { participantId, teamId } = await this.membership(this.db, event.id, actor.userId);
    const { file } = await this.fileService.store(
      actor,
      { eventId: event.id, purpose: 'team_logo', upload },
      async (tx, stored) => {
        const attached = await tx
          .update(teams)
          .set({ logoFileId: stored.id, updatedAt: sql`now()` })
          .where(
            and(
              eq(teams.id, teamId),
              eq(teams.eventId, event.id),
              sql`exists (select 1 from ${teamMembers} where ${teamMembers.teamId} = ${teams.id} and ${teamMembers.participantId} = ${participantId} and ${teamMembers.leftAt} is null)`,
            ),
          )
          .returning({ id: teams.id });
        if (attached.length === 0) throw forbidden();
        await this.audit.record(tx, actor, {
          action: 'team.logo_changed',
          entityType: 'team',
          entityId: teamId,
          eventId: event.id,
          details: { fileId: stored.id },
        });
      },
    );
    return { fileId: file.id, status: file.status };
  }

  private async requireFreeName(tx: DbOrTx, eventId: string, teamId: string, name: string) {
    const key = (value: string) => value.trim().toLocaleLowerCase('tr-TR');
    const others = await tx
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(eq(teams.eventId, eventId));
    if (others.some((other) => other.id !== teamId && key(other.name) === key(name))) {
      throw new AppError('VALIDATION_FAILED', NAME_TAKEN, { name: [NAME_TAKEN] });
    }
  }
}
