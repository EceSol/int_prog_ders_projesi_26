import { type ApplicationStatus, canTransition } from '@gamejam/shared';
import { and, asc, eq, type SQL } from 'drizzle-orm';
import { invalidState, notFound } from '../../common/errors/app-error.js';
import type { DbOrTx, Tx } from '../../db/client.js';
import {
  applications,
  applicationStatusHistory,
  departments,
  events,
  faculties,
  formFields,
  formVersions,
} from '../../db/schema/index.js';
import type { FormFieldRow } from './application-rules.js';

export interface LoadedForm {
  /** Etkinliğin etkin sürümü yoksa null: ek soru yoktur. */
  versionId: string | null;
  fields: FormFieldRow[];
}

const fieldColumns = {
  key: formFields.key,
  label: formFields.label,
  helpText: formFields.helpText,
  type: formFields.type,
  required: formFields.required,
  options: formFields.options,
  position: formFields.position,
};

/** Belirli bir form sürümünün soruları, sıralı. */
export async function loadForm(db: DbOrTx, eventId: string, versionId: string | null): Promise<LoadedForm> {
  if (!versionId) return { versionId: null, fields: [] };
  const fields = await db
    .select(fieldColumns)
    .from(formFields)
    .where(and(eq(formFields.eventId, eventId), eq(formFields.formVersionId, versionId)))
    .orderBy(asc(formFields.position), asc(formFields.key));
  return { versionId, fields };
}

/** Etkinliğin şu an geçerli formu. Yeni başvurular ve taslaklar bunu doldurur. */
export async function loadActiveForm(db: DbOrTx, eventId: string): Promise<LoadedForm> {
  const [version] = await db
    .select({ id: formVersions.id })
    .from(formVersions)
    .where(and(eq(formVersions.eventId, eventId), eq(formVersions.isActive, true)));
  return loadForm(db, eventId, version?.id ?? null);
}

/**
 * Organizatör yazmalarının etkinlik kilidi: etkinlik satırını FOR NO KEY UPDATE ile kilitler ve arşivlenmediğini
 * kilit altında yeniden okur. Erişim kapısı (AccessGuard) durumu transaction'dan ÖNCE okur; o sırada gelen bir arşivleme
 * yazmadan önce yakalanmazsa arşivdeki etkinlik değişirdi.
 *
 * FOR UPDATE değil NO KEY UPDATE: etkinliğe yabancı anahtarla bağlı bir tabloya satır eklemek (başvuru, geçmiş, denetim
 * kaydı) etkinlik satırında FOR KEY SHARE alır; FOR UPDATE bununla çakışır, NO KEY UPDATE çakışmaz. Adayın yazmaları
 * etkinliği FOR SHARE ile tutar: organizatör yazması onlarla sıraya girer. Kilit sırası hep aynıdır: önce etkinlik,
 * sonra başvuru satırı. (events/event-lock.ts'teki lockEventForWrite ile aynı mantık; modüller birleşince ortaklaşır.)
 */
export async function lockEventForWrite(tx: Tx, eventId: string) {
  const [event] = await tx
    .select({ id: events.id, status: events.status })
    .from(events)
    .where(eq(events.id, eventId))
    .for('no key update');
  if (!event) throw notFound('Etkinlik');
  if (event.status === 'archived') throw invalidState('Arşivlenen etkinlik değiştirilemez.');
  return event;
}

/** Sütun değeri ya da SQL ifadesi (örn. now()): zaman damgaları uygulamanın değil veritabanının saatini kullanır. */
type StatusChanges = {
  [Key in keyof typeof applications.$inferInsert]?: (typeof applications.$inferInsert)[Key] | SQL;
};

/**
 * Başvurunun durumunu değiştirir ve geçmişe yazar; ikisi çağıranın transaction'ında olur.
 * Koşullu güncelleme (where status = eski): aynı anda başka bir işlem durumu değiştirdiyse sessizce ezmez, reddeder.
 */
export async function moveApplication(
  tx: Tx,
  application: { id: string; eventId: string; status: ApplicationStatus },
  to: ApplicationStatus,
  actorId: string | null,
  reason: string | null,
  changes: StatusChanges = {},
) {
  if (!canTransition(application.status, to)) {
    throw invalidState('Başvurunun mevcut durumunda bu işlem yapılamaz.');
  }
  const [updated] = await tx
    .update(applications)
    .set({ ...changes, status: to })
    .where(and(eq(applications.id, application.id), eq(applications.status, application.status)))
    .returning({ id: applications.id });
  if (!updated) throw invalidState('Başvurunun durumu bu arada değişti. Sayfayı yenileyip yeniden dene.');
  await tx.insert(applicationStatusHistory).values({
    eventId: application.eventId,
    applicationId: application.id,
    fromStatus: application.status,
    toStatus: to,
    actorId,
    reason,
  });
}

export interface FacultyNode {
  id: string;
  name: string;
  departments: { id: string; name: string }[];
}

/** Etkin fakülteler ve bölümleri, ada göre sıralı. Pasife alınan fakülte ya da bölüm yeni başvuruda seçilemez. */
export async function loadFacultyTree(db: DbOrTx): Promise<FacultyNode[]> {
  const rows = await db
    .select({
      facultyId: faculties.id,
      facultyName: faculties.name,
      departmentId: departments.id,
      departmentName: departments.name,
    })
    .from(faculties)
    .leftJoin(departments, and(eq(departments.facultyId, faculties.id), eq(departments.isActive, true)))
    .where(eq(faculties.isActive, true))
    .orderBy(asc(faculties.name), asc(departments.name));
  const tree = new Map<string, FacultyNode>();
  for (const row of rows) {
    const node = tree.get(row.facultyId) ?? { id: row.facultyId, name: row.facultyName, departments: [] };
    if (row.departmentId && row.departmentName) {
      node.departments.push({ id: row.departmentId, name: row.departmentName });
    }
    tree.set(row.facultyId, node);
  }
  return [...tree.values()];
}
