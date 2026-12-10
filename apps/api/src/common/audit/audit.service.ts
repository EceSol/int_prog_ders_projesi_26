import { Injectable } from '@nestjs/common';
import type { Tx } from '../../db/client.js';
import { auditLogs } from '../../db/schema/index.js';
import type { Actor } from '../access/access.js';

export interface AuditEntry {
  /** "varlık.eylem" biçiminde: user.disabled, event_role.granted */
  action: string;
  entityType: string;
  entityId?: string;
  eventId?: string;
  reason?: string;
  details?: Record<string, unknown>;
}

/**
 * Kritik işlemlerin kaydı. Parametre olarak bilerek yalnızca transaction alır:
 * iş başarısız olup geri alınırsa kayıt da geri alınır, kayıtsız iş de kalmaz.
 */
@Injectable()
export class AuditService {
  /** actor null ise işlemi sistem (worker) yapmıştır. */
  async record(tx: Tx, actor: Pick<Actor, 'userId' | 'requestId'> | null, entry: AuditEntry) {
    await tx.insert(auditLogs).values({ ...entry, actorId: actor?.userId, requestId: actor?.requestId });
  }
}
