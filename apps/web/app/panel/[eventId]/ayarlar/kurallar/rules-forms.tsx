'use client';

import { MAX_GAME_BUILD_MB, TIE_BREAKERS, updateSettingsSchema } from '@gamejam/shared';
import type { ReactNode } from 'react';
import { DateTimeField, FormSection, NumberField, ToggleField } from '@/components/form-parts';
import { OrderedPicker } from '@/components/ordered-picker';
import { SaveForm } from '@/components/save-form';
import { Field, TextArea } from '@/components/ui';
import { api } from '@/lib/api';
import type { EventSettingsData } from '@/lib/server-api';

const TIE_BREAKER_LABELS: Record<(typeof TIE_BREAKERS)[number], string> = {
  priority: 'Öncelik grubu',
  gpa: 'Not ortalaması',
  submitted_at: 'Başvuru zamanı',
};

/** Her bölüm kendi kaydeder ve yalnızca kendi alanlarını gönderir: birini değiştirmek diğerlerine dokunmaz. */
function Section({
  eventId,
  readOnly,
  title,
  description,
  values,
  children,
}: {
  eventId: string;
  readOnly: boolean;
  title: string;
  description: string;
  /** Bölümün kaydedilmiş değerleri: değişince kutular yeniden kurulur. */
  values: unknown;
  children: (errors: Record<string, string>) => ReactNode;
}) {
  return (
    <FormSection title={title} description={description}>
      <SaveForm
        schema={updateSettingsSchema}
        readOnly={readOnly}
        resetKey={JSON.stringify(values)}
        send={(body) => api(`/events/${eventId}/settings`, { method: 'PATCH', body })}
      >
        {children}
      </SaveForm>
    </FormSection>
  );
}

export function RulesForms({
  eventId,
  settings: s,
  readOnly,
}: {
  eventId: string;
  settings: EventSettingsData;
  readOnly: boolean;
}) {
  const common = { eventId, readOnly };
  return (
    <>
      <Section
        {...common}
        title="Başvuru"
        description="Kimlerin başvurabileceği."
        values={[s.allowedEmailDomains]}
      >
        {(errors) => (
          <TextArea
            name="allowedEmailDomains"
            label="İzin verilen e-posta alan adları"
            rows={4}
            defaultValue={s.allowedEmailDomains.join('\n')}
            error={errors.allowedEmailDomains}
            hint="Her satıra bir alan adı, @ işareti olmadan (örn. ogr.ornek.edu.tr). Liste boşsa alan adı kısıtı yoktur."
          />
        )}
      </Section>

      <Section
        {...common}
        title="Seçim"
        description="Başvuruların nasıl puanlanıp sıralanacağı."
        values={[
          s.evaluatorsPerApplication,
          s.scoreThreshold,
          s.scoreGapAlert,
          s.priorityClassYears,
          s.priorityClassPoints,
          s.previousRejectionPoints,
          s.tieBreakers,
          s.selectionResultsAt,
          s.showWaitlistRank,
        ]}
      >
        {(errors) => (
          <>
            <NumberField
              name="evaluatorsPerApplication"
              label="Başvuru başına değerlendirici"
              value={s.evaluatorsPerApplication}
              error={errors.evaluatorsPerApplication}
              hint="1 ile 10 arası."
            />
            <NumberField
              name="scoreThreshold"
              label="Puan eşiği"
              value={s.scoreThreshold}
              error={errors.scoreThreshold}
              hint="0 ile 100 arası. Bunun altında kalan başvuru seçilmez."
            />
            <NumberField
              name="scoreGapAlert"
              label="Puan farkı uyarısı"
              value={s.scoreGapAlert}
              error={errors.scoreGapAlert}
              hint="İki değerlendiricinin puanı bundan fazla ayrışırsa uyarı çıkar (0 ile 100 arası)."
            />
            <Field
              name="priorityClassYears"
              label="Öncelik alan sınıflar"
              defaultValue={s.priorityClassYears.join(', ')}
              error={errors.priorityClassYears}
              inputMode="numeric"
              autoComplete="off"
              hint="Sınıf numaralarını virgülle ayır (örn. 2, 3). Boş bırakırsan hiçbir sınıf öncelik almaz."
              className="sm:max-w-72"
            />
            <NumberField
              name="priorityClassPoints"
              label="Öncelikli sınıfa eklenen puan"
              value={s.priorityClassPoints}
              error={errors.priorityClassPoints}
            />
            <NumberField
              name="previousRejectionPoints"
              label="Önceki yıl reddedilene eklenen puan"
              value={s.previousRejectionPoints}
              error={errors.previousRejectionPoints}
            />
            <OrderedPicker
              name="tieBreakers"
              label="Eşitlik bozma sırası"
              options={TIE_BREAKERS.map((value) => ({ value, label: TIE_BREAKER_LABELS[value] }))}
              initial={s.tieBreakers}
              error={errors.tieBreakers}
              hint="Puanlar eşit çıkarsa yukarıdan aşağıya bu ölçütlere bakılır."
              emptyText="Hiç ölçüt yok: eşitlikte yalnızca başvuru numarası belirler."
            />
            <DateTimeField
              name="selectionResultsAt"
              label="Seçim sonuçlarının açıklanacağı an"
              value={s.selectionResultsAt}
              error={errors.selectionResultsAt}
              hint="İstanbul saati. Boş bırakılırsa tarih belirlenmemiştir."
            />
            <ToggleField
              name="showWaitlistRank"
              label="Yedekteki kişiye sırasını göster"
              defaultChecked={s.showWaitlistRank}
              error={errors.showWaitlistRank}
            />
          </>
        )}
      </Section>

      <Section
        {...common}
        title="Davet"
        description="Kabul edilenlerin ne kadar sürede yanıt vereceği ve yedeklerin davet edilmesi."
        values={[
          s.invitationHours,
          s.minResponseHours,
          s.autoInviteWaitlist,
          s.lastWaitlistInviteAt,
          s.lastResponseAt,
        ]}
      >
        {(errors) => (
          <>
            <NumberField
              name="invitationHours"
              label="Davet yanıt süresi (saat)"
              value={s.invitationHours}
              error={errors.invitationHours}
              hint="1 ile 720 arası. Süre, e-posta gönderildiği anda başlar."
            />
            <NumberField
              name="minResponseHours"
              label="En az yanıt süresi (saat)"
              value={s.minResponseHours}
              error={errors.minResponseHours}
              hint="Bu kadar süre kalmadıysa yeni davet çıkmaz."
            />
            <ToggleField
              name="autoInviteWaitlist"
              label="Yer açılınca sıradaki yedeği otomatik davet et"
              hint="Kapalıysa yedek daveti organizatör onayıyla yapılır."
              defaultChecked={s.autoInviteWaitlist}
              error={errors.autoInviteWaitlist}
            />
            <DateTimeField
              name="lastWaitlistInviteAt"
              label="Son yedek daveti"
              value={s.lastWaitlistInviteAt}
              error={errors.lastWaitlistInviteAt}
              hint="İstanbul saati. Bundan sonra yedek davet edilmez. Son yanıt tarihinden önce olmalı."
            />
            <DateTimeField
              name="lastResponseAt"
              label="Son yanıt tarihi"
              value={s.lastResponseAt}
              error={errors.lastResponseAt}
              hint="İstanbul saati. Eğitimin başlangıcından önce olmalı."
            />
          </>
        )}
      </Section>

      <Section
        {...common}
        title="Yoklama"
        description="Devam oranının nasıl hesaplanacağı."
        values={[s.attendanceThreshold, s.lateCountsAsPercent, s.excusedLeavesDenominator]}
      >
        {(errors) => (
          <>
            <NumberField
              name="attendanceThreshold"
              label="Devam eşiği (%)"
              value={s.attendanceThreshold}
              error={errors.attendanceThreshold}
              hint="0 ile 100 arası. Bunun altında kalanlar eşik altı listesine girer."
            />
            <NumberField
              name="lateCountsAsPercent"
              label="Geç gelme kaç yüzde sayılır (%)"
              value={s.lateCountsAsPercent}
              error={errors.lateCountsAsPercent}
              hint="0 ile 100 arası. 50 yazarsan geç gelinen oturum yarım katılım sayılır."
            />
            <ToggleField
              name="excusedLeavesDenominator"
              label="Mazeretli devamsızlıklar devam oranının paydasına dahil"
              defaultChecked={s.excusedLeavesDenominator}
              error={errors.excusedLeavesDenominator}
            />
          </>
        )}
      </Section>

      <Section
        {...common}
        title="Yaratıcı girdi ve takımlar"
        description="Takımların kaç kişiden kurulacağı."
        values={[s.creativeInputDeadline, s.teamCount, s.programmersPerTeam, s.designersPerTeam]}
      >
        {(errors) => (
          <>
            <DateTimeField
              name="creativeInputDeadline"
              label="Yaratıcı girdi için son an"
              value={s.creativeInputDeadline}
              error={errors.creativeInputDeadline}
              hint="İstanbul saati. Boş bırakılırsa tarih belirlenmemiştir."
            />
            <NumberField
              name="teamCount"
              label="Takım sayısı"
              value={s.teamCount}
              error={errors.teamCount}
              hint="1 ile 100 arası."
            />
            <NumberField
              name="programmersPerTeam"
              label="Takım başına programcı"
              value={s.programmersPerTeam}
              error={errors.programmersPerTeam}
            />
            <NumberField
              name="designersPerTeam"
              label="Takım başına tasarımcı"
              value={s.designersPerTeam}
              error={errors.designersPerTeam}
              hint="Bir takımda en az bir kişi olmalı."
            />
          </>
        )}
      </Section>

      <Section
        {...common}
        title="Jüri ve oylama"
        description="Sonuçların ve oylamanın tarihleri."
        values={[s.juryResultsAt, s.votingStartsAt, s.votingEndsAt]}
      >
        {(errors) => (
          <>
            <DateTimeField
              name="juryResultsAt"
              label="Jüri sonuçlarının açıklanacağı an"
              value={s.juryResultsAt}
              error={errors.juryResultsAt}
              hint="İstanbul saati. Boş bırakılırsa tarih belirlenmemiştir."
            />
            <DateTimeField
              name="votingStartsAt"
              label="Oylama başlangıcı"
              value={s.votingStartsAt}
              error={errors.votingStartsAt}
              hint="İstanbul saati."
            />
            <DateTimeField
              name="votingEndsAt"
              label="Oylama bitişi"
              value={s.votingEndsAt}
              error={errors.votingEndsAt}
              hint="İstanbul saati. Başlangıçtan sonra olmalı."
            />
          </>
        )}
      </Section>

      <Section
        {...common}
        title="Dosya kotaları"
        description="Yüklenen dosyaların boyut sınırları, megabayt (MB) olarak."
        values={[s.userStorageLimitMb, s.eventStorageLimitMb, s.maxGameBuildMb]}
      >
        {(errors) => (
          <>
            <NumberField
              name="userStorageLimitMb"
              label="Kişi başına kota (MB)"
              value={s.userStorageLimitMb}
              error={errors.userStorageLimitMb}
            />
            <NumberField
              name="eventStorageLimitMb"
              label="Etkinlik toplam kotası (MB)"
              value={s.eventStorageLimitMb}
              error={errors.eventStorageLimitMb}
            />
            <NumberField
              name="maxGameBuildMb"
              label="Oyun paketi en çok (MB)"
              hint={'1 ile ' + MAX_GAME_BUILD_MB + ' MB arasında bir sınır gir.'}
              value={s.maxGameBuildMb}
              error={errors.maxGameBuildMb}
            />
          </>
        )}
      </Section>
    </>
  );
}
