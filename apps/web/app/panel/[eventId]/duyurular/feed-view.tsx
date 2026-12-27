'use client';
import {
  ANNOUNCEMENT_EMAIL_TEMPLATE_VARIABLES,
  EVENT_ROLES,
  EVENT_ROLE_LABELS,
  type EventStatus,
} from '@gamejam/shared';
import Link from 'next/link';
import { ActionForm } from '@/components/action-form';
import { EmailTemplateEditor } from '@/components/email-template-editor';
import { Checkbox, EmptyState, Field, TextArea, textLink } from '@/components/ui';
import { formatDateTime } from '@/lib/selection';
import type { Feed } from '@/lib/communication';

export function FeedView({ feed, eventId, status }: { feed: Feed; eventId: string; status: EventStatus }) {
  const published = status === 'published';
  const path = `/events/${eventId}/announcements`;
  const unread = feed.items.filter((i) => i.notificationId && !i.readAt).length;
  return (
    <div className="grid min-w-0 gap-6">
      <div>
        <h1 className="text-3xl font-bold">Duyurular</h1>
        {published && (
          <p className="mt-2 text-ink-soft">
            {unread ? `${unread} okunmamış duyuru` : 'Okunmamış duyurun yok.'}
          </p>
        )}
      </div>
      {feed.personal.length > 0 && (
        <section aria-labelledby="kisisel-bildirimler" className="grid gap-3">
          <h2 id="kisisel-bildirimler" className="text-xl font-bold">
            Sana özel bildirimler
          </h2>
          {feed.personal.map((item) => (
            <article key={item.id} className="grid gap-2 rounded-control border border-line bg-surface p-4">
              <h3 className="font-bold">
                {item.link ? (
                  <Link href={item.link} className={textLink}>
                    {item.title}
                  </Link>
                ) : (
                  item.title
                )}
              </h3>
              {item.body && <p>{item.body}</p>}
              <p className="text-ink-soft">
                {formatDateTime(item.createdAt)}
                {item.readAt && ' · Okundu'}
              </p>
              {published && !item.readAt && (
                <ActionForm
                  label="Okundu işaretle"
                  request={() => ({ path: `${path}/notifications/${item.id}/read`, method: 'POST' })}
                />
              )}
            </article>
          ))}
        </section>
      )}
      {feed.manage && published && (
        <details className="pixel-frame bg-surface p-5 [--frame:var(--line)]">
          <summary className="cursor-pointer font-pixel text-xl">Yeni duyuru</summary>
          <ActionForm
            label="Duyuruyu kaydet"
            variant="primary"
            reset
            request={(f) => {
              const isPublic = f.has('isPublic');
              const publishAt = f.get('publishAt');
              return {
                path,
                method: 'POST',
                body: {
                  title: f.get('title'),
                  body: f.get('body'),
                  targetRoles: f.getAll('role'),
                  isPublic,
                  sendEmail: f.has('sendEmail'),
                  publishAt: publishAt || null,
                },
                confirm: `${publishAt ? 'Duyuru planlansın mı?' : 'Duyuru şimdi yayımlansın mı?'} ${isPublic ? 'Etkinlik sayfasında herkes okuyabilir.' : 'Yalnızca seçilen roller ve yöneticiler görebilir.'}`,
                success: 'Duyuru kaydedildi.',
              };
            }}
          >
            <div className="mt-4">
              <Field label="Başlık" name="title" minLength={2} maxLength={120} required />
            </div>
            <TextArea label="Duyuru metni" name="body" required minLength={2} maxLength={4000} />
            <fieldset>
              <legend className="mb-2 font-semibold">Panelde kimlere gönderilsin?</legend>
              <div className="grid gap-x-3 sm:grid-cols-2">
                {EVENT_ROLES.map((role) => (
                  <Checkbox key={role} name="role" value={role} label={EVENT_ROLE_LABELS[role]} />
                ))}
              </div>
            </fieldset>
            <Checkbox label="Seçilen kişilere e-posta da gönder" name="sendEmail" />
            <Checkbox
              label="Etkinlik sayfasında herkese açık yayımla"
              name="isPublic"
              hint="Bu seçenekte oturum açmayan ziyaretçiler de metni okuyabilir."
            />
            <Field
              label="Yayın zamanı (İstanbul)"
              name="publishAt"
              type="datetime-local"
              hint="Hemen yayımlamak için boş bırak."
            />
          </ActionForm>
        </details>
      )}
      {feed.manage && (
        <EmailTemplateEditor
          label="Duyuru e-posta şablonu"
          variables={ANNOUNCEMENT_EMAIL_TEMPLATE_VARIABLES}
          path={`${path}/email-template`}
          readOnly={status === 'archived'}
        />
      )}
      {feed.items.length === 0 && <EmptyState title="Henüz duyuru yok" />}
      {feed.items.map((item) => (
        <article
          key={item.id}
          className="pixel-frame grid min-w-0 gap-3 bg-surface p-5 wrap-anywhere [--frame:var(--line)]"
        >
          <p className="font-semibold text-ink-soft">
            {item.dispatchedAt ? 'Yayımlandı' : 'Planlandı'} · {formatDateTime(item.publishAt)}{' '}
            {item.isPublic && ' · Herkese açık'}
          </p>
          <h2 className="text-xl font-bold">{item.title}</h2>
          <p className="whitespace-pre-wrap">{item.body}</p>
          {feed.manage && (
            <p className="text-ink-soft">
              {item.targetRoles.map((role) => EVENT_ROLE_LABELS[role]).join(', ')}
              {item.sendEmail && ' · E-posta'}
            </p>
          )}
          {item.notificationId &&
            (item.readAt ? (
              <p className="text-ink-soft">Okundu · {formatDateTime(item.readAt)}</p>
            ) : (
              published && (
                <ActionForm
                  label="Okundu işaretle"
                  request={() => ({
                    path: `${path}/notifications/${item.notificationId}/read`,
                    method: 'POST',
                  })}
                />
              )
            ))}
          {feed.manage && published && !item.dispatchedAt && (
            <ActionForm
              label="Yayını iptal et"
              variant="danger"
              request={() => ({
                path: path + '/' + item.id,
                method: 'DELETE',
                confirm: 'Bu planlı duyuru silinsin mi?',
              })}
            />
          )}
        </article>
      ))}
    </div>
  );
}
