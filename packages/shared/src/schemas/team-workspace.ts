import { z } from 'zod';
import { TASK_STATUSES } from '../statuses.js';
import { blankToNull, hasNoNul, idSchema, NUL_MESSAGE } from './common.js';

export const SUPPORT_STAFF_ROLES = ['instructor', 'assistant', 'organizer'] as const;

export const WORKSPACE_LIMITS = {
  tasks: 100,
  devlogs: 200,
  tickets: 50,
  title: 120,
  taskDescription: 2000,
  devlogBody: 6000,
  ticketBody: 4000,
  resolution: 4000,
} as const;

const plainText = (label: string, max: number, required = true) =>
  z
    .string()
    .trim()
    .min(required ? 1 : 0, `${label} gir`)
    .max(max, `${label} en fazla ${max} karakter olabilir`)
    .refine(hasNoNul, NUL_MESSAGE);

const taskFields = z.object({
  title: plainText('Görev başlığı', WORKSPACE_LIMITS.title),
  description: plainText('Açıklama', WORKSPACE_LIMITS.taskDescription, false),
  assigneeId: z.preprocess(blankToNull, idSchema.nullable()),
  status: z.enum(TASK_STATUSES),
});
export const taskInputSchema = taskFields.extend({
  description: taskFields.shape.description.default(''),
  assigneeId: taskFields.shape.assigneeId.default(null),
  status: taskFields.shape.status.default('todo'),
});
export const updateTaskSchema = taskFields.partial();
export const taskStatusSchema = z.object({ status: z.enum(TASK_STATUSES) });
export type TaskInput = z.infer<typeof taskInputSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;

export const devlogInputSchema = z.object({
  title: plainText('Başlık', WORKSPACE_LIMITS.title),
  body: plainText('Günlük metni', WORKSPACE_LIMITS.devlogBody),
});
export type DevlogInput = z.infer<typeof devlogInputSchema>;

export const ticketInputSchema = z.object({
  subject: plainText('Konu', WORKSPACE_LIMITS.title),
  body: plainText('Açıklama', WORKSPACE_LIMITS.ticketBody),
});
export type TicketInput = z.infer<typeof ticketInputSchema>;

export const claimTicketSchema = z.object({ expectedAssigneeId: idSchema.nullable().default(null) });
export const resolveTicketSchema = z.object({
  resolution: plainText('Cevap', WORKSPACE_LIMITS.resolution),
});
