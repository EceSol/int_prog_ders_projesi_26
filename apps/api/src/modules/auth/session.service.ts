import type { SessionScope } from '@gamejam/shared';
import { Inject, Injectable } from '@nestjs/common';
import { fromNodeHeaders } from 'better-auth/node';
import { eq } from 'drizzle-orm';
import type { IncomingHttpHeaders } from 'node:http';
import type { Actor } from '../../common/access/access.js';
import type { Tx } from '../../db/client.js';
import { sessions } from '../../db/schema/index.js';
import { AUTH, type Auth } from './auth.js';

@Injectable()
export class SessionService {
  constructor(@Inject(AUTH) private readonly auth: Auth) {}

  /** Çerezdeki oturumu veritabanından okur. Oturum silinmişse ya da hesap pasifse kimse yok sayılır. */
  async findActor(headers: IncomingHttpHeaders, requestId: string): Promise<Actor | undefined> {
    const result = await this.auth.api.getSession({
      headers: fromNodeHeaders(headers),
      query: { disableCookieCache: true, disableRefresh: true },
    });
    if (!result) return undefined;
    const scope: SessionScope = result.session.scope === 'full' ? 'full' : 'applicant';
    const { status } = result.user;
    if (status === 'disabled' || (scope === 'full' && status !== 'active')) return undefined;
    return {
      userId: result.user.id,
      isAdmin: scope === 'full' && result.user.isAdmin === true,
      scope,
      sessionId: result.session.id,
      requestId,
    };
  }

  /** Kişinin bütün cihazlardaki oturumlarını kapatır. */
  async revokeAll(tx: Tx, userId: string) {
    await tx.delete(sessions).where(eq(sessions.userId, userId));
  }
}
