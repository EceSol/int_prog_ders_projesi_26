import type { CreateFormVersionInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { notFound } from '../../common/errors/app-error.js';
import { DB, type Db } from '../../db/client.js';
import { applications, formFields, formVersions } from '../../db/schema/index.js';
import { lockEventForWrite } from './application-support.js';

/**
 * Başvuru formunun etkinliğe özel ek soruları. Form sürümlüdür: sürüm hiç değişmez, düzenleme yeni sürüm demektir.
 * Taslaklar etkin sürümü doldurur; gönderilmiş başvuru, gönderildiği sürüme bağlı kalır. Bu yüzden organizatör
 * yarıda bir soruyu değiştirse eski başvurunun yanıtları anlamını yitirmez.
 */
@Injectable()
export class ApplicationFormService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  /** Etkinliğin bütün form sürümleri, en yenisi başta, soruları ve kaç başvurunun doldurduğuyla. */
  async list(eventId: string) {
    const versions = await this.db
      .select()
      .from(formVersions)
      .where(eq(formVersions.eventId, eventId))
      .orderBy(desc(formVersions.version));
    const fields = await this.db
      .select()
      .from(formFields)
      .where(eq(formFields.eventId, eventId))
      .orderBy(asc(formFields.position), asc(formFields.key));
    const used = await this.db
      .select({ versionId: applications.formVersionId, total: count() })
      .from(applications)
      .where(eq(applications.eventId, eventId))
      .groupBy(applications.formVersionId);

    return versions.map((version) => ({
      id: version.id,
      version: version.version,
      isActive: version.isActive,
      createdAt: version.createdAt,
      applicationCount: used.find((row) => row.versionId === version.id)?.total ?? 0,
      fields: fields
        .filter((field) => field.formVersionId === version.id)
        .map(({ key, label, helpText, type, required, options }) => ({
          key,
          label,
          helpText,
          type,
          required,
          options,
        })),
    }));
  }

  /**
   * Yeni sürüm açar (etkin yapmaz). Sürüm numarası etkinlik satırı kilitlenerek verilir: aynı anda iki sürüm aynı numarayı
   * almaz. Kilit altında etkinliğin arşivlenmediği yeniden denetlenir.
   */
  async create(actor: Actor, event: EventContext, input: CreateFormVersionInput) {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [latest] = await tx
        .select({ value: sql<number>`coalesce(max(${formVersions.version}), 0)`.mapWith(Number) })
        .from(formVersions)
        .where(eq(formVersions.eventId, event.id));
      const version = (latest?.value ?? 0) + 1;
      const [created] = await tx
        .insert(formVersions)
        .values({ eventId: event.id, version, createdBy: actor.userId })
        .returning({ id: formVersions.id });
      if (!created) throw new Error('Form sürümü dönmedi');
      if (input.fields.length > 0) {
        await tx.insert(formFields).values(
          input.fields.map((field, position) => ({
            eventId: event.id,
            formVersionId: created.id,
            position,
            ...field,
          })),
        );
      }
      await this.audit.record(tx, actor, {
        action: 'application_form.version_created',
        entityType: 'form_version',
        entityId: created.id,
        eventId: event.id,
        details: { version, fields: input.fields.map((field) => field.key) },
      });
      return { id: created.id, version };
    });
  }

  /** Sürümü etkinleştirir. Etkin sürüm tektir: eskisi aynı transaction'da kapanır (veritabanı da tek etkin sürüme izin verir). */
  async activate(actor: Actor, event: EventContext, versionId: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [target] = await tx
        .select({ id: formVersions.id, version: formVersions.version, isActive: formVersions.isActive })
        .from(formVersions)
        .where(and(eq(formVersions.id, versionId), eq(formVersions.eventId, event.id)));
      if (!target) throw notFound('Form sürümü');
      if (target.isActive) return;
      await tx
        .update(formVersions)
        .set({ isActive: false })
        .where(and(eq(formVersions.eventId, event.id), eq(formVersions.isActive, true)));
      await tx.update(formVersions).set({ isActive: true }).where(eq(formVersions.id, target.id));
      await this.audit.record(tx, actor, {
        action: 'application_form.version_activated',
        entityType: 'form_version',
        entityId: target.id,
        eventId: event.id,
        details: { version: target.version },
      });
    });
  }
}
