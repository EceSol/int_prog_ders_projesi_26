import {
  COLOR_INPUT_LENGTH,
  type CreativeInputKind,
  type CreativeInputTypeInput,
  creativeEntryKey,
  creativeValueProblem,
  defaultMaxLength,
  MAX_CREATIVE_INPUT_TYPES,
  normalizeCreativeValue,
  type SaveCreativeInputsInput,
  type UpdateCreativeInputTypeInput,
} from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, max, sql } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { AuditService } from '../../common/audit/audit.service.js';
import { AppError, invalidState, notFound } from '../../common/errors/app-error.js';
import { databaseNow, formatIstanbul } from '../../common/time.js';
import { DB, type Db, type DbOrTx, type Tx } from '../../db/client.js';
import { creativeInputs, creativeInputTypes, eventSettings } from '../../db/schema/index.js';
import { diffFields } from '../events/changes.js';
import { lockEventForWrite } from '../events/event-lock.js';
import { insertDefaultInputTypes } from './creative-input-defaults.js';
import { loadPeople, requireActiveParticipant } from './roster.js';

type InputType = typeof creativeInputTypes.$inferSelect;

/**
 * Yaratıcı girdi (yönerge §09). Girdi türlerini organizatör yönetir; katılımcı kendi girdilerini son tarihe
 * kadar girer ve değiştirir. Son tarih etkinlik ayarlarındaki `creativeInputDeadline`dır; boşsa süre sınırı yok.
 *
 * Gizlilik: bu servisten bir katılımcıya yalnızca kendi girdileri döner. Takım üyelerinin girdileri takımlar
 * onaylandıktan sonra, yalnızca aynı aktif takımdaki üyelere TeamWorkspaceService'ten döner.
 */
@Injectable()
export class CreativeInputsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly audit: AuditService,
  ) {}

  // ---------------------------------------------------------------- organizatör

  /** Türler, son tarih ve her aktif katılımcının girdileri ile eksikleri. */
  async overview(event: EventContext) {
    const [now, deadline, types, entered, inputs, people] = await Promise.all([
      databaseNow(this.db),
      this.deadlineOf(this.db, event.id),
      this.listTypes(this.db, event.id),
      this.db
        .select({ typeId: creativeInputs.typeId, total: count() })
        .from(creativeInputs)
        .where(eq(creativeInputs.eventId, event.id))
        .groupBy(creativeInputs.typeId),
      this.db
        .select({
          participantId: creativeInputs.participantId,
          typeId: creativeInputs.typeId,
          slot: creativeInputs.slot,
          value: creativeInputs.value,
        })
        .from(creativeInputs)
        .where(eq(creativeInputs.eventId, event.id))
        .orderBy(asc(creativeInputs.slot)),
      loadPeople(this.db, event.id),
    ]);
    const enteredByType = new Map(entered.map((row) => [row.typeId, row.total]));
    const typeById = new Map(types.map((type) => [type.id, type]));
    const required = types.reduce((sum, type) => sum + type.count, 0);

    const valuesOf = new Map<string, { typeId: string; slot: number; value: string }[]>();
    for (const { participantId, ...value } of inputs) {
      const type = typeById.get(value.typeId);
      if (!type || value.slot > type.count) continue;
      valuesOf.set(participantId, [...(valuesOf.get(participantId) ?? []), value]);
    }

    const participants = [...people.values()]
      .filter((person) => person.status === 'active')
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'tr'))
      .map((person) => {
        const values = valuesOf.get(person.participantId) ?? [];
        const missing = types.flatMap((type) => {
          const given = values.filter((value) => value.typeId === type.id).length;
          return given < type.count
            ? [{ typeId: type.id, label: type.label, missing: type.count - given }]
            : [];
        });
        return {
          participantId: person.participantId,
          fullName: person.fullName,
          category: person.category,
          required,
          filled: values.length,
          complete: missing.length === 0,
          missing,
          values,
        };
      });

    return {
      now,
      deadline,
      types: types.map((type) => ({ ...type, entered: enteredByType.get(type.id) ?? 0 })),
      participants,
      incomplete: participants.filter((person) => !person.complete).length,
    };
  }

  async createType(
    actor: Actor,
    event: EventContext,
    input: CreativeInputTypeInput,
  ): Promise<{ id: string }> {
    return this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [last] = await tx
        .select({ position: max(creativeInputTypes.position), total: count() })
        .from(creativeInputTypes)
        .where(eq(creativeInputTypes.eventId, event.id));
      if ((last?.total ?? 0) >= MAX_CREATIVE_INPUT_TYPES) {
        throw invalidState(
          `Bir etkinliğe en çok ${MAX_CREATIVE_INPUT_TYPES} girdi türü eklenebilir. Yenisini eklemeden önce birini sil.`,
        );
      }
      const [created] = await tx
        .insert(creativeInputTypes)
        .values({
          eventId: event.id,
          kind: input.kind,
          label: input.label,
          count: input.count,
          maxLength: this.maxLengthFor(input.kind, input.maxLength),
          position: (last?.position ?? -1) + 1,
        })
        .returning({ id: creativeInputTypes.id });
      if (!created) throw new Error('Girdi türü kaydı dönmedi');
      await this.audit.record(tx, actor, {
        action: 'creative_input_type.created',
        entityType: 'creative_input_type',
        entityId: created.id,
        eventId: event.id,
        details: { kind: input.kind, label: input.label, count: input.count },
      });
      return created;
    });
  }

  /** Türü hiç olmayan etkinliğe varsayılan türleri (2 kavram, 2 renk, 1 cümle) ekler. */
  async createDefaults(actor: Actor, event: EventContext) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const [existing] = await tx
        .select({ total: count() })
        .from(creativeInputTypes)
        .where(eq(creativeInputTypes.eventId, event.id));
      if ((existing?.total ?? 0) > 0) throw invalidState('Bu etkinlikte girdi türleri zaten var.');
      await insertDefaultInputTypes(tx, event.id);
      await this.audit.record(tx, actor, {
        action: 'creative_input_type.defaults_added',
        entityType: 'event',
        entityId: event.id,
        eventId: event.id,
      });
    });
  }

  /**
   * Girdi toplanmaya başlayınca (türde en az bir değer varsa) tür silinemez, kişi başına sayısı ve en çok uzunluğu
   * azaltılamaz: girilmiş değerler geçersiz kalırdı. Büyütmek ve adı değiştirmek her zaman serbest.
   */
  async updateType(actor: Actor, event: EventContext, typeId: string, patch: UpdateCreativeInputTypeInput) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const type = await this.lockType(tx, event.id, typeId);
      // Renk her zaman 7 karakterdir; uzunluk ayarı yalnızca kavram ve cümle için geçerli.
      const wanted = type.kind === 'color' ? { ...patch, maxLength: undefined } : patch;
      const change = diffFields(type, wanted);
      if (change.isEmpty) return;
      const used = await this.usedCount(tx, typeId);
      if (used > 0) {
        if (change.changed.count !== undefined && change.changed.count < type.count) {
          throw invalidState(`Bu türde ${used} girdi girilmiş; kişi başına sayı azaltılamaz.`);
        }
        if (change.changed.maxLength !== undefined && change.changed.maxLength < type.maxLength) {
          throw invalidState(`Bu türde ${used} girdi girilmiş; en çok uzunluk azaltılamaz.`);
        }
      }
      await tx.update(creativeInputTypes).set(change.changed).where(eq(creativeInputTypes.id, typeId));
      await this.audit.record(tx, actor, {
        action: 'creative_input_type.updated',
        entityType: 'creative_input_type',
        entityId: typeId,
        eventId: event.id,
        details: { before: change.before, after: change.after },
      });
    });
  }

  async deleteType(actor: Actor, event: EventContext, typeId: string) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const type = await this.lockType(tx, event.id, typeId);
      const used = await this.usedCount(tx, typeId);
      if (used > 0) throw invalidState(`Bu türde ${used} girdi girilmiş; silinemez.`);
      await tx.delete(creativeInputTypes).where(eq(creativeInputTypes.id, typeId));
      await this.audit.record(tx, actor, {
        action: 'creative_input_type.deleted',
        entityType: 'creative_input_type',
        entityId: typeId,
        eventId: event.id,
        details: { kind: type.kind, label: type.label },
      });
    });
  }

  /** Sıralama: etkinliğin bütün türleri, yeni sırasıyla. Eksik ya da fazla kimlik reddedilir. */
  async reorderTypes(actor: Actor, event: EventContext, requested: string[]) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const current = await tx
        .select({ id: creativeInputTypes.id })
        .from(creativeInputTypes)
        .where(eq(creativeInputTypes.eventId, event.id));
      // Kimlikler küçük harfe çevrilir: şema büyük harfli UUID'yi de kabul eder, PostgreSQL küçük harfle döndürür.
      const ids = requested.map((id) => id.toLowerCase());
      const known = new Set(current.map((row) => row.id.toLowerCase()));
      if (new Set(ids).size !== ids.length || ids.length !== known.size || ids.some((id) => !known.has(id))) {
        throw invalidState(
          'Sıralama, etkinliğin bütün girdi türlerini içermeli. Sayfayı yenileyip yeniden dene.',
        );
      }
      for (const [position, id] of ids.entries()) {
        await tx
          .update(creativeInputTypes)
          .set({ position })
          .where(and(eq(creativeInputTypes.id, id), eq(creativeInputTypes.eventId, event.id)));
      }
      await this.audit.record(tx, actor, {
        action: 'creative_input_type.reordered',
        entityType: 'event',
        entityId: event.id,
        eventId: event.id,
      });
    });
  }

  // ---------------------------------------------------------------- katılımcı

  /** Katılımcının kendi girdileri ve doldurması gereken kutular. Başkasının girdisi hiçbir zaman burada dönmez. */
  async mine(actor: Actor, event: EventContext) {
    const participant = await requireActiveParticipant(this.db, event.id, actor.userId);
    const [now, deadline, types, values] = await Promise.all([
      databaseNow(this.db),
      this.deadlineOf(this.db, event.id),
      this.listTypes(this.db, event.id),
      this.db
        .select({ typeId: creativeInputs.typeId, slot: creativeInputs.slot, value: creativeInputs.value })
        .from(creativeInputs)
        .where(and(eq(creativeInputs.eventId, event.id), eq(creativeInputs.participantId, participant.id)))
        .orderBy(asc(creativeInputs.slot)),
    ]);
    return {
      now,
      deadline,
      open: !deadline || now < deadline,
      types: types.map((type) => ({
        ...type,
        values: values.filter((value) => value.typeId === type.id && value.slot <= type.count),
      })),
    };
  }

  /**
   * Katılımcının girdilerini kaydeder. Son tarih kontrolü etkinlik kilidi alındıktan SONRA veritabanı saatiyle
   * yapılır: kilitte bekleyen istek, bekleme sırasında geçen son tarihi aşıp yine de yazamaz.
   * Boş değer o kutuyu temizler. Bir kutu hatalıysa hiçbiri kaydedilmez.
   */
  async save(actor: Actor, event: EventContext, input: SaveCreativeInputsInput) {
    await this.db.transaction(async (tx) => {
      await lockEventForWrite(tx, event.id);
      const now = await databaseNow(tx);
      const deadline = await this.deadlineOf(tx, event.id);
      if (deadline && now >= deadline) {
        throw new AppError(
          'DEADLINE_PASSED',
          `Girdi düzenleme süresi ${formatIstanbul(deadline)} tarihinde doldu.`,
        );
      }
      const participant = await requireActiveParticipant(tx, event.id, actor.userId);

      const types = await this.listTypes(tx, event.id);
      const typeById = new Map(types.map((type) => [type.id, type]));
      const fields: Record<string, string[]> = {};
      const seen = new Set<string>();
      const toWrite: { typeId: string; slot: number; value: string }[] = [];
      const toClear: { typeId: string; slot: number }[] = [];

      for (const entry of input.entries) {
        const typeId = entry.typeId.toLowerCase();
        const key = creativeEntryKey(typeId, entry.slot);
        const type = typeById.get(typeId);
        if (!type) {
          fields[key] = ['Bu girdi türü etkinlikte yok. Sayfayı yenileyip yeniden dene.'];
        } else if (entry.slot > type.count) {
          fields[key] = [`Bu türden en fazla ${type.count} girdi girilebilir.`];
        } else if (seen.has(key)) {
          fields[key] = ['Aynı kutu iki kez gönderildi.'];
        } else {
          const problem = creativeValueProblem(type.kind, entry.value, type.maxLength);
          const value = normalizeCreativeValue(type.kind, entry.value);
          if (problem) fields[key] = [problem];
          else if (value === '') toClear.push({ typeId, slot: entry.slot });
          else toWrite.push({ typeId, slot: entry.slot, value });
        }
        seen.add(key);
      }
      if (Object.keys(fields).length > 0) {
        throw new AppError('VALIDATION_FAILED', 'Bazı girdileri düzeltmen gerekiyor.', fields);
      }

      for (const entry of toWrite) {
        await tx
          .insert(creativeInputs)
          .values({ eventId: event.id, participantId: participant.id, ...entry })
          .onConflictDoUpdate({
            target: [creativeInputs.participantId, creativeInputs.typeId, creativeInputs.slot],
            set: { value: entry.value, updatedAt: sql`now()` },
          });
      }
      for (const { typeId, slot } of toClear) {
        await tx
          .delete(creativeInputs)
          .where(
            and(
              eq(creativeInputs.participantId, participant.id),
              eq(creativeInputs.typeId, typeId),
              eq(creativeInputs.slot, slot),
            ),
          );
      }
      await this.audit.record(tx, actor, {
        action: 'creative_inputs.saved',
        entityType: 'participant',
        entityId: participant.id,
        eventId: event.id,
        details: { written: toWrite.length, cleared: toClear.length },
      });
    });
    return this.mine(actor, event);
  }

  // ---------------------------------------------------------------- yardımcılar

  private maxLengthFor(kind: CreativeInputKind, requested: number | undefined) {
    return kind === 'color' ? COLOR_INPUT_LENGTH : (requested ?? defaultMaxLength(kind));
  }

  private listTypes(db: DbOrTx, eventId: string) {
    return db
      .select()
      .from(creativeInputTypes)
      .where(eq(creativeInputTypes.eventId, eventId))
      .orderBy(asc(creativeInputTypes.position), asc(creativeInputTypes.id));
  }

  private async deadlineOf(db: DbOrTx, eventId: string): Promise<Date | null> {
    const [settings] = await db
      .select({ deadline: eventSettings.creativeInputDeadline })
      .from(eventSettings)
      .where(eq(eventSettings.eventId, eventId));
    if (!settings) throw notFound('Etkinlik ayarları');
    return settings.deadline;
  }

  private async lockType(tx: Tx, eventId: string, typeId: string): Promise<InputType> {
    const [type] = await tx
      .select()
      .from(creativeInputTypes)
      .where(and(eq(creativeInputTypes.id, typeId), eq(creativeInputTypes.eventId, eventId)))
      .for('update');
    if (!type) throw notFound('Girdi türü');
    return type;
  }

  private async usedCount(db: DbOrTx, typeId: string) {
    const [row] = await db
      .select({ total: count() })
      .from(creativeInputs)
      .where(eq(creativeInputs.typeId, typeId));
    return row?.total ?? 0;
  }
}
