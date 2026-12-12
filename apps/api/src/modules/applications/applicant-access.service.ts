import type { SignInLinkInput } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { notFound } from '../../common/errors/app-error.js';
import { databaseNow } from '../../common/time.js';
import { DB, type Db } from '../../db/client.js';
import { applications, events, eventSettings, eventStages, users } from '../../db/schema/index.js';
import { MailService } from '../mail/mail.service.js';
import {
  type ApplicationWindow,
  emailAllowed,
  readApplicationWindow,
  windowState,
} from './application-rules.js';

const MINUTE_MS = 60_000;

/** Herkese açık etkinlik listesindeki başvuru durumu. Henüz açılmamış başvuru listede yer almaz. */
export type PublicWindowState = 'open' | 'closed';

/**
 * Başvuru sahibinin parolasız girişi: e-postaya giriş bağlantısı gönderir. Bu uçlar herkese açıktır;
 * bu yüzden hesabın var olup olmadığı, pasif olup olmadığı ya da başvurusunun bulunup bulunmadığı cevaptan anlaşılmaz.
 */
@Injectable()
export class ApplicantAccessService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly mail: MailService,
  ) {}

  /**
   * Başvuru açıkken: etkinliğin alan adı kuralına uyan herkese bağlantı gider (hesabı yoksa parolasız bir başvuru hesabı
   * açılır). Alan adı listesi boşsa kısıtlama yoktur. Başvuru kapandıktan sonra ve alan adı kuralına uymayanlar için:
   * yalnızca bu etkinlikte zaten başvurusu olan kişiye, sonuçlarını görebilsin diye. Başvurusu olan kişi, organizatör alan
   * adını sonradan listeden çıkarsa da bağlantı alır.
   *
   * Cevap her durumda aynıdır (202): adres kurala uymuyorsa da, hesap yoksa da, başvuru yoksa da hata verilmez, kimseye
   * e-posta gitmez. Aksi halde kuralı dışarıda kalan adreslerde hata ile başarı arasındaki fark "bu adresin başvurusu var"
   * bilgisini sızdırırdı. İzin verilen alan adları herkese açık etkinlik listesinde zaten yazar.
   */
  async requestLink(input: SignInLinkInput): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [event] = await tx
        .select({ id: events.id, status: events.status, domains: eventSettings.allowedEmailDomains })
        .from(events)
        .innerJoin(eventSettings, eq(eventSettings.eventId, events.id))
        .where(eq(events.id, input.eventId));
      // Taslak etkinlik "yok" gibi davranır: yayınlanmamış etkinliğin varlığı dışarıdan anlaşılmaz.
      if (!event || event.status === 'draft') throw notFound('Etkinlik');

      const window = await readApplicationWindow(tx, event.id, { lock: false });
      const open = event.status === 'published' && windowState(window) === 'open';

      let [user] = await tx.select().from(users).where(eq(users.email, input.email));
      const [existing] = user
        ? await tx
            .select({ id: applications.id })
            .from(applications)
            .where(and(eq(applications.eventId, event.id), eq(applications.applicantId, user.id)))
        : [];

      if (!existing) {
        // Yeni başvuru: yalnızca başvuru açıkken ve adres alan adı kuralına uyuyorsa.
        if (!open || !emailAllowed(event.domains, input.email)) return;
        if (!user) {
          // İki istek aynı anda gelse de tek hesap açılır.
          await tx
            .insert(users)
            .values({ email: input.email, name: '', status: 'pending' })
            .onConflictDoNothing({ target: users.email });
          [user] = await tx.select().from(users).where(eq(users.email, input.email));
        }
      }
      if (!user || user.status === 'disabled') return;

      // Dakika kovası: aynı kişiye aynı dakikada art arda istenen bağlantı tek e-posta olur.
      const bucket = Math.floor(window.now.getTime() / MINUTE_MS);
      await this.mail.enqueue(tx, {
        dedupeKey: `applicant_sign_in:${user.id}:${event.id}:${bucket}`,
        template: 'applicant_sign_in',
        to: { userId: user.id, email: user.email },
        eventId: event.id,
      });
    });
  }

  /**
   * Başvuru formundaki etkinlik listesi: başvurusu açık olanlar ve süresi bitmiş olanlar (başvurusu olan kişi
   * sonucunu görmek için bağlantı isteyebilir). Henüz açılmamış etkinlik görünmez. Alan adı listesi boş olan etkinlik
   * kısıtsızdır ve listede yer alır (`emailDomains: []`); etkinlik sayfasındaki "Başvur" düğmesi de aynı kurala bağlıdır:
   * yayında ve başvuru süreci açık.
   */
  async openEvents() {
    const now = await databaseNow(this.db);
    const rows = await this.db
      .select({
        id: events.id,
        slug: events.slug,
        name: events.name,
        year: events.year,
        startsAt: eventStages.startsAt,
        endsAt: eventStages.endsAt,
        emailDomains: eventSettings.allowedEmailDomains,
      })
      .from(events)
      .innerJoin(eventSettings, eq(eventSettings.eventId, events.id))
      .innerJoin(eventStages, and(eq(eventStages.eventId, events.id), eq(eventStages.stage, 'application')))
      .where(eq(events.status, 'published'))
      .orderBy(desc(events.year), desc(events.createdAt));

    return rows.flatMap(({ startsAt, endsAt, ...event }) => {
      const window: ApplicationWindow = { startsAt, endsAt, now };
      const state = windowState(window);
      if (state !== 'open' && state !== 'closed') return [];
      return [{ ...event, state: state satisfies PublicWindowState, endsAt }];
    });
  }
}
