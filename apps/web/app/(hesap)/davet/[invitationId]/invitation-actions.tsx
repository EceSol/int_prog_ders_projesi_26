'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { ConfirmButton } from '@/components/confirm-button';
import { Button, Checkbox, Notice, textLink } from '@/components/ui';
import { api } from '@/lib/api';
import { useApiForm } from '@/lib/use-api-form';

/** Kutu işaretliyse tarayıcı "on" gönderir; API'ye true gider. */
const acceptFormSchema = z.object({
  acceptRules: z
    .literal('on', 'Katılmak için kuralları ve devam koşulunu onaylaman gerekiyor')
    .transform(() => true as const),
});

export function InvitationActions({
  invitationId,
  rulesHref,
  canAccept,
  attendanceThreshold,
}: {
  invitationId: string;
  rulesHref: string;
  canAccept: boolean;
  attendanceThreshold: number;
}) {
  const router = useRouter();
  const { onSubmit, pending, error, fields } = useApiForm({
    schema: acceptFormSchema,
    send: (body) => api(`/invitations/${invitationId}/accept`, { method: 'POST', body }),
    onSuccess: () => {
      router.refresh(); // Sayfa "katılımın onaylandı" durumuyla yeniden çizilir.
      return true;
    },
  });

  const decline = (
    <ConfirmButton
      label="Daveti reddet"
      title="Daveti reddetmek istiyor musun?"
      confirmLabel="Evet, reddet"
      pendingLabel="Reddediliyor"
      tone="danger"
      onConfirm={() => api(`/invitations/${invitationId}/decline`, { method: 'POST', body: {} })}
      onDone={() => router.refresh()}
    >
      Bu etkinlikteki yerin hemen bırakılır ve başkasına verilebilir. Bu işlem geri alınamaz.
    </ConfirmButton>
  );

  if (!canAccept) return <div>{decline}</div>;

  // Ret düğmesi formun dışında: onay penceresi kendi düğmeleriyle formun içine girmesin.
  return (
    <>
      <form onSubmit={onSubmit} method="post" noValidate className="grid gap-5">
        <p>
          Onaylamadan önce{' '}
          <Link href={rulesHref} target="_blank" className={textLink}>
            etkinlik kurallarını oku
          </Link>{' '}
          (yeni sekmede açılır).
        </p>
        {error && <Notice tone="danger">{error.message}</Notice>}
        <Checkbox
          name="acceptRules"
          label={
            <>
              Etkinlik kurallarını okudum. Eğitimlere katılım oranım en az{' '}
              <strong>%{attendanceThreshold}</strong> olmazsa jam’e katılamayacağımı biliyorum.
            </>
          }
          error={fields.acceptRules}
        />
        <Button type="submit" pending={pending} pendingLabel="Onaylanıyor" className="min-h-12 w-full">
          Katılımımı onaylıyorum
        </Button>
      </form>
      <div>{decline}</div>
    </>
  );
}
