'use client';

import { useState } from 'react';
import {
  ANNOUNCEMENT_EMAIL_BODY_MAX,
  ANNOUNCEMENT_EMAIL_SUBJECT_MAX,
  type AnnouncementEmailTemplate,
  type AnnouncementEmailTemplateInput,
} from '@gamejam/shared';
import { Button, Field, Notice, TextArea } from '@/components/ui';
import { api, type ApiResult } from '@/lib/api';

type TemplateRequest = { method: 'GET' | 'DELETE' } | { method: 'PUT'; body: AnnouncementEmailTemplateInput };

const VARIABLE_LABELS: Record<string, string> = {
  name: 'Alıcının adı',
  eventName: 'Etkinliğin adı',
  title: 'Başlık',
  body: 'Duyurunun metni',
  message: 'Hatırlatmanın metni',
  url: 'İlgili sayfanın bağlantısı',
  link: 'Tek kullanımlık hesap bağlantısı',
  category: 'Kategori',
  deadline: 'Son başvuru tarihi',
  expiresAt: 'Son yanıt tarihi',
  reason: 'Organizatörün gerekçesi',
  rankText: 'Yedek sırası',
  change: 'Yapılan değişiklik',
  when: 'Eğitimin zamanı',
  location: 'Eğitimin yeri',
};

export function EmailTemplateEditor({
  path,
  readOnly,
  label,
  variables,
}: {
  path: string;
  readOnly: boolean;
  label: string;
  variables: readonly string[];
}) {
  const [template, setTemplate] = useState<AnnouncementEmailTemplate>();
  const [pending, setPending] = useState<TemplateRequest['method']>();
  const [feedback, setFeedback] = useState<ApiResult<string>>();

  async function request(options: TemplateRequest) {
    if (pending) return;
    setPending(options.method);
    setFeedback(undefined);
    const response = await api<AnnouncementEmailTemplate>(path, options);
    setPending(undefined);
    if (!response.ok) {
      setFeedback(response);
      return;
    }
    setTemplate(response.data);
    if (options.method !== 'GET') {
      setFeedback({
        ok: true,
        data: options.method === 'PUT' ? 'E-posta şablonu kaydedildi.' : 'Varsayılan şablona dönüldü.',
      });
    }
  }

  const errors = feedback?.ok === false ? feedback.error.fields : undefined;
  return (
    <details
      className="pixel-frame min-w-0 bg-surface p-5 [--frame:var(--line)]"
      onToggle={(event) => {
        if (event.currentTarget.open && !template) void request({ method: 'GET' });
      }}
    >
      <summary className="cursor-pointer font-pixel text-xl">{label}</summary>
      <div className="mt-4 grid min-w-0 gap-4">
        {pending === 'GET' && <p role="status">E-posta şablonu yükleniyor…</p>}
        {template && (
          <>
            <p className="text-ink-soft">
              {template.custom ? 'Özel şablon kullanılıyor.' : 'Varsayılan şablon kullanılıyor.'}{' '}
              {readOnly && 'Etkinlik arşivde olduğu için şablon salt okunur.'}
            </p>
            <div className="grid gap-2">
              <p>Konu ve metinde kullanabileceğin değişkenler</p>
              <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-soft">
                {variables.map((variable) => (
                  <li key={variable}>
                    <code className="font-semibold text-ink">{`{{ ${variable} }}`}</code>{' '}
                    {VARIABLE_LABELS[variable]}
                  </li>
                ))}
              </ul>
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (readOnly) return;
                const { subject, body } = template;
                void request({ method: 'PUT', body: { subject, body } });
              }}
            >
              <fieldset className="grid min-w-0 gap-4" disabled={Boolean(pending)}>
                <Field
                  label="E-posta konusu"
                  name="subject"
                  value={template.subject}
                  onChange={(event) => {
                    setTemplate({ ...template, subject: event.target.value });
                    setFeedback(undefined);
                  }}
                  readOnly={readOnly}
                  required={!readOnly}
                  maxLength={ANNOUNCEMENT_EMAIL_SUBJECT_MAX}
                  error={errors?.subject}
                />
                <TextArea
                  label="E-posta metni"
                  name="body"
                  value={template.body}
                  onChange={(event) => {
                    setTemplate({ ...template, body: event.target.value });
                    setFeedback(undefined);
                  }}
                  readOnly={readOnly}
                  required={!readOnly}
                  maxLength={ANNOUNCEMENT_EMAIL_BODY_MAX}
                  rows={7}
                  error={errors?.body}
                />
                {!readOnly && (
                  <div className="flex flex-wrap gap-3">
                    <Button type="submit" pending={pending === 'PUT'} pendingLabel="Kaydediliyor">
                      Şablonu kaydet
                    </Button>
                    {template.custom && (
                      <Button
                        type="button"
                        variant="quiet"
                        pending={pending === 'DELETE'}
                        pendingLabel="Varsayılana dönülüyor"
                        onClick={() => {
                          if (
                            window.confirm('Özel e-posta şablonu silinsin ve varsayılan şablona dönülsün mü?')
                          )
                            void request({ method: 'DELETE' });
                        }}
                      >
                        Varsayılana dön
                      </Button>
                    )}
                  </div>
                )}
              </fieldset>
            </form>
          </>
        )}
        {feedback && (
          <Notice tone={feedback.ok ? 'success' : 'danger'}>
            {feedback.ok ? feedback.data : feedback.error.message}
          </Notice>
        )}
        {!template && feedback?.ok === false && (
          <Button
            className="justify-self-start"
            type="button"
            variant="quiet"
            onClick={() => void request({ method: 'GET' })}
          >
            Yeniden dene
          </Button>
        )}
      </div>
    </details>
  );
}
