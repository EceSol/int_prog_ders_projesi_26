import { and, eq, isNotNull, isNull, or } from 'drizzle-orm';
import type { Actor, EventContext } from '../../common/access/access.js';
import { mediaPosts } from '../../db/schema/index.js';

export const canModerateMedia = (actor: Actor, event: EventContext) =>
  actor.isAdmin || event.roles.includes('organizer');

export const publicMedia = () =>
  and(
    eq(mediaPosts.visibility, 'public'),
    isNotNull(mediaPosts.approvedAt),
    isNull(mediaPosts.hiddenAt),
    isNull(mediaPosts.deletedAt),
  );

export const visibleToMembers = () =>
  and(
    isNull(mediaPosts.hiddenAt),
    isNull(mediaPosts.deletedAt),
    or(eq(mediaPosts.visibility, 'event'), isNotNull(mediaPosts.approvedAt)),
  );
