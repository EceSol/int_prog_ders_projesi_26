import type { EventRole, EventStatus, SessionScope } from '@gamejam/shared';
import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

/**
 * Her uç kime açık olduğunu açıkça söylemek zorundadır. Söylemeyen uç kapalıdır (AccessGuard reddeder)
 * ve test/access.test.ts derlemede yakalar. Yetki matrisi de bu bildirimlerden üretilir.
 */
export type AccessRule =
  | { kind: 'public' }
  | { kind: 'applicant' }
  | { kind: 'signed-in' }
  | { kind: 'admin' }
  | { kind: 'event'; roles: readonly EventRole[]; allowArchivedWrite: boolean };

export const ACCESS_RULE = 'gamejam:access';

/** Herkese açık uç. */
export const Public = () => SetMetadata(ACCESS_RULE, { kind: 'public' } satisfies AccessRule);

/** Başvuru oturumu da tam oturum da girebilir; serviste kaydın sahibi kontrol edilir. */
export const ApplicantAccess = () => SetMetadata(ACCESS_RULE, { kind: 'applicant' } satisfies AccessRule);

/** Parolayla girmiş herhangi bir etkin kullanıcı. */
export const SignedIn = () => SetMetadata(ACCESS_RULE, { kind: 'signed-in' } satisfies AccessRule);

/** Yalnızca sistem yöneticisi. */
export const AdminOnly = () => SetMetadata(ACCESS_RULE, { kind: 'admin' } satisfies AccessRule);

/**
 * Adresteki :eventId etkinliğinde bu rollerden biri gerekir (sistem yöneticisi her zaman geçer).
 * Bu yalnızca kaba kontroldür; kaydın kime ait olduğu serviste ayrıca kontrol edilir.
 */
export const EventAccess = (...roles: [EventRole, ...EventRole[]]) =>
  SetMetadata(ACCESS_RULE, { kind: 'event', roles, allowArchivedWrite: false } satisfies AccessRule);

/** İşlemi yapan kişi. Servislere açıkça verilir; denetim kaydı da bundan yazılır. */
export interface Actor {
  userId: string;
  isAdmin: boolean;
  scope: SessionScope;
  sessionId: string;
  requestId: string;
}

export interface EventContext {
  id: string;
  status: EventStatus;
  /** Kişinin bu etkinlikteki rolleri, bu istek için veritabanından okunmuş hali. */
  roles: EventRole[];
}

export interface AccessRequest extends Request {
  actor?: Actor;
  eventContext?: EventContext;
}

export const CurrentActor = createParamDecorator((_: unknown, context: ExecutionContext): Actor => {
  const { actor } = context.switchToHttp().getRequest<AccessRequest>();
  if (!actor) throw new Error('CurrentActor herkese açık bir uçta kullanılamaz');
  return actor;
});

export const CurrentEvent = createParamDecorator((_: unknown, context: ExecutionContext): EventContext => {
  const { eventContext } = context.switchToHttp().getRequest<AccessRequest>();
  if (!eventContext) throw new Error('CurrentEvent yalnızca EventAccess ile kullanılabilir');
  return eventContext;
});
