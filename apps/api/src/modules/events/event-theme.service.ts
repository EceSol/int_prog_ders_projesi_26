import type { CreateThemeInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, max, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, notFound } from '../../common/errors/app-error.js';
import { DB, type Db, type Tx } from '../../db/client.js';
import { eventSettings, files, themeVersions, users } from '../../db/schema/index.js';
import { lockEventForWrite } from './event-lock.js';

const IMAGE_FIELDS = ['logoFileId', 'coverFileId', 'backgroundFileId'] as const;

/**
 * Görsel tema sürümleri. Bir sürüm yazıldıktan sonra değişmez (veritabanı tetikleyicisi de reddeder):
 * "değişiklik" yeni sürüm açmaktır, eski sürüme dönmek de yalnızca hangisinin geçerli olduğunu değiştirir.
 */
@Injectable()
export class EventThemeService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  async list(event: EventContext) {
    const [[settings], versions] = await Promise.all([
      this.db
        .select({ activeThemeVersionId: eventSettings.activeThemeVersionId })
        .from(eventSettings)
        .where(eq(eventSettings.eventId, event.id)),
      this.db
        .select({
          id: themeVersions.id,
          version: themeVersions.version,
          tokens: themeVersions.tokens,
          logoFileId: themeVersions.logoFileId,
          coverFileId: themeVersions.coverFileId,
          backgroundFileId: themeVersions.backgroundFileId,
          createdAt: themeVersions.createdAt,
          createdByName: users.name,
        })
        .from(themeVersions)
        .leftJoin(users, eq(users.id, themeVersions.createdBy))
        .where(eq(themeVersions.eventId, event.id))
        .orderBy(desc(themeVersions.version)),
    ]);
    const activeId = settings?.activeThemeVersionId ?? null;
    return { activeId, items: versions.map((version) => ({ ...version, active: version.id === activeId })) };
  }

  async create(
    actor: Actor,
    event: EventContext,
    input: CreateThemeInput,
  ): Promise<{ id: string; version: number }> {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      await this.lockSettings(tx, event.id);
      await this.requireThemeImages(tx, event.id, input);

      const { logoFileId, coverFileId, backgroundFileId, ...tokens } = input;
      // Ayar satırı kilitli olduğu için aynı anda iki sürüm aynı numarayı almaz.
      const [latest] = await tx
        .select({ value: max(themeVersions.version) })
        .from(themeVersions)
        .where(eq(themeVersions.eventId, event.id));
      const version = (latest?.value ?? 0) + 1;
      const [created] = await tx
        .insert(themeVersions)
        .values({
          eventId: event.id,
          version,
          tokens,
          logoFileId,
          coverFileId,
          backgroundFileId,
          createdBy: actor.userId,
        })
        .returning({ id: themeVersions.id });
      if (!created) throw new Error('Tema sürümü kaydı dönmedi');
      await tx
        .update(eventSettings)
        .set({ activeThemeVersionId: created.id, updatedAt: sql`now()` })
        .where(eq(eventSettings.eventId, event.id));
      await this.audit.record(tx, actor, {
        action: 'theme.created',
        entityType: 'theme_version',
        entityId: created.id,
        eventId: event.id,
        details: { version },
      });
      return { id: created.id, version };
    });
  }

  /** Eski sürüme dönmek: sürüm satırı değişmez, yalnızca etkinliğin geçerli sürümü olarak işaretlenir. */
  async activate(actor: Actor, event: EventContext, themeId: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const settings = await this.lockSettings(tx, event.id);
      const [theme] = await tx
        .select({ id: themeVersions.id, version: themeVersions.version })
        .from(themeVersions)
        .where(and(eq(themeVersions.id, themeId), eq(themeVersions.eventId, event.id)));
      if (!theme) throw notFound('Tema sürümü');
      if (settings.activeThemeVersionId === theme.id) return;
      await tx
        .update(eventSettings)
        .set({ activeThemeVersionId: theme.id, updatedAt: sql`now()` })
        .where(eq(eventSettings.eventId, event.id));
      await this.audit.record(tx, actor, {
        action: 'theme.activated',
        entityType: 'theme_version',
        entityId: theme.id,
        eventId: event.id,
        details: { version: theme.version },
      });
    });
  }

  private async lockSettings(tx: Tx, eventId: string) {
    const [settings] = await tx
      .select({ activeThemeVersionId: eventSettings.activeThemeVersionId })
      .from(eventSettings)
      .where(eq(eventSettings.eventId, eventId))
      .for('update');
    if (!settings) throw notFound('Etkinlik ayarları');
    return settings;
  }

  /** Görsel kimliği verilmişse o etkinliğin, taraması bitmiş bir tema görseli olmalı. */
  private async requireThemeImages(tx: Tx, eventId: string, input: CreateThemeInput) {
    // Kimlikler küçük harfe çevrilir: şema büyük harfli UUID'yi de kabul eder, PostgreSQL ise küçük harfle döndürür.
    const requestedId = (field: (typeof IMAGE_FIELDS)[number]) => input[field]?.toLowerCase();
    const requested = IMAGE_FIELDS.flatMap((field) => requestedId(field) ?? []);
    if (requested.length === 0) return;
    const usable = await tx
      .select({ id: files.id })
      .from(files)
      .where(
        and(
          eq(files.eventId, eventId),
          inArray(files.id, requested),
          eq(files.purpose, 'theme_image'),
          eq(files.status, 'clean'),
          isNull(files.deletedAt),
        ),
      );
    const usableIds = new Set(usable.map((file) => file.id.toLowerCase()));
    const message = 'Bu görsel, etkinliğe ait taranmış bir tema görseli değil.';
    const fields: Record<string, string[]> = {};
    for (const field of IMAGE_FIELDS) {
      const id = requestedId(field);
      if (id && !usableIds.has(id)) fields[field] = [message];
    }
    if (Object.keys(fields).length > 0) {
      throw new AppError('VALIDATION_FAILED', 'Bazı alanları düzeltmen gerekiyor.', fields);
    }
  }
}
