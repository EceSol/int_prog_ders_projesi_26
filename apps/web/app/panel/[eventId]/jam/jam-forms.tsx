'use client';

import {
  createDeadlineExtensionSchema,
  updateJamScheduleSchema,
  updateJamThemeSchema,
} from '@gamejam/shared';
import { DateTimeField } from '@/components/form-parts';
import { SaveForm } from '@/components/save-form';
import { Field, Select, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { JamOverview, JamTheme } from '@/lib/server-api';

export function ThemeForm({
  eventId,
  theme,
  readOnly,
}: {
  eventId: string;
  theme: JamTheme;
  readOnly: boolean;
}) {
  const revealAt = theme.themeTitle || (theme.revealAt && theme.revealAt > theme.now) ? theme.revealAt : null;
  return (
    <SaveForm
      schema={updateJamThemeSchema}
      readOnly={readOnly}
      resetKey={JSON.stringify([revealAt, theme.themeTitle, theme.themeDescription])}
      submitLabel="Yarışma temasını kaydet"
      send={(body) => api(`/events/${eventId}/jam/theme`, { method: 'PUT', body })}
    >
      {(errors) => (
        <>
          <Field
            name="themeTitle"
            label="Tema başlığı"
            defaultValue={theme.themeTitle ?? ''}
            maxLength={100}
            error={errors.themeTitle}
          />
          <TextArea
            name="themeDescription"
            label="Tema açıklaması"
            defaultValue={theme.themeDescription ?? ''}
            maxLength={4000}
            rows={4}
            error={errors.themeDescription}
          />
          <DateTimeField
            name="revealAt"
            label="Açıklanma zamanı"
            hint={
              theme.revealed
                ? 'İstanbul saati. Tema açıklandı.'
                : 'İstanbul saati. Katılımcılar temayı bu anda görmeye başlar.'
            }
            value={revealAt}
            readOnly={theme.revealed}
            error={errors.revealAt}
          />
        </>
      )}
    </SaveForm>
  );
}

/** Başlangıç, teslim son tarihi ve kurallar. Mevcut son tarihi değiştirmek gerekçe ister. */
export function ScheduleForm({
  eventId,
  schedule,
  readOnly,
}: {
  eventId: string;
  schedule: JamOverview['schedule'];
  readOnly: boolean;
}) {
  return (
    <SaveForm
      schema={updateJamScheduleSchema}
      readOnly={readOnly}
      resetKey={JSON.stringify(schedule)}
      send={(body) => api(`/events/${eventId}/jam/schedule`, { method: 'PUT', body })}
    >
      {(errors) => (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <DateTimeField
              name="startsAt"
              label="Jam başlangıcı"
              hint="İstanbul saati. Sürüm teslimi bu andan önce açılmaz."
              value={schedule?.startsAt}
              error={errors.startsAt}
            />
            <DateTimeField
              name="submissionDeadline"
              label="Teslim son tarihi"
              hint="İstanbul saati. Bu andan sonra takımlar değişiklik yapamaz."
              value={schedule?.submissionDeadline}
              error={errors.submissionDeadline}
            />
          </div>
          <TextArea
            name="rules"
            label="Jam kuralları"
            hint="Takımlar bu metni jam sayfasında görür."
            rows={6}
            defaultValue={schedule?.rules ?? ''}
            error={errors.rules}
          />
          <TextArea
            name="reason"
            label="Gerekçe"
            hint={
              schedule
                ? 'Teslim son tarihini değiştiriyorsan zorunlu. Denetim kaydına yazılır.'
                : 'İlk kurulumda gerekmez.'
            }
            rows={2}
            error={errors.reason}
          />
        </>
      )}
    </SaveForm>
  );
}

/** Bir takıma ya da bütün takımlara ek süre. Uzatma geri alınmaz; yalnızca ileri alır. */
export function ExtensionForm({
  eventId,
  teams,
  extensionCount,
  readOnly,
}: {
  eventId: string;
  teams: { id: string; label: string }[];
  /** Uzatma eklenince kutular boşalsın diye. */
  extensionCount: number;
  readOnly: boolean;
}) {
  return (
    <SaveForm
      schema={createDeadlineExtensionSchema}
      readOnly={readOnly}
      resetKey={String(extensionCount)}
      submitLabel="Süreyi uzat"
      pendingLabel="Uzatılıyor"
      savedMessage="Süre uzatıldı."
      send={(body) => api(`/events/${eventId}/jam/extensions`, { method: 'POST', body })}
    >
      {(errors) => (
        <>
          <Select
            name="teamId"
            label="Kime"
            options={teams.map((team) => ({ value: team.id, label: team.label }))}
            placeholder="Bütün takımlar"
            error={errors.teamId}
          />
          <DateTimeField
            name="newDeadline"
            label="Yeni son tarih"
            hint="İstanbul saati. Takımın şimdiki son tarihinden sonra olmalı."
            value={null}
            error={errors.newDeadline}
          />
          <Field
            name="reason"
            label="Gerekçe"
            hint="Zorunlu. Denetim kaydına yazılır."
            autoComplete="off"
            error={errors.reason}
          />
        </>
      )}
    </SaveForm>
  );
}
