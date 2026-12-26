import type { Page, TASK_STATUSES, TICKET_STATUSES } from '@gamejam/shared';

export type TaskStatus = (typeof TASK_STATUSES)[number];
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export interface Task {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  assigneeId: string | null;
  updatedAt: string;
}
export interface TaskBoard {
  items: Task[];
  members: { id: string; name: string }[];
}
export interface Devlog {
  id: string;
  title: string;
  body: string;
  authorName: string;
  createdAt: string;
  updatedAt: string;
  mine: boolean;
}
export type DevlogPage = Page<Devlog> & { teamName: string };

export interface Ticket {
  id: string;
  subject: string;
  body: string;
  status: TicketStatus;
  creatorName: string;
  assigneeId: string | null;
  assigneeName: string | null;
  resolution: string | null;
  resolvedAt: string | null;
  createdAt: string;
  teamName: string;
  mine: boolean;
  canClaim: boolean;
  canResolve: boolean;
}
