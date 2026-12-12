import { DEFAULT_CREATIVE_INPUT_TYPES } from '@gamejam/shared';
import type { Tx } from '../../db/client.js';
import { creativeInputTypes } from '../../db/schema/index.js';

/** Yeni etkinliğin yaratıcı girdi türleri: 2 kavram, 2 renk, 1 cümle. Sonra organizatör değiştirebilir. */
export async function insertDefaultInputTypes(tx: Tx, eventId: string) {
  await tx
    .insert(creativeInputTypes)
    .values(DEFAULT_CREATIVE_INPUT_TYPES.map((type, position) => ({ ...type, eventId, position })));
}
