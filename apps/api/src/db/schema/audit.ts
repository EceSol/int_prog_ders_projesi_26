import { index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import { events } from './events.js';
import { createdAt, pk } from './helpers.js';
import { users } from './identity.js';

/**
 * Denetim kaydı: kim, ne zaman, neyi, neden değiştirdi.
 * İşin kendi transaction'ı içinde yazılır; iş geri alınırsa kayıt da geri alınır.
 * Satırlar değiştirilemez ve silinemez (veritabanı tetikleyicisi engeller).
 * details içine parola, jeton, öğrenci numarası gibi gizli veri yazılmaz.
 */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: pk(),
    eventId: uuid().references(() => events.id),
    /** Boşsa işlemi sistem (worker) yapmıştır. */
    actorId: uuid().references(() => users.id),
    action: text().notNull(),
    entityType: text().notNull(),
    entityId: uuid(),
    reason: text(),
    details: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    requestId: text(),
    createdAt: createdAt(),
  },
  (t) => [
    index('audit_logs_event_idx').on(t.eventId, t.createdAt),
    index('audit_logs_entity_idx').on(t.entityType, t.entityId),
    index('audit_logs_actor_idx').on(t.actorId, t.createdAt),
  ],
);
