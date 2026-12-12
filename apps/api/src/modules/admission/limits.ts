import { and, eq, sql } from 'drizzle-orm';
import { notFound } from '../../common/errors/app-error.js';
import type { DbOrTx } from '../../db/client.js';
import { eventSettings, eventStages } from '../../db/schema/index.js';

const HOUR = 3_600_000;

/**
 * Davet kurallarını belirleyen ayarlar ve veritabanı saati. Bütün süre karşılaştırmaları bu saatle yapılır.
 * Saat clock_timestamp(): now() transaction başındaki saattir; kilit beklerken geçen süreyi görmez. Bu yüzden
 * süreye bağlı karar veren yer bu fonksiyonu gereken kilitleri aldıktan SONRA çağırır.
 */
export interface AdmissionLimits {
  now: Date;
  invitationHours: number;
  minResponseHours: number;
  autoInviteWaitlist: boolean;
  showWaitlistRank: boolean;
  attendanceThreshold: number;
  selectionResultsAt: Date | null;
  /** Bu andan sonra yedek daveti çıkmaz. Ayar boşsa eğitimin başladığı an. */
  waitlistCutoff: Date | null;
  /** Davetlere verilebilecek en geç yanıt anı. Ayar boşsa eğitimin başladığı an. */
  lastResponse: Date | null;
}

export async function loadLimits(db: DbOrTx, eventId: string): Promise<AdmissionLimits> {
  const [row] = await db
    .select({
      settings: eventSettings,
      trainingStartsAt: eventStages.startsAt,
      now: sql<string>`clock_timestamp()`.mapWith((value: string | Date) => new Date(value)),
    })
    .from(eventSettings)
    .leftJoin(
      eventStages,
      and(eq(eventStages.eventId, eventSettings.eventId), eq(eventStages.stage, 'training')),
    )
    .where(eq(eventSettings.eventId, eventId));
  if (!row) throw notFound('Etkinlik');
  const { settings, trainingStartsAt } = row;
  return {
    now: row.now,
    invitationHours: settings.invitationHours,
    minResponseHours: settings.minResponseHours,
    autoInviteWaitlist: settings.autoInviteWaitlist,
    showWaitlistRank: settings.showWaitlistRank,
    attendanceThreshold: settings.attendanceThreshold,
    selectionResultsAt: settings.selectionResultsAt,
    waitlistCutoff: settings.lastWaitlistInviteAt ?? trainingStartsAt,
    lastResponse: settings.lastResponseAt ?? trainingStartsAt,
  };
}

/** Yedekten yeni davet çıkabilir mi: kesim tarihi geçmemiş ve son yanıta en az yanıt süresi kalmış olmalı. */
export function waitlistOpen(l: AdmissionLimits): boolean {
  const beforeCutoff = !l.waitlistCutoff || l.now < l.waitlistCutoff;
  const timeLeft = !l.lastResponse || l.lastResponse.getTime() - l.now.getTime() >= l.minResponseHours * HOUR;
  return beforeCutoff && timeLeft;
}

/**
 * Davet hâlâ yanıtlanabilir mi? Okumada saate bakılır: worker durumu henüz "süresi doldu" yapmamış olsa da
 * süresi geçen davet kabul edilmez. E-postası hiç gönderilemeyen davetin üst sınırı son yanıt anıdır.
 */
export function invitationDue(
  invitation: { status: string; sentAt: Date | null; expiresAt: Date | null },
  l: AdmissionLimits,
): boolean {
  if (invitation.status !== 'pending') return false;
  if (invitation.expiresAt) return invitation.expiresAt <= l.now;
  return invitation.sentAt === null && unsentDue(l);
}

/** Gönderilemeyen davetin üst sınırı: son yanıt anı geçtiyse e-posta artık gitmez, gitse de süre başlamaz. */
export function unsentDue(l: AdmissionLimits, at: Date = l.now): boolean {
  return l.lastResponse !== null && l.lastResponse <= at;
}

/** Davet süresi en az yanıt süresi kadardır; ayarda daha kısa yazılmışsa en az süre geçerli olur. */
export const invitationHoursOf = (l: AdmissionLimits) => Math.max(l.invitationHours, l.minResponseHours);

/**
 * Yanıt süresinin bittiği an. Süre e-postanın kabul edildiği an (`from`) başlar; son yanıt tarihini aşmaz ama
 * son yanıt tarihinden önce gecikmeli giden e-postada kişiye en az yanıt süresi kadar zaman tanınır
 * (e-posta yüzünden hak kaybı olmaz). Son yanıt tarihinden sonra kabul edilen e-postada süre hiç başlamaz
 * (bkz. unsentDue); bu fonksiyon o durumda çağrılmaz.
 */
export function responseDeadline(l: AdmissionLimits, from: Date = l.now): Date {
  const full = from.getTime() + invitationHoursOf(l) * HOUR;
  if (!l.lastResponse) return new Date(full);
  const floor = from.getTime() + l.minResponseHours * HOUR;
  return new Date(Math.min(full, Math.max(l.lastResponse.getTime(), floor)));
}

export const REMINDER_BEFORE_MS = 24 * HOUR;
