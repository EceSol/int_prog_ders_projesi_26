'use client';

import { applicationDraftSchema, CATEGORIES, CATEGORY_LABELS, CLASS_YEAR_LABELS } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { type ReactNode, useRef, useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { ToggleField } from '@/components/form-parts';
import { Button, Checkbox, Field, Notice, Select, TextArea } from '@/components/ui';
import { type ApiResult, api } from '@/lib/api';
import type { ApplicationView, FormFieldView } from '@/lib/server-api';
import { useApiForm } from '@/lib/use-api-form';
import { TranscriptUpload } from './transcript-upload';

const CLASS_YEAR_OPTIONS = CLASS_YEAR_LABELS.map((label, index) => ({ value: String(index), label }));
const CATEGORY_OPTIONS = CATEGORIES.map((value) => ({ value, label: CATEGORY_LABELS[value] }));

/**
 * Formdaki kutuları API'nin beklediği biçime çevirir. Aynı adlı kutular (çoklu seçim) ve işaretsiz onay kutuları
 * düz FormData ile doğru okunamaz; ek soruların tamamı burada, formdaki sorulara bakılarak okunur.
 * İstek, ekranda görünen form sürümünü taşır: sürüm bu arada değiştiyse API kaydetmez ve ekran yeni soruları gösterir.
 */
function readDraft(
  form: HTMLFormElement,
  questions: readonly FormFieldView[],
  formVersionId: string | null,
): Record<string, unknown> {
  const data = new FormData(form);
  const text = (name: string) => {
    const value = data.get(name);
    return typeof value === 'string' ? value : '';
  };
  const answers: Record<string, unknown> = {};
  for (const question of questions) {
    const name = `extraAnswers.${question.key}`;
    if (question.type === 'multi_select') answers[question.key] = data.getAll(name).map(String);
    else if (question.type === 'checkbox') answers[question.key] = data.getAll(name).at(-1) === 'true';
    else answers[question.key] = text(name);
  }
  return {
    category: text('category'),
    fullName: text('fullName'),
    phone: text('phone'),
    facultyId: text('facultyId'),
    departmentId: text('departmentId'),
    classYear: text('classYear'),
    studentNo: text('studentNo'),
    gpa: text('gpa'),
    githubUsername: text('githubUsername'),
    portfolioUrl: text('portfolioUrl'),
    technologies: text('technologies'),
    experience: text('experience'),
    motivation: text('motivation'),
    extraAnswers: answers,
    formVersionId,
    // Onay kutusunun önündeki gizli kutu boş değer taşır: işaretli değilse onay geri alınır.
    consentVersion: String(data.getAll('consentVersion').at(-1) ?? ''),
  };
}

function Section({
  id,
  title,
  children,
  hint,
}: {
  id: string;
  title: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className="grid gap-5 border-t border-line pt-8 first:border-t-0 first:pt-0"
    >
      <div>
        <h2 id={id} className="text-2xl font-bold">
          {title}
        </h2>
        {hint && <p className="mt-1 max-w-prose text-ink-soft">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/** Etkinliğe özel sorulardan biri; türüne göre kutu seçilir. Kutu adı "extraAnswers.<anahtar>" biçimindedir. */
function Question({ question, value, error }: { question: FormFieldView; value: unknown; error?: string }) {
  const name = `extraAnswers.${question.key}`;
  const label = question.required ? question.label : `${question.label} (isteğe bağlı)`;
  const hint = question.helpText || undefined;
  switch (question.type) {
    case 'long_text':
      return (
        <TextArea
          name={name}
          label={label}
          hint={hint}
          error={error}
          defaultValue={String(value ?? '')}
          rows={4}
        />
      );
    case 'select':
      return (
        <Select
          name={name}
          label={label}
          hint={hint}
          error={error}
          placeholder="Seç"
          defaultValue={typeof value === 'string' ? value : ''}
          options={question.options.map((option) => ({ value: option, label: option }))}
        />
      );
    case 'multi_select': {
      const chosen = Array.isArray(value) ? value : [];
      return (
        <fieldset className="grid gap-1 border-0 p-0">
          <legend className="font-semibold">{label}</legend>
          {hint && <p className="text-[0.9375rem] text-ink-soft">{hint}</p>}
          {question.options.map((option) => (
            <Checkbox
              key={option}
              name={name}
              value={option}
              label={option}
              defaultChecked={chosen.includes(option)}
            />
          ))}
          {error && (
            <p role="alert" className="text-[0.9375rem] font-medium text-danger">
              {error}
            </p>
          )}
        </fieldset>
      );
    }
    case 'checkbox':
      return (
        <ToggleField name={name} label={label} hint={hint} error={error} defaultChecked={value === true} />
      );
    case 'number':
      return (
        <Field
          name={name}
          label={label}
          hint={hint}
          error={error}
          inputMode="decimal"
          autoComplete="off"
          defaultValue={String(value ?? '')}
          className="sm:max-w-48"
        />
      );
    case 'url':
      return (
        <Field
          name={name}
          label={label}
          hint={hint ?? 'https:// ile başlayan bir bağlantı'}
          error={error}
          type="url"
          inputMode="url"
          autoComplete="off"
          defaultValue={String(value ?? '')}
        />
      );
    case 'short_text':
      return <Field name={name} label={label} hint={hint} error={error} defaultValue={String(value ?? '')} />;
  }
}

/** Sunucunun "ekrandaki form sürümü eski" cevabı: API hatayı "formVersionId" alanına yazar (409). */
const isStaleForm = (result: ApiResult<unknown>) =>
  !result.ok && result.error.fields.formVersionId !== undefined;

const STALE_FORM_MESSAGE =
  'Başvuru formundaki sorular güncellendi. Pencereyi kapatıp yeni soruları gözden geçir; diğer yazdıkların kaybolmadı.';

/**
 * Sorunun "kimliği": anahtar, tür, metin ve seçenekler. Sürüm değişince aynı kalan sorunun kutusu yerinde durur
 * (yazdığın kaybolmaz); değişen ya da yeni sorunun kutusu sıfırdan kurulur, eski yanıt yeni soruya yazılmış görünmez.
 */
const questionIdentity = (question: FormFieldView) =>
  [question.key, question.type, question.label, ...question.options].join('\u0001');

/**
 * Başvuru formu. "Taslağı kaydet" yazılanları kaydeder (eksik olsa da); "Başvuruyu gönder" önce kaydeder, sonra
 * onay penceresinden geçip gönderir. Gönderilmiş başvuruda düğme "Değişiklikleri kaydet" olur.
 * Tarayıcıdaki kontrol yalnızca kolaylıktır; geçerli olan API'nin kontrolüdür.
 */
export function ApplicationForm({ view }: { view: ApplicationView }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const app = view.application;
  const questions = view.form.fields;
  const path = `/applicant/events/${view.event.id}/application`;
  const isDraft = !app || view.status === 'draft';

  const [facultyId, setFacultyId] = useState(app?.facultyId ?? '');
  const [saved, setSaved] = useState(false);
  const [submitErrors, setSubmitErrors] = useState<Record<string, string>>({});
  const departments = view.faculties.find((faculty) => faculty.id === facultyId)?.departments ?? [];

  const { onSubmit, pending, error, fields } = useApiForm({
    schema: applicationDraftSchema,
    read: (form) => readDraft(form, questions, view.form.versionId),
    send: async (body) => {
      const result = await api(path, { method: 'PATCH', body });
      // Sürüm eskimişse sayfa yenilenir: yeni sorular gelir, formdaki diğer kutular olduğu yerde kalır.
      if (isStaleForm(result)) router.refresh();
      return result;
    },
    onSuccess: () => {
      setSaved(true);
      router.refresh();
    },
  });
  const errors = { ...submitErrors, ...fields };
  const formChanged = view.form.reviewNeeded || Boolean(error?.fields.formVersionId);

  /** Önce formu kaydeder, sonra gönderir. Hata dönerse onay penceresi açık kalır ve nedenini söyler. */
  async function saveAndSubmit(): Promise<ApiResult<unknown>> {
    const form = formRef.current;
    if (!form) return { ok: false, error: { code: 'INTERNAL', message: 'Form bulunamadı.', fields: {} } };
    // Önceki taslak kaydı sürerken gönderilmez: gecikmiş kayıt, gönderilmiş başvurudaki yeni değerin üzerine yazılırdı.
    if (pending) {
      return {
        ok: false,
        error: { code: 'CONFLICT', message: 'Taslak kaydediliyor. Bitince yeniden dene.', fields: {} },
      };
    }
    setSubmitErrors({});
    const parsed = applicationDraftSchema.safeParse(readDraft(form, questions, view.form.versionId));
    const problem = (fieldErrors: Record<string, string>): ApiResult<unknown> => {
      setSubmitErrors(fieldErrors);
      return {
        ok: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Bazı alanları düzeltmen gerekiyor. Pencereyi kapatıp işaretli alanlara bak.',
          fields: fieldErrors,
        },
      };
    };
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) fieldErrors[issue.path.join('.')] ??= issue.message;
      return problem(fieldErrors);
    }
    const staleResult = (): ApiResult<unknown> => {
      router.refresh();
      return { ok: false, error: { code: 'CONFLICT', message: STALE_FORM_MESSAGE, fields: {} } };
    };
    const draft = await api(path, { method: 'PATCH', body: parsed.data });
    if (isStaleForm(draft)) return staleResult();
    if (!draft.ok) return Object.keys(draft.error.fields).length > 0 ? problem(draft.error.fields) : draft;
    const sent = await api(`${path}/submit`, {
      method: 'POST',
      body: { formVersionId: view.form.versionId },
    });
    if (isStaleForm(sent)) return staleResult();
    if (!sent.ok && Object.keys(sent.error.fields).length > 0) return problem(sent.error.fields);
    return sent;
  }

  return (
    <div className="grid gap-10">
      <form
        ref={formRef}
        onSubmit={(event) => {
          setSaved(false);
          setSubmitErrors({});
          return onSubmit(event);
        }}
        onChange={() => setSaved(false)}
        // method="post": betik yüklenmeden gönderilirse bilgiler adres çubuğuna yazılmaz.
        method="post"
        noValidate
        className="grid gap-10"
      >
        {formChanged && (
          <Notice tone="danger">
            Etkinliğe özel sorular güncellendi. Soruları gözden geçirip yeniden kaydet; diğer yazdıkların
            kaybolmadı.
          </Notice>
        )}
        <Section id="kisisel" title="Kişisel bilgiler">
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              name="fullName"
              label="Ad soyad"
              autoComplete="name"
              defaultValue={app?.fullName ?? ''}
              error={errors.fullName}
            />
            <Field
              name="phone"
              label="Telefon"
              type="tel"
              autoComplete="tel"
              inputMode="tel"
              hint="Alan koduyla birlikte, örn. 0555 123 45 67"
              defaultValue={app?.phone ?? ''}
              error={errors.phone}
            />
            <Select
              name="category"
              label="Hangi kategoride başvuruyorsun?"
              placeholder="Seç"
              options={CATEGORY_OPTIONS}
              defaultValue={app?.category ?? ''}
              error={errors.category}
            />
          </div>
        </Section>

        <Section id="ogrenim" title="Öğrenim">
          <div className="grid gap-5 sm:grid-cols-2">
            <Select
              name="facultyId"
              label="Fakülte"
              placeholder="Seç"
              value={facultyId}
              onChange={(event) => setFacultyId(event.target.value)}
              options={view.faculties.map((faculty) => ({ value: faculty.id, label: faculty.name }))}
              error={errors.facultyId}
            />
            <Select
              // Fakülte değişince bölüm seçimi sıfırlanır: eski bölüm yeni fakülteye ait olmayabilir.
              key={facultyId}
              name="departmentId"
              label="Bölüm"
              placeholder={facultyId ? 'Seç' : 'Önce fakülteyi seç'}
              disabled={!facultyId}
              defaultValue={facultyId === app?.facultyId ? (app?.departmentId ?? '') : ''}
              options={departments.map((department) => ({ value: department.id, label: department.name }))}
              error={errors.departmentId}
            />
            <Select
              name="classYear"
              label="Sınıf"
              placeholder="Seç"
              options={CLASS_YEAR_OPTIONS}
              defaultValue={
                app?.classYear === null || app?.classYear === undefined ? '' : String(app.classYear)
              }
              error={errors.classYear}
            />
            <Field
              name="studentNo"
              label="Öğrenci numarası"
              autoComplete="off"
              inputMode="numeric"
              defaultValue={app?.studentNo ?? ''}
              error={errors.studentNo}
            />
            <Field
              name="gpa"
              label="Not ortalaması (4’lük sistem)"
              autoComplete="off"
              inputMode="decimal"
              hint="Örn. 2,85"
              defaultValue={
                app?.gpa === null || app?.gpa === undefined ? '' : String(app.gpa).replace('.', ',')
              }
              error={errors.gpa}
              className="sm:max-w-40"
            />
          </div>
        </Section>

        <Section
          id="deneyim"
          title="Deneyim"
          hint="Hepsi isteğe bağlı; ne kadarını yazarsan değerlendirme o kadar kolaylaşır."
        >
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              name="githubUsername"
              label="GitHub kullanıcı adın"
              autoComplete="off"
              autoCapitalize="none"
              hint="Profil bağlantısını yapıştırabilirsin."
              defaultValue={app?.githubUsername ?? ''}
              error={errors.githubUsername}
            />
            <Field
              name="portfolioUrl"
              label="Portfolyo bağlantın"
              type="url"
              inputMode="url"
              autoComplete="off"
              hint="https:// ile başlayan bir bağlantı"
              defaultValue={app?.portfolioUrl ?? ''}
              error={errors.portfolioUrl}
            />
          </div>
          <Field
            name="technologies"
            label="Bildiğin teknolojiler"
            autoComplete="off"
            hint="Virgülle ayır, örn. Unity, C#, Blender"
            defaultValue={app?.technologies.join(', ') ?? ''}
            error={errors.technologies}
          />
          <TextArea
            name="experience"
            label="Daha önce yaptığın projeler ve deneyimin"
            rows={5}
            defaultValue={app?.experience ?? ''}
            error={errors.experience}
          />
        </Section>

        <Section id="motivasyon" title="Motivasyon">
          <TextArea
            name="motivation"
            label="Bu etkinliğe neden katılmak istiyorsun?"
            rows={6}
            defaultValue={app?.motivation ?? ''}
            error={errors.motivation}
          />
        </Section>

        {questions.length > 0 && (
          <Section id="ek-sorular" title="Etkinliğe özel sorular">
            {questions.map((question) => (
              <Question
                key={questionIdentity(question)}
                question={question}
                value={app?.extraAnswers[question.key]}
                error={errors[`extraAnswers.${question.key}`]}
              />
            ))}
          </Section>
        )}

        <Section
          id="transkript-bolumu"
          title="Transkript"
          hint="Öğrenci olduğunu organizatörlerin görmesi için gerekli."
        >
          {/* Yükleme formun parçası değildir: kendi isteğiyle gider, yazdıkların kaybolmaz. */}
          <TranscriptUpload
            eventId={view.event.id}
            transcript={view.transcript}
            canUpload={view.can.uploadTranscript}
            error={errors.transcript}
          />
        </Section>

        <Section id="kvkk" title="Kişisel verilerin korunması">
          <p className="max-w-prose">{view.consent.text}</p>
          <div>
            {/* Boş değer: kutu işaretli değilse onay geri alınır (yoksa eksik alan "değişmedi" anlamına gelirdi). */}
            <input type="hidden" name="consentVersion" value="" />
            <Checkbox
              name="consentVersion"
              value={view.consent.version}
              defaultChecked={app?.consentVersion === view.consent.version}
              label="Aydınlatma metnini okudum, kişisel verilerimin yukarıdaki amaçla işlenmesini onaylıyorum."
              error={errors.consentVersion}
            />
          </div>
        </Section>

        {error && !error.fields.formVersionId && <Notice tone="danger">{error.message}</Notice>}
        {saved && <Notice tone="success">Kaydedildi.</Notice>}

        <div className="flex flex-wrap items-center gap-4">
          <Button
            type="submit"
            variant={isDraft ? 'quiet' : 'primary'}
            pending={pending}
            pendingLabel="Kaydediliyor"
          >
            {isDraft ? 'Taslağı kaydet' : 'Değişiklikleri kaydet'}
          </Button>
          {view.can.submit && (
            <ConfirmButton
              label="Başvuruyu gönder"
              title="Başvurun gönderilsin mi?"
              confirmLabel="Gönder"
              pendingLabel="Gönderiliyor"
              onConfirm={saveAndSubmit}
              onDone={() => router.refresh()}
              // Taslak kaydı sürerken gönderilmez (gecikmiş kayıt gönderilmiş başvurunun üzerine yazılırdı).
              disabled={!view.emailVerified || pending}
            >
              <p>
                Başvurunu son tarihe kadar güncelleyebilirsin, ama gönderdikten sonra taslağa geri dönemezsin.
                Transkriptin organizatörler tarafından kontrol edilecek.
              </p>
            </ConfirmButton>
          )}
        </div>
        {view.can.submit && !view.emailVerified && (
          <Notice tone="danger">
            E-posta adresin doğrulanmadığı için başvuru gönderemezsin. E-postana gelen giriş bağlantısıyla
            oturum aç.
          </Notice>
        )}
      </form>
    </div>
  );
}
