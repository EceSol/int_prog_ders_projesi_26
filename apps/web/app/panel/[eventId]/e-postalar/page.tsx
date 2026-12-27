import { EMAIL_STATUSES, emailDeliveriesQuerySchema } from '@gamejam/shared';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ActionForm } from '@/components/action-form';
import { EmailTemplateEditor } from '@/components/email-template-editor';
import { StatusBadge } from '@/components/status-badge';
import { Button, EmptyState, Select, textLink } from '@/components/ui';
import { EMAIL_STATUS_LABELS } from '@/lib/labels';
import { formatDateTime } from '@/lib/selection';
import { getEmailDeliveries, getEmailTemplates, getPanelEvent } from '@/lib/server-api';

export const metadata = { title: 'E-postalar' };

export default async function EmailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { eventId } = await params;
  const raw = await searchParams;
  const parsed = emailDeliveriesQuerySchema.safeParse({ status: raw.status || undefined, page: raw.page });
  const query = parsed.success ? parsed.data : emailDeliveriesQuerySchema.parse({});
  const paramsFor = (page: number) =>
    new URLSearchParams({ page: String(page), ...(query.status ? { status: query.status } : {}) });
  const path = `/panel/${eventId}/e-postalar`;
  const [event, list, templates] = await Promise.all([
    getPanelEvent(eventId),
    getEmailDeliveries(eventId, paramsFor(query.page)),
    getEmailTemplates(eventId),
  ]);
  if (!event) notFound();
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  if (query.page > pages) redirect(`${path}?${paramsFor(pages)}`);
  const published = event.status === 'published';

  return (
    <div className="grid min-w-0 gap-8">
      <h1 className="text-3xl font-bold">E-postalar</h1>

      <section aria-labelledby="gonderimler" className="grid min-w-0 gap-4">
        <h2 id="gonderimler" className="text-xl font-bold">
          Gönderim durumu
        </h2>
        <form method="get" className="grid max-w-md items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Select
            name="status"
            label="Durum"
            placeholder="Tümü"
            defaultValue={query.status ?? ''}
            options={EMAIL_STATUSES.map((value) => ({ value, label: EMAIL_STATUS_LABELS[value] }))}
          />
          <Button variant="quiet" className="justify-self-start">
            Süz
          </Button>
        </form>
        {list.items.length === 0 ? (
          <EmptyState title={query.status ? 'Bu durumda e-posta yok' : 'Henüz e-posta gönderilmedi'} />
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {list.items.map((item) => (
              <li key={item.id} className="grid min-w-0 gap-2 py-4">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <h3 className="font-semibold">{item.label}</h3>
                  <StatusBadge
                    tone={
                      item.status === 'accepted'
                        ? 'good'
                        : item.status === 'failed' || item.status === 'uncertain'
                          ? 'bad'
                          : 'neutral'
                    }
                  >
                    {EMAIL_STATUS_LABELS[item.status]}
                  </StatusBadge>
                </div>
                <p className="text-ink-soft wrap-anywhere">
                  {item.recipient && `${item.recipient} · `}
                  {item.toEmail}
                </p>
                <p className="text-ink-soft">
                  {formatDateTime(item.acceptedAt ?? item.createdAt)}
                  {item.attempts > 1 && ` · ${item.attempts} deneme`}
                </p>
                {item.lastError && <p className="wrap-anywhere">{item.lastError}</p>}
                {published && item.canResend && (
                  <ActionForm
                    label="Yeniden gönder"
                    request={{
                      path: `/events/${eventId}/emails/${item.id}/resend`,
                      method: 'POST',
                      confirm:
                        item.status === 'uncertain'
                          ? 'Bu e-posta alıcıya ulaşmış olabilir. Yine de yeniden gönderilsin mi?'
                          : 'E-posta yeniden gönderilsin mi?',
                      success: 'E-posta yeniden sıraya alındı.',
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label="Sayfalar" className="flex flex-wrap items-center gap-4">
            {query.page > 1 && (
              <Link href={`${path}?${paramsFor(query.page - 1)}`} className={textLink}>
                Önceki
              </Link>
            )}
            <span>
              Sayfa {query.page} / {pages}
            </span>
            {query.page < pages && (
              <Link href={`${path}?${paramsFor(query.page + 1)}`} className={textLink}>
                Sonraki
              </Link>
            )}
          </nav>
        )}
        <p className="text-ink-soft">
          Davet e-postaları{' '}
          <Link href={`/panel/${eventId}/kabul`} className={textLink}>
            Kabul ve davet
          </Link>{' '}
          ekranından yeniden gönderilir.
        </p>
      </section>

      <section aria-labelledby="sablonlar" className="grid min-w-0 gap-4">
        <h2 id="sablonlar" className="text-xl font-bold">
          Şablonlar
        </h2>
        {templates.map((template) => (
          <EmailTemplateEditor
            key={template.key}
            label={template.custom ? `${template.label} (özel)` : template.label}
            variables={template.variables}
            path={`/events/${eventId}/emails/templates/${template.key}`}
            readOnly={event.status === 'archived'}
          />
        ))}
      </section>
    </div>
  );
}
