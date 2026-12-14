'use client';

import { reasonSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { Button, Checkbox, Notice, Select, TextArea } from '@/components/ui';
import { api, type ApiResult } from '@/lib/api';

const invalid = (message: string): ApiResult<never> => ({
  ok: false,
  error: { code: 'VALIDATION_FAILED', message, fields: {} },
});

/** Önizleme oluşturur ya da yeniden oluşturur (yeni tohum, eski önizleme geçersiz olur). */
export function CreatePreview({
  eventId,
  regenerate,
  disabled,
}: {
  eventId: string;
  regenerate: boolean;
  disabled: boolean;
}) {
  const router = useRouter();
  const [state, setState] = useState<{ pending: boolean; error?: string }>({ pending: false });

  async function create() {
    setState({ pending: true });
    const result = await api(`/events/${eventId}/teams/generations`, { method: 'POST', body: {} });
    if (result.ok) {
      setState({ pending: false });
      router.refresh();
    } else setState({ pending: false, error: result.error.message });
  }

  return (
    <div className="grid justify-items-start gap-3">
      <Button
        type="button"
        variant={regenerate ? 'quiet' : 'primary'}
        onClick={create}
        disabled={disabled}
        pending={state.pending}
        pendingLabel="Oluşturuluyor"
      >
        {regenerate ? 'Yeniden oluştur' : 'Önizleme oluştur'}
      </Button>
      {state.error && <Notice tone="danger">{state.error}</Notice>}
    </div>
  );
}

export function ApproveTeams({
  eventId,
  generationId,
  disabled,
}: {
  eventId: string;
  generationId: string;
  disabled: boolean;
}) {
  const router = useRouter();
  return (
    <ConfirmButton
      label="Takımları onayla"
      title="Takımlar onaylansın mı?"
      confirmLabel="Onayla"
      pendingLabel="Onaylanıyor"
      disabled={disabled}
      onConfirm={() =>
        api(`/events/${eventId}/teams/generations/${generationId}/approve`, { method: 'POST', body: {} })
      }
      onDone={() => router.refresh()}
    >
      <p>
        Takımlar kurulur ve herkes kendi takımını görür. Onaydan sonra önizleme yeniden oluşturulamaz;
        yalnızca tek tek üye taşıyabilirsin ve her taşıma gerekçeyle kayda geçer.
      </p>
      <p className="text-ink-soft">
        Önizlemeden sonra kadro ya da takım kuralları değiştiyse onay reddedilir; o zaman önizlemeyi yeniden
        oluştur.
      </p>
    </ConfirmButton>
  );
}

/** Üyeyi başka takıma taşır; takımsız kişiyi takıma ekler (örn. ayrılanın yerine gelen). */
export function MoveMember({
  eventId,
  participantId,
  name,
  currentTeamId,
  teams,
  label,
}: {
  eventId: string;
  participantId: string;
  name: string;
  currentTeamId: string | null;
  teams: { id: string; name: string }[];
  label: string;
}) {
  const router = useRouter();
  const [toTeamId, setToTeamId] = useState('');
  const [reason, setReason] = useState('');
  const [acknowledge, setAcknowledge] = useState(false);
  const targets = teams.filter((team) => team.id !== currentTeamId);

  return (
    <ConfirmButton
      label={label}
      title={currentTeamId ? `${name} başka takıma taşınsın mı?` : `${name} bir takıma eklensin mi?`}
      confirmLabel={currentTeamId ? 'Taşı' : 'Ekle'}
      pendingLabel={currentTeamId ? 'Taşınıyor' : 'Ekleniyor'}
      onConfirm={async () => {
        if (!toTeamId) return invalid('Hangi takıma gideceğini seç.');
        const parsed = reasonSchema.safeParse(reason);
        if (!parsed.success) return invalid(parsed.error.issues[0]?.message ?? 'Gerekçe yaz.');
        return api(`/events/${eventId}/teams/members/move`, {
          method: 'POST',
          body: { participantId, toTeamId, reason: parsed.data, acknowledgeRuleBreak: acknowledge },
        });
      }}
      onDone={() => router.refresh()}
    >
      <Select
        name="toTeamId"
        label="Hangi takıma?"
        placeholder="Takım seç"
        options={targets.map((team) => ({ value: team.id, label: team.name }))}
        value={toTeamId}
        onChange={(event) => setToTeamId(event.target.value)}
      />
      <TextArea
        name="reason"
        label="Gerekçe"
        hint="Zorunlu. Takım geçmişine ve denetim kaydına yazılır."
        rows={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      {currentTeamId && (
        <Checkbox
          name="acknowledgeRuleBreak"
          label="Bu taşıma ayrıldığı takımı kuralın altına düşürse de yapılsın"
          hint="İşaretlemezsen, taşıma bir takımı kuralın altında bırakıyorsa sistem reddeder."
          checked={acknowledge}
          onChange={(event) => setAcknowledge(event.target.checked)}
        />
      )}
    </ConfirmButton>
  );
}
