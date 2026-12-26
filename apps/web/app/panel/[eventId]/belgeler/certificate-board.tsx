'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CERTIFICATE_LABELS, type EventStatus } from '@gamejam/shared';
import { ActionForm } from '@/components/action-form';
import { api } from '@/lib/api';
import type { Registry } from '@/lib/communication';
import { formatDateTime } from '@/lib/selection';
import { Button, EmptyState, Field, Notice, Select, TextArea, textLink } from '@/components/ui';

function Issue({ path }: { path: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const [result, setResult] = useState<{ ok: boolean; text: string }>();
  return (
    <div className="grid justify-items-start gap-3">
      <Button
        variant="quiet"
        pending={pending}
        pendingLabel="Kontrol ediliyor"
        onClick={() => {
          if (
            !window.confirm(
              'Koşulları sağlayan herkese bu şablonla belge verilsin mi? Önceki belgeler değişmeyecek.',
            )
          )
            return;
          start(async () => {
            const response = await api<{ issued: number; eligible: number }>(path, { method: 'POST' });
            if (!response.ok) {
              setResult({ ok: false, text: response.error.message });
              return;
            }
            setResult({
              ok: true,
              text: `${response.data.eligible} uygun kayıt bulundu. ${response.data.issued} yeni belge verildi.`,
            });
            router.refresh();
          });
        }}
      >
        Uygun kişilere belge ver
      </Button>
      {result && <Notice tone={result.ok ? 'success' : 'danger'}>{result.text}</Notice>}
    </div>
  );
}
export function CertificateBoard({
  eventId,
  registry,
  status,
}: {
  eventId: string;
  registry: Registry;
  status: EventStatus;
}) {
  const base = `/events/${eventId}/certificates`;
  const [kind, setKind] = useState('participant');
  return (
    <div className="grid min-w-0 gap-6">
      <h1 className="text-3xl font-bold">Belge yönetimi</h1>
      {status !== 'archived' && (
        <details className="pixel-frame bg-surface p-5 [--frame:var(--line)]">
          <summary className="cursor-pointer font-pixel text-xl">Yeni şablon sürümü</summary>
          <ActionForm
            variant="primary"
            label="Şablonu kaydet"
            request={(form) => ({
              method: 'POST',
              path: base + '/templates',
              body: {
                kind,
                title: form.get('title'),
                body: form.get('body'),
                minAttendance: form.get('minAttendance') ? Number(form.get('minAttendance')) : null,
              },
              success: 'Yeni sürüm kaydedildi. Önceki belgeler korunuyor.',
            })}
          >
            <div className="mt-4">
              <Select
                label="Belge türü"
                name="kind"
                value={kind}
                onChange={(e) => setKind(e.target.value)}
                options={Object.entries(CERTIFICATE_LABELS).map(([value, label]) => ({ value, label }))}
              />
            </div>
            <Field label="Belge başlığı" name="title" minLength={2} maxLength={80} required />
            <TextArea
              label="Belge metni"
              name="body"
              hint="Ad, etkinlik, tarih, varsa ödül ve doğrulama bağlantısı otomatik eklenir."
              required
              minLength={2}
              maxLength={450}
            />
            {kind === 'participant' && (
              <Field
                type="number"
                label="En düşük devam oranı (%)"
                name="minAttendance"
                min={0}
                max={100}
                hint="Boş bırakırsan etkinliğin devam eşiği uygulanır. Sıfır girersen aktif katılım yeterlidir."
              />
            )}
          </ActionForm>
        </details>
      )}
      <section className="grid gap-4">
        <h2 className="text-xl font-bold">Şablonlar</h2>
        {!registry.templates.length && <EmptyState title="Henüz şablon yok" />}
        {registry.templates.map((t) => (
          <article
            key={t.id}
            className="pixel-frame grid min-w-0 gap-3 bg-surface p-5 wrap-anywhere [--frame:var(--line)]"
          >
            <p className="text-ink-soft">
              {CERTIFICATE_LABELS[t.kind]} · Sürüm {t.version}
            </p>
            <h3 className="text-lg font-bold">{t.title}</h3>
            <p>{t.body}</p>
            {t.kind === 'participant' && (
              <p>
                Devam koşulu · {t.minAttendance === null ? 'Etkinliğin devam eşiği' : '%' + t.minAttendance}
              </p>
            )}
            {t.kind === 'award' && <p>Açıklanan ödülleri kazanan takımların aktif üyelerine verilir.</p>}
            {status === 'published' && <Issue path={`${base}/templates/${t.id}/issue`} />}
          </article>
        ))}
      </section>
      <section className="grid gap-4">
        <h2 className="text-xl font-bold">Verilen belgeler · {registry.items.length}</h2>
        {registry.items.map((doc) => (
          <article className="grid gap-3 border-t border-line pt-4 wrap-anywhere" key={doc.id}>
            <h3 className="font-bold">
              {doc.holderName} · {doc.title}
            </h3>
            <p>
              {formatDateTime(doc.issuedAt)} · Sürüm {doc.version}
              {doc.category && ` · ${doc.category} · ${doc.rank}. sıra`}
            </p>
            <Link className={textLink} href={'/belge/' + doc.serialNo}>
              Belgeyi doğrula
            </Link>
            {doc.status === 'revoked' ? (
              <p className="text-danger">İptal edildi · {formatDateTime(doc.revokedAt)}</p>
            ) : (
              status !== 'archived' && (
                <details>
                  <summary className="cursor-pointer font-semibold">İptal işlemi</summary>
                  <ActionForm
                    variant="danger"
                    label="Belgeyi iptal et"
                    request={(f) => ({
                      method: 'POST',
                      path: `${base}/${doc.id}/revoke`,
                      body: { reason: f.get('reason') },
                      confirm: `${doc.holderName} adına verilen belge geçersiz olacak. Bu işlem geri alınamaz. Devam edilsin mi?`,
                    })}
                  >
                    <Field name="reason" label="İptal gerekçesi" minLength={5} maxLength={500} required />
                  </ActionForm>
                </details>
              )
            )}
          </article>
        ))}
      </section>
    </div>
  );
}
