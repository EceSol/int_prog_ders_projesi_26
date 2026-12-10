import { sql } from 'drizzle-orm';
import { type AnyPgColumn, check, foreignKey, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Rastgele UUID: kimlikler tahmin edilemez. Yetki kontrolünün yerine geçmez. */
export const pk = () => uuid().primaryKey().defaultRandom();

/** Bütün zamanlar UTC olarak saklanır, ekranda İstanbul saatiyle gösterilir. */
export const ts = () => timestamp({ withTimezone: true, mode: 'date' });
export const createdAt = () => ts().notNull().defaultNow();
export const updatedAt = () =>
  ts()
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** Sütunun yalnızca listedeki değerleri almasını veritabanında zorunlu kılar. */
export const oneOf = (name: string, column: AnyPgColumn, values: readonly string[]) =>
  check(name, sql`${column} in (${sql.raw(values.map((value) => `'${value}'`).join(', '))})`);

/**
 * Bileşik yabancı anahtar: çocuk kayıt ile bağlandığı kayıt AYNI etkinliğe ait olmak zorunda.
 * Örnek: 2026 etkinliğinin puanı, 2027 etkinliğinin başvurusuna bağlanamaz; veritabanı reddeder.
 * Hedef tabloda unique(event_id, id) bulunmalıdır.
 */
export const sameEvent = (
  name: string,
  child: { eventId: AnyPgColumn },
  column: AnyPgColumn,
  parent: { eventId: AnyPgColumn; id: AnyPgColumn },
) =>
  foreignKey({
    name,
    columns: [child.eventId, column] as [AnyPgColumn, AnyPgColumn],
    foreignColumns: [parent.eventId, parent.id] as [AnyPgColumn, AnyPgColumn],
  });
