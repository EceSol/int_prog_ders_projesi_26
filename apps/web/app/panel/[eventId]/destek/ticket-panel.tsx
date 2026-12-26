'use client';

import { claimTicketSchema, resolveTicketSchema, ticketInputSchema, WORKSPACE_LIMITS } from '@gamejam/shared';
import { useState } from 'react';
import { ActionForm } from '@/components/action-form';
import { SaveForm } from '@/components/save-form';
import { StatusBadge } from '@/components/status-badge';
import { buttonClass, EmptyState, Field, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import type { Ticket, TicketStatus } from '@/lib/workspace';

const states: Record<TicketStatus, string> = { open: 'Açık', in_progress: 'Üstlenildi', resolved: 'Çözüldü' };

function NewTicket({ base }: { base: string }) {
  const [revision, setRevision] = useState(0);
  return (
    <details className="max-w-xl rounded-control border border-line bg-surface p-4">
      <summary className={`${buttonClass('primary')} list-none`}>Destek talebi aç</summary>
      <div className="mt-4">
        <SaveForm
          schema={ticketInputSchema}
          send={(body) => api(base, { method: 'POST', body })}
          resetKey={String(revision)}
          onSaved={() => setRevision((value) => value + 1)}
          submitLabel="Talebi gönder"
        >
          {(fields) => (
            <>
              <Field
                name="subject"
                label="Konu"
                required
                maxLength={WORKSPACE_LIMITS.title}
                error={fields.subject}
              />
              <TextArea
                name="body"
                label="Açıklama"
                required
                maxLength={WORKSPACE_LIMITS.ticketBody}
                error={fields.body}
              />
            </>
          )}
        </SaveForm>
      </div>
    </details>
  );
}

export function TicketPanel({
  base,
  tickets,
  staff = false,
  readOnly,
}: {
  base: string;
  tickets: Ticket[];
  staff?: boolean;
  readOnly: boolean;
}) {
  return (
    <>
      {!staff && !readOnly && <NewTicket base={base} />}
      {tickets.length === 0 && <EmptyState title="Henüz destek talebi yok" />}
      <ul className="grid gap-3">
        {tickets.map((ticket) => {
          const path = `${base}/${ticket.id}`;
          return (
            <li
              key={ticket.id}
              id={`talep-${ticket.id}`}
              className="grid min-w-0 gap-3 rounded-control border border-line bg-surface p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="min-w-0 text-lg font-bold wrap-anywhere">{ticket.subject}</h2>
                <StatusBadge tone={ticket.status === 'resolved' ? 'good' : 'neutral'}>
                  {states[ticket.status]}
                </StatusBadge>
              </div>
              <p className="text-ink-soft wrap-anywhere">
                {staff && `${ticket.teamName} · `}
                {ticket.mine ? 'Sen' : ticket.creatorName} ·{' '}
                <time dateTime={ticket.createdAt}>{formatDateTime(ticket.createdAt)}</time>
              </p>
              <p className="whitespace-pre-wrap wrap-anywhere">{ticket.body}</p>
              {ticket.assigneeName && (
                <p className="text-ink-soft wrap-anywhere">Üstlenen kişi {ticket.assigneeName}</p>
              )}
              {ticket.resolution && (
                <div className="border-l-4 border-action pl-3">
                  <h3 className="font-semibold text-ink-soft">
                    Cevap
                    {ticket.resolvedAt && (
                      <>
                        {' '}
                        · <time dateTime={ticket.resolvedAt}>{formatDateTime(ticket.resolvedAt)}</time>
                      </>
                    )}
                  </h3>
                  <p className="whitespace-pre-wrap wrap-anywhere">{ticket.resolution}</p>
                </div>
              )}
              {!readOnly && ticket.canClaim && (
                <ActionForm
                  label={ticket.assigneeId ? 'Devral' : 'Üstlen'}
                  request={() => ({
                    path: `${path}/claim`,
                    method: 'POST',
                    body: claimTicketSchema.parse({ expectedAssigneeId: ticket.assigneeId }),
                  })}
                />
              )}
              {!readOnly && ticket.canResolve && (
                <SaveForm
                  schema={resolveTicketSchema}
                  send={(body) => api(`${path}/resolve`, { method: 'POST', body })}
                  submitLabel="Cevapla ve çöz"
                >
                  {(fields) => (
                    <TextArea
                      name="resolution"
                      label="Cevap"
                      required
                      maxLength={WORKSPACE_LIMITS.resolution}
                      error={fields.resolution}
                    />
                  )}
                </SaveForm>
              )}
              {!readOnly && !staff && ticket.mine && ticket.status !== 'resolved' && (
                <ActionForm
                  label="Talebi geri çek"
                  variant="danger"
                  request={() => ({
                    path,
                    method: 'DELETE',
                    confirm: 'Bu destek talebi geri çekilsin mi?',
                  })}
                />
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
