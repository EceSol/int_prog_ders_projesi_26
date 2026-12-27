import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { AuditService } from '../../common/audit/audit.service.js';
import { ENV, type Env } from '../../config/env.js';
import { DB, type Db } from '../../db/client.js';
import {
  applications,
  emailDeliveries,
  events,
  files,
  mediaPhotos,
  mediaPosts,
  oneTimeTokens,
  sessions,
  signInFailures,
  storageUsage,
} from '../../db/schema/index.js';
import { lockEvent } from '../events/event-lock.js';
import { FileStorage } from '../files/file-storage.js';
import { removeMediaPhotos } from '../media/media-photo.js';

/** Süresi dolmuş giriş izleri (tek kullanımlık bağlantı, başarısız giriş) bu kadar gün daha tutulur. */
const ACCESS_TRACE_DAYS = 30;

/**
 * Kişisel veri saklama süresi (yönerge §24). Etkinlik arşivlendikten RETENTION_DAYS gün sonra artık gerekmeyen
 * veriler silinir: transkript dosyası, telefon, serbest yanıtlar ve gönderilmiş e-posta kayıtları. Ad, öğrenci
 * numarası, bölüm ve sonuç kalır: belge doğrulama, istatistik ve önceki yıl reddinin tanınması bunlara dayanır.
 */
@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(ENV) private readonly env: Env,
    private readonly storage: FileStorage,
    private readonly audit: AuditService,
  ) {}

  /** Yarıda kalırsa ertesi gün kaldığı yerden sürer: her adım yalnızca henüz silinmemiş olanı seçer. */
  async tick() {
    await this.db.delete(sessions).where(lt(sessions.expiresAt, sql`now()`));
    await this.db.delete(oneTimeTokens).where(lt(oneTimeTokens.expiresAt, daysAgo(ACCESS_TRACE_DAYS)));
    await this.db.delete(signInFailures).where(lt(signInFailures.createdAt, daysAgo(ACCESS_TRACE_DAYS)));

    const expired = await this.db.select({ id: events.id }).from(events).where(this.isExpired());
    for (const { id } of expired) {
      try {
        await this.purge(id);
      } catch (error) {
        // Bir etkinlikteki disk hatası ötekilerin temizliğini durdurmaz.
        this.logger.error({ err: error, eventId: id }, 'Saklama süresi temizliği yapılamadı');
      }
    }
  }

  private isExpired() {
    return and(eq(events.status, 'archived'), lte(events.archivedAt, daysAgo(this.env.RETENTION_DAYS)));
  }

  private async purge(eventId: string) {
    await this.db.transaction(async (tx) => {
      await lockEvent(tx, eventId);
      const [event] = await tx
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.id, eventId), this.isExpired()));
      if (!event) return;

      const transcripts = await tx
        .select({ id: files.id, storageKey: files.storageKey, ownerId: files.ownerId, size: files.sizeBytes })
        .from(files)
        .where(and(eq(files.eventId, eventId), eq(files.purpose, 'transcript'), isNull(files.deletedAt)));
      for (const file of transcripts) {
        // Önce içerik: silme hata verirse kayıt "silindi" görünmez, sonraki çalışmada yeniden denenir.
        await this.storage.remove(file.storageKey);
        await tx
          .update(storageUsage)
          .set({ usedBytes: sql`greatest(${storageUsage.usedBytes} - ${file.size}, 0)` })
          .where(and(eq(storageUsage.eventId, eventId), eq(storageUsage.userId, file.ownerId)));
      }
      if (transcripts.length > 0)
        await tx
          .update(files)
          .set({ deletedAt: sql`now()`, originalName: 'silindi.pdf' })
          .where(
            inArray(
              files.id,
              transcripts.map(({ id }) => id),
            ),
          );

      const photos = await removeMediaPhotos(
        tx,
        this.storage,
        and(
          eq(mediaPhotos.eventId, eventId),
          or(
            isNotNull(mediaPosts.hiddenAt),
            and(eq(mediaPosts.visibility, 'public'), isNull(mediaPosts.approvedAt)),
            ne(files.status, 'clean'),
          ),
        ),
      );

      const cleared = await tx
        .update(applications)
        .set({
          // Gönderilmiş başvuruda telefon boş (null) olamaz.
          phone: sql`case when ${applications.phone} is null then null else '' end`,
          githubUsername: null,
          portfolioUrl: null,
          experience: null,
          technologies: [],
          motivation: null,
          extraAnswers: {},
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(applications.eventId, eventId),
            sql`(coalesce(${applications.phone}, '') <> '' or num_nonnulls(${applications.githubUsername}, ${applications.portfolioUrl}, ${applications.experience}, ${applications.motivation}) > 0 or cardinality(${applications.technologies}) > 0 or ${applications.extraAnswers} <> '{}'::jsonb)`,
          ),
        )
        .returning({ id: applications.id });
      const mails = await tx
        .delete(emailDeliveries)
        .where(
          and(
            eq(emailDeliveries.eventId, eventId),
            lt(emailDeliveries.createdAt, daysAgo(this.env.RETENTION_DAYS)),
            sql`${emailDeliveries.status} not in ('queued', 'sending')`,
          ),
        )
        .returning({ id: emailDeliveries.id });

      if (transcripts.length + photos + cleared.length + mails.length === 0) return;
      await this.audit.record(tx, null, {
        action: 'retention.purged',
        entityType: 'event',
        entityId: eventId,
        eventId,
        details: {
          transcripts: transcripts.length,
          applications: cleared.length,
          emails: mails.length,
          ...(photos ? { photos } : {}),
        },
      });
    });
  }
}

const daysAgo = (days: number) => sql`now() - make_interval(days => ${days})`;
