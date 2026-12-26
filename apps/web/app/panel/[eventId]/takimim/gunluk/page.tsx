import { idSchema, pageQuerySchema } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { buttonClass, EmptyState, textLink } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { getJson, getPanelEvent } from '@/lib/server-api';
import type { DevlogPage } from '@/lib/workspace';
import { TeamWorkspaceLinks, WorkspaceReadError } from '../workspace-parts';
import { LogActions, LogForm } from './log-forms';

export const metadata: Metadata = { title: 'Geliştirme günlüğü' };

export default async function LogsPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ sayfa?: string; takim?: string }>;
}) {
  const { eventId } = await params;
  const { sayfa, takim } = await searchParams;
  const parsed = pageQuerySchema.safeParse({ page: sayfa });
  const page = parsed.success ? parsed.data.page : 1;
  if (takim !== undefined && !idSchema.safeParse(takim).success) notFound();
  const base = `/events/${eventId}/${takim ? `teams/${takim}` : 'my/team'}/devlogs`;
  const [event, result] = await Promise.all([
    getPanelEvent(eventId),
    getJson<DevlogPage>(`${base}?page=${page}`),
  ]);
  if (!event) notFound();

  const readOnly = event.status === 'archived' || Boolean(takim);
  const href = (number: number) =>
    `/panel/${event.id}/takimim/gunluk?sayfa=${number}${takim ? `&takim=${takim}` : ''}`;
  const data = result.kind === 'ok' ? result.data : null;
  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <div className="grid min-w-0 gap-6">
      <h1 className="text-3xl font-bold tracking-tight">Geliştirme günlüğü</h1>
      {takim ? (
        <Link className={`${textLink} justify-self-start`} href={`/panel/${event.id}/jam#takip`}>
          Teslim takibine dön
        </Link>
      ) : (
        <TeamWorkspaceLinks eventId={event.id} current="gunluk" />
      )}
      {result.kind !== 'ok' && <WorkspaceReadError kind={result.kind} />}
      {data && (
        <>
          {takim && <h2 className="text-xl font-bold wrap-anywhere">{data.teamName}</h2>}
          {!readOnly && (
            <details className="max-w-xl rounded-control border border-line bg-surface p-4">
              <summary className={`${buttonClass('primary')} list-none`}>Günlük kaydı ekle</summary>
              <div className="mt-4">
                <LogForm path={base} firstPage={page > 1 ? href(1) : undefined} />
              </div>
            </details>
          )}
          {data.items.length === 0 && (
            <EmptyState title={data.total ? 'Bu sayfada kayıt yok' : 'Henüz günlük kaydı yok'} />
          )}
          <ul className="grid gap-3">
            {data.items.map((log) => (
              <li
                key={log.id}
                className="grid min-w-0 gap-2 rounded-control border border-line bg-surface p-4"
              >
                <h3 className="text-lg font-bold wrap-anywhere">{log.title}</h3>
                <p className="text-ink-soft wrap-anywhere">
                  {log.mine ? 'Sen' : log.authorName} ·{' '}
                  <time dateTime={log.createdAt}>{formatDateTime(log.createdAt)}</time>
                </p>
                <p className="whitespace-pre-wrap wrap-anywhere">{log.body}</p>
                {!readOnly && log.mine && <LogActions path={`${base}/${log.id}`} log={log} />}
              </li>
            ))}
          </ul>
          {(page > 1 || lastPage > 1) && (
            <nav aria-label="Günlük sayfaları" className="flex flex-wrap items-center gap-4">
              {page > 1 && (
                <Link className={textLink} href={href(Math.min(page - 1, lastPage))}>
                  Önceki sayfa
                </Link>
              )}
              {page <= lastPage && (
                <span className="text-ink-soft">
                  {page} / {lastPage}
                </span>
              )}
              {page < lastPage && (
                <Link className={textLink} href={href(page + 1)}>
                  Sonraki sayfa
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
