'use client';

import { CATEGORY_LABELS, type Category, extendInvitationSchema, reasonSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { Field, Notice, TextArea } from '@/components/ui';
import { api, type ApiResult } from '@/lib/api';

const base = (eventId: string) => `/events/${eventId}/admission`;

/** Tarayıcıdaki ön kontrolün hatası, API hatasıyla aynı biçimde pencereye düşer. */
const invalid = (message: string): ApiResult<never> => ({
  ok: false,
  error: { code: 'VALIDATION_ERROR', message, fields: {} },
});

export function PublishResults({
  eventId,
  published,
  scheduledAt,
}: {
  eventId: string;
  /** Açıklandıysa düğme gizlenir; az önce buradan açıklandıysa sonuç özeti yenilemeden sonra da görünür kalır. */
  published: boolean;
  scheduledAt: string | null;
}) {
  const router = useRouter();
  const [result, setResult] = useState<{ invited: number; unplaced: number }>();
  if (published && !result) return null;
  return (
    <div className="grid justify-items-start gap-3">
      {!published && (
        <ConfirmButton
          label="Sonuçları şimdi açıkla"
          title="Seçim sonuçları açıklansın mı?"
          confirmLabel="Açıkla"
          pendingLabel="Açıklanıyor"
          onConfirm={async () => {
            const response = await api<{ invited: number; unplaced: number }>(`${base(eventId)}/publish`, {
              method: 'POST',
              body: {},
            });
            if (response.ok) setResult(response.data);
            return response;
          }}
          onDone={() => router.refresh()}
        >
          <p>
            Asil listedekilere davet, yedeklere sıra bilgisi, seçilmeyenlere sonuç e-postası gider. Açıklanan
            sonuç geri alınamaz.
          </p>
          {scheduledAt && (
            <p className="text-ink-soft">
              Beklersen sonuçlar {scheduledAt} tarihinde kendiliğinden açıklanır.
            </p>
          )}
        </ConfirmButton>
      )}
      {result && (
        <Notice tone={result.unplaced > 0 ? 'danger' : 'success'}>
          {result.invited} kişiye davet açıldı.
          {result.unplaced > 0 &&
            ` ${result.unplaced} asil kişiye yer kalmadığı ya da son yanıt tarihi geçtiği için davet açılamadı.`}
        </Notice>
      )}
    </div>
  );
}

export function InviteNext({ eventId, category }: { eventId: string; category: Category }) {
  const router = useRouter();
  return (
    <ConfirmButton
      label="Sıradaki yedeği davet et"
      title={`${CATEGORY_LABELS[category]} yedeklerinden sıradaki davet edilsin mi?`}
      confirmLabel="Davet et"
      pendingLabel="Davet ediliyor"
      onConfirm={() => api(`${base(eventId)}/invite-next`, { method: 'POST', body: { category } })}
      onDone={() => router.refresh()}
    >
      <p>Yedek listede sırası en önde olan kişiye davet e-postası gider ve bir yer onun için ayrılır.</p>
    </ConfirmButton>
  );
}

export function InviteApplication({
  eventId,
  applicationId,
  name,
}: {
  eventId: string;
  applicationId: string;
  name: string;
}) {
  const router = useRouter();
  return (
    <ConfirmButton
      label="Davet et"
      title={`${name} davet edilsin mi?`}
      confirmLabel="Davet et"
      pendingLabel="Davet ediliyor"
      onConfirm={() =>
        api(`${base(eventId)}/applications/${applicationId}/invite`, { method: 'POST', body: {} })
      }
      onDone={() => router.refresh()}
    >
      <p>Sıra beklemeden bu kişiye davet e-postası gider ve bir yer onun için ayrılır.</p>
    </ConfirmButton>
  );
}

export function ResendInvitation({
  eventId,
  invitationId,
  name,
}: {
  eventId: string;
  invitationId: string;
  name: string;
}) {
  const router = useRouter();
  return (
    <ConfirmButton
      label="E-postayı yeniden gönder"
      title={`${name} için davet e-postası yeniden gönderilsin mi?`}
      confirmLabel="Yeniden gönder"
      pendingLabel="Gönderiliyor"
      onConfirm={() =>
        api(`${base(eventId)}/invitations/${invitationId}/resend`, { method: 'POST', body: {} })
      }
      onDone={() => router.refresh()}
    >
      <p>Aynı davet yeni bir bağlantıyla gönderilir. Yanıt süresi baştan başlamaz.</p>
    </ConfirmButton>
  );
}

export function ExtendInvitation({
  eventId,
  invitationId,
  name,
}: {
  eventId: string;
  invitationId: string;
  name: string;
}) {
  const router = useRouter();
  const [hours, setHours] = useState('24');
  const [reason, setReason] = useState('');
  return (
    <ConfirmButton
      label="Süreyi uzat"
      title={`${name} için yanıt süresi uzatılsın mı?`}
      confirmLabel="Uzat"
      pendingLabel="Uzatılıyor"
      onConfirm={async () => {
        const parsed = extendInvitationSchema.safeParse({ hours: Number(hours), reason });
        if (!parsed.success) return invalid(parsed.error.issues[0]?.message ?? 'Bilgileri kontrol et.');
        return api(`${base(eventId)}/invitations/${invitationId}/extend`, {
          method: 'POST',
          body: parsed.data,
        });
      }}
      onDone={() => router.refresh()}
    >
      <Field
        name="hours"
        label="Kaç saat eklensin?"
        hint="1 ile 168 saat (7 gün) arası."
        type="number"
        inputMode="numeric"
        min={1}
        max={168}
        value={hours}
        onChange={(event) => setHours(event.target.value)}
      />
      <TextArea
        name="reason"
        label="Gerekçe"
        hint="Kayıt defterine yazılır, kişiye gönderilmez."
        rows={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </ConfirmButton>
  );
}

export function CancelParticipant({
  eventId,
  participantId,
  name,
}: {
  eventId: string;
  participantId: string;
  name: string;
}) {
  const router = useRouter();
  const [reason, setReason] = useState('');
  return (
    <ConfirmButton
      label="Katılımı iptal et"
      title={`${name} adlı kişinin katılımı iptal edilsin mi?`}
      confirmLabel="Katılımı iptal et"
      pendingLabel="İptal ediliyor"
      tone="danger"
      onConfirm={async () => {
        const parsed = reasonSchema.safeParse(reason);
        if (!parsed.success) return invalid(parsed.error.issues[0]?.message ?? 'Gerekçe yaz.');
        return api(`${base(eventId)}/participants/${participantId}/cancel`, {
          method: 'POST',
          body: { reason: parsed.data },
        });
      }}
      onDone={() => router.refresh()}
    >
      <p>
        Kişi bu etkinliğin katılımcısı olmaktan çıkar ve yeri boşalır. Yedekten otomatik davet açıksa sıradaki
        kişi davet edilir. Bu işlem geri alınamaz.
      </p>
      <TextArea
        name="reason"
        label="Gerekçe"
        hint="Kayıt defterine yazılır."
        rows={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </ConfirmButton>
  );
}
