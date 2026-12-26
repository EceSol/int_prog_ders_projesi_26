import { serialSchema, type CertificateTemplateInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { invalidState, notFound } from '../../common/errors/app-error.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import {
  awards,
  awardCategories,
  certificates,
  certificateTemplates,
  eventRoles,
  events,
  games,
  participants,
  teamMembers,
  users,
} from '../../db/schema/index.js';
import { AttendanceService } from '../attendance/attendance.service.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { readResultsClock } from '../jury/jury.helpers.js';
import { certificatePdf } from './pdf.js';

type Template = typeof certificateTemplates.$inferSelect;
const fields = {
  id: certificates.id,
  serialNo: certificates.serialNo,
  kind: certificates.kind,
  holderName: certificates.holderName,
  status: certificates.status,
  issuedAt: certificates.issuedAt,
  revokedAt: certificates.revokedAt,
  title: certificateTemplates.title,
  version: certificateTemplates.version,
  eventName: events.name,
  category: awardCategories.name,
  rank: awards.rank,
};

@Injectable()
export class CertificatesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
    private readonly attendance: AttendanceService,
  ) {}

  private records() {
    return this.db
      .select(fields)
      .from(certificates)
      .innerJoin(certificateTemplates, eq(certificateTemplates.id, certificates.templateId))
      .innerJoin(events, eq(events.id, certificates.eventId))
      .leftJoin(awards, eq(awards.id, certificates.awardId))
      .leftJoin(awardCategories, eq(awardCategories.id, awards.categoryId));
  }
  mine(actor: Actor) {
    return this.records().where(eq(certificates.userId, actor.userId)).orderBy(desc(certificates.issuedAt));
  }
  async overview(event: EventContext) {
    const [templates, items] = await Promise.all([
      this.db
        .select()
        .from(certificateTemplates)
        .where(eq(certificateTemplates.eventId, event.id))
        .orderBy(desc(certificateTemplates.version)),
      this.records().where(eq(certificates.eventId, event.id)).orderBy(desc(certificates.issuedAt)),
    ]);
    return { templates, items };
  }
  async template(actor: Actor, event: EventContext, input: CertificateTemplateInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [previous] = await tx
        .select({ version: certificateTemplates.version })
        .from(certificateTemplates)
        .where(and(eq(certificateTemplates.eventId, event.id), eq(certificateTemplates.kind, input.kind)))
        .orderBy(desc(certificateTemplates.version))
        .limit(1);
      const [row] = await tx
        .insert(certificateTemplates)
        .values({ ...input, eventId: event.id, version: (previous?.version ?? 0) + 1 })
        .returning({ id: certificateTemplates.id });
      if (!row) throw new Error('Şablon kaydedilemedi');
      await this.audit.record(tx, actor, {
        eventId: event.id,
        action: 'certificate_template.created',
        entityType: 'certificate_template',
        entityId: row.id,
        details: { kind: input.kind },
      });
      return row;
    });
  }

  private async eligible(tx: Tx, event: EventContext, template: Template) {
    const person = { userId: users.id, holderName: users.name };
    if (template.kind === 'award') {
      if (!(await readResultsClock(tx, event.id)).announced)
        throw invalidState('Ödül belgeleri sonuçlar açıklandıktan sonra verilebilir.');
      return tx
        .select({ ...person, awardId: awards.id })
        .from(awards)
        .innerJoin(games, eq(games.id, awards.gameId))
        .innerJoin(teamMembers, and(eq(teamMembers.teamId, games.teamId), isNull(teamMembers.leftAt)))
        .innerJoin(
          participants,
          and(eq(participants.id, teamMembers.participantId), eq(participants.status, 'active')),
        )
        .innerJoin(users, eq(users.id, participants.userId))
        .where(and(eq(awards.eventId, event.id), eq(users.status, 'active')));
    }
    if (template.kind === 'participant') {
      const summary = await this.attendance.summary(event, tx);
      const threshold = template.minAttendance ?? summary.threshold;
      const passed = new Set(
        summary.items
          .filter((p) => threshold === 0 || (p.rate !== null && p.rate >= threshold))
          .map((p) => p.participantId),
      );
      const rows = await tx
        .select({ ...person, id: participants.id })
        .from(participants)
        .innerJoin(users, eq(users.id, participants.userId))
        .where(
          and(
            eq(participants.eventId, event.id),
            eq(participants.status, 'active'),
            eq(users.status, 'active'),
          ),
        );
      return rows
        .filter((row) => passed.has(row.id))
        .map(({ userId, holderName }) => ({ userId, holderName, awardId: null }));
    }
    const rows = await tx
      .select(person)
      .from(eventRoles)
      .innerJoin(users, eq(users.id, eventRoles.userId))
      .where(
        and(eq(eventRoles.eventId, event.id), eq(eventRoles.role, template.kind), eq(users.status, 'active')),
      );
    return rows.map((row) => ({ ...row, awardId: null }));
  }

  async issue(actor: Actor, event: EventContext, id: string) {
    return this.db.transaction(async (tx) => {
      const current = await lockEventForWrite(tx, event.id);
      if (current.status !== 'published') throw invalidState('Belge vermek için etkinliği yayımla.');
      const [template] = await tx
        .select()
        .from(certificateTemplates)
        .where(and(eq(certificateTemplates.id, id), eq(certificateTemplates.eventId, event.id)));
      if (!template) throw notFound('Şablon');
      const people = await this.eligible(tx, event, template);
      let issued = 0;
      // Benzersizlik etkinlik, kişi, tür ve varsa ödül bazında. İptal de geçmişin parçasıdır.
      for (let offset = 0; offset < people.length; offset += 250) {
        const rows = await tx
          .insert(certificates)
          .values(
            people.slice(offset, offset + 250).map((person) => ({
              ...person,
              templateId: id,
              kind: template.kind,
              eventId: event.id,
              serialNo: randomBytes(16).toString('hex'),
            })),
          )
          .onConflictDoNothing({
            target: [certificates.eventId, certificates.userId, certificates.kind, certificates.awardId],
          })
          .returning({ id: certificates.id });
        issued += rows.length;
      }
      await this.audit.record(tx, actor, {
        eventId: event.id,
        action: 'certificate.issued',
        entityType: 'certificate_template',
        entityId: id,
        details: { eligible: people.length, issued },
      });
      return { issued, eligible: people.length };
    });
  }

  async revoke(actor: Actor, event: EventContext, id: string, reason: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [item] = await tx
        .update(certificates)
        .set({
          status: 'revoked',
          revokedAt: sql`clock_timestamp()`,
          revokedBy: actor.userId,
          revokedReason: reason,
        })
        .where(
          and(eq(certificates.id, id), eq(certificates.eventId, event.id), eq(certificates.status, 'valid')),
        )
        .returning({ id: certificates.id });
      if (!item) throw notFound('Geçerli belge');
      await this.audit.record(tx, actor, {
        eventId: event.id,
        action: 'certificate.revoked',
        entityType: 'certificate',
        entityId: id,
        reason,
      });
    });
  }

  async verify(serial: string) {
    if (!serialSchema.safeParse(serial).success) throw notFound('Belge');
    const [row] = await this.records().where(eq(certificates.serialNo, serial));
    if (!row) throw notFound('Belge');
    const initials = row.holderName
      .trim()
      .split(/\s+/)
      .map((s) => Array.from(s)[0] + '.')
      .join(' ');
    return {
      initials,
      kind: row.kind,
      eventName: row.eventName,
      status: row.status,
      issuedAt: row.issuedAt,
      revokedAt: row.revokedAt,
    };
  }

  async pdf(actor: Actor, id: string) {
    const [record] = await this.db
      .select({ ...fields, body: certificateTemplates.body })
      .from(certificates)
      .innerJoin(certificateTemplates, eq(certificateTemplates.id, certificates.templateId))
      .innerJoin(events, eq(events.id, certificates.eventId))
      .leftJoin(awards, eq(awards.id, certificates.awardId))
      .leftJoin(awardCategories, eq(awardCategories.id, awards.categoryId))
      .where(
        and(eq(certificates.id, id), eq(certificates.userId, actor.userId), eq(certificates.status, 'valid')),
      );
    if (!record) throw notFound('Geçerli belge');
    return certificatePdf(record, this.env.APP_URL);
  }
}
