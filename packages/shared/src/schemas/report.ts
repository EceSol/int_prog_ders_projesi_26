import { z } from 'zod';
import { CATEGORIES } from '../statuses.js';
import { blankToUndefined, idSchema, pageQuerySchema } from './common.js';
import { adminEventsQuerySchema } from './event-settings.js';

export const eventReportQuerySchema = z.object({
  category: z.preprocess(blankToUndefined, z.enum(CATEGORIES).optional()),
  facultyId: z.preprocess(blankToUndefined, idSchema.optional()),
});
export type EventReportQuery = z.infer<typeof eventReportQuerySchema>;

export const adminReportsQuerySchema = pageQuerySchema.extend({
  year: adminEventsQuerySchema.shape.year,
});
export type AdminReportsQuery = z.infer<typeof adminReportsQuerySchema>;
