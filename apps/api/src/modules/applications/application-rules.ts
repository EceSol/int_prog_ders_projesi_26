import {
  APPLICANT_EDITABLE_STATUSES,
  type ApplicationStatus,
  CONSENT,
  type FormFieldType,
  httpsUrlSchema,
  REQUIRED_APPLICATION_FIELDS,
} from '@gamejam/shared';
import { and, eq, sql } from 'drizzle-orm';
import { AppError, invalidState } from '../../common/errors/app-error.js';
import { databaseNow, formatIstanbul } from '../../common/time.js';
import type { DbOrTx } from '../../db/client.js';
import { eventStages } from '../../db/schema/index.js';

/** Başvuru aşamasının tarihleri ve veritabanının şimdiki zamanı. */
export interface ApplicationWindow {
  startsAt: Date | null;
  endsAt: Date | null;
  now: Date;
}

/**
 * Başvuru aşaması satırını okur. lock verilirse satır PAYLAŞIMLI kilitlenir (FOR SHARE): aynı anda organizatör
 * tarihleri değiştiriyorsa (EventScheduleService.updateStages aynı satırı FOR UPDATE ile kilitler) gönderim ya eski
 * ya yeni tarihe göre karara bağlanır. Paylaşımlı kilit adayları birbirine kilitlemez: yüzlerce aday son dakikada
 * aynı anda gönderse de tek satırda sıraya girmezler, yalnızca tarih değişikliği onları bekler.
 * Saat, kilit alındıktan SONRA veritabanından okunur; kilit beklerken geçen süre de hesaba girer.
 */
export async function readApplicationWindow(
  db: DbOrTx,
  eventId: string,
  options: { lock: boolean },
): Promise<ApplicationWindow> {
  const query = db
    .select({ startsAt: eventStages.startsAt, endsAt: eventStages.endsAt })
    .from(eventStages)
    .where(and(eq(eventStages.eventId, eventId), eq(eventStages.stage, 'application')));
  const [stage] = await (options.lock ? query.for('share') : query);
  return { startsAt: stage?.startsAt ?? null, endsAt: stage?.endsAt ?? null, now: await databaseNow(db) };
}

/** Başvuru o anda kabul ediliyor mu? Değilse nedenini anlatan hata fırlatır. `at` verilmezse veritabanı saati. */
export function assertWindowOpen(window: ApplicationWindow, at: Date = window.now) {
  const problem = windowProblem(window, at);
  if (problem) throw problem;
}

export function windowProblem(window: ApplicationWindow, at: Date = window.now): AppError | undefined {
  if (!window.startsAt || !window.endsAt) return invalidState('Başvuru takvimi henüz girilmedi.');
  if (at < window.startsAt) {
    return invalidState(`Başvurular ${formatIstanbul(window.startsAt)} tarihinde açılıyor.`);
  }
  if (at > window.endsAt) {
    return new AppError(
      'DEADLINE_PASSED',
      `Başvuru süresi ${formatIstanbul(window.endsAt)} tarihinde bitti.`,
    );
  }
  return undefined;
}

export type WindowState = 'unset' | 'not_open' | 'open' | 'closed';

export function windowState(window: ApplicationWindow): WindowState {
  if (!window.startsAt || !window.endsAt) return 'unset';
  if (window.now < window.startsAt) return 'not_open';
  return window.now > window.endsAt ? 'closed' : 'open';
}

/**
 * Etkinliğin e-posta alan adı kuralı: liste BOŞSA kısıtlama yoktur (ayarlar ekranı da böyle söyler, yeni etkinliklerin
 * varsayılanı boş listedir). Doluysa adresin alan adı listede olmalıdır. Tek kural: bağlantı isteği, etkinlik listesi
 * ve yazma uçları hep bunu kullanır.
 */
export const emailAllowed = (domains: readonly string[], email: string) =>
  domains.length === 0 || domains.includes(email.slice(email.lastIndexOf('@') + 1).toLowerCase());

export const isEditableByApplicant = (status: ApplicationStatus) =>
  (APPLICANT_EDITABLE_STATUSES as readonly ApplicationStatus[]).includes(status);

export const LOCKED_MESSAGE =
  'Başvurun değerlendirmeye alındığı ya da sonuçlandığı için artık değiştirilemez.';

// ---------------------------------------------------------------------------------------------
// Etkinliğe özel ek soruların yanıtları
// ---------------------------------------------------------------------------------------------

export interface FormFieldRow {
  key: string;
  label: string;
  helpText: string;
  type: FormFieldType;
  required: boolean;
  options: string[];
  position: number;
}

const MAX_SHORT = 300;
const MAX_LONG = 3000;

type Parsed = { ok: true; value: unknown } | { ok: false; message: string } | { ok: 'empty' };

function parseAnswer(field: FormFieldRow, raw: unknown): Parsed {
  const empty = { ok: 'empty' } as const;
  switch (field.type) {
    case 'short_text':
    case 'long_text': {
      if (raw === undefined || raw === null) return empty;
      if (typeof raw !== 'string') return { ok: false, message: 'Yazı olarak yanıtla' };
      const text = raw.trim();
      if (text === '') return empty;
      const max = field.type === 'short_text' ? MAX_SHORT : MAX_LONG;
      return text.length > max
        ? { ok: false, message: `En fazla ${max} karakter yaz` }
        : { ok: true, value: text };
    }
    case 'number': {
      if (raw === undefined || raw === null) return empty;
      // Boşluktan ibaret yanıt "yok" demektir: Number("") 0 verir, kesilmeden sayıya çevrilirse sıfır kaydedilirdi.
      if (typeof raw === 'string' && raw.trim() === '') return empty;
      const value = typeof raw === 'string' ? Number(raw.trim().replace(',', '.')) : raw;
      if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 1e12) {
        return { ok: false, message: 'Bir sayı yaz' };
      }
      return { ok: true, value };
    }
    case 'select': {
      if (raw === undefined || raw === null || raw === '') return empty;
      return typeof raw === 'string' && field.options.includes(raw)
        ? { ok: true, value: raw }
        : { ok: false, message: 'Listeden bir seçenek seç' };
    }
    case 'multi_select': {
      if (raw === undefined || raw === null) return empty;
      if (!Array.isArray(raw)) return { ok: false, message: 'Listeden seçenek seç' };
      if (raw.length === 0) return empty;
      const valid = raw.every((item) => typeof item === 'string' && field.options.includes(item));
      if (!valid) return { ok: false, message: 'Listeden seçenek seç' };
      return { ok: true, value: [...new Set(raw as string[])] };
    }
    case 'checkbox': {
      if (raw === undefined || raw === null) return empty;
      return typeof raw === 'boolean'
        ? { ok: true, value: raw }
        : { ok: false, message: 'Evet ya da hayır seç' };
    }
    case 'url': {
      if (raw === undefined || raw === null || raw === '') return empty;
      const url = typeof raw === 'string' ? httpsUrlSchema.safeParse(raw.trim()) : undefined;
      return url?.success
        ? { ok: true, value: url.data }
        : { ok: false, message: 'https:// ile başlayan bir bağlantı yaz' };
    }
  }
}

/**
 * Yanıtları form sürümüne göre denetler. Formda olmayan anahtar sessizce atılır (sürüm değişmiş olabilir).
 * draft: zorunluluk aranmaz, biçim yine denetlenir · submit: zorunlu sorular yanıtlanmış olmalı.
 * Hata anahtarları arayüzdeki kutu adıyla aynıdır: "extraAnswers.<anahtar>".
 */
export function checkAnswers(
  fields: readonly FormFieldRow[],
  answers: Record<string, unknown>,
  mode: 'draft' | 'submit',
): { values: Record<string, unknown>; problems: Record<string, string[]> } {
  const values: Record<string, unknown> = {};
  const problems: Record<string, string[]> = {};
  for (const field of fields) {
    const name = `extraAnswers.${field.key}`;
    const raw = Object.hasOwn(answers, field.key) ? answers[field.key] : undefined;
    const parsed = parseAnswer(field, raw);
    if (parsed.ok === false) {
      problems[name] = [parsed.message];
    } else if (parsed.ok === true) {
      // İşaretsiz onay kutusu "yanıt yok" sayılır: zorunluysa gönderimde işaretlenmiş olmak zorunda.
      if (field.type === 'checkbox' && parsed.value === false && field.required && mode === 'submit') {
        problems[name] = ['Devam etmek için işaretle'];
      } else {
        values[field.key] = parsed.value;
      }
    } else if (field.required && mode === 'submit') {
      problems[name] = ['Bu soruyu yanıtla'];
    }
  }
  return { values, problems };
}

/** İki sürümde "aynı soru" demek: anahtar, tür, metin ve seçenekler aynı. Zorunluluk ve açıklama anlamı değiştirmez. */
const sameQuestion = (a: FormFieldRow, b: FormFieldRow) =>
  a.type === b.type &&
  a.label === b.label &&
  a.options.length === b.options.length &&
  a.options.every((option, index) => option === b.options[index]);

/**
 * Taslağın başka bir form sürümüne geçişi: yalnızca iki sürümde de AYNI olan sorunun yanıtı taşınır. Silinen sorunun
 * yanıtı gider; aynı anahtarı başka bir soru için kullanan sürümde eski yanıt yeni soruya yazılmış olmaz.
 */
export function carryOverAnswers(
  answers: Record<string, unknown>,
  from: readonly FormFieldRow[],
  to: readonly FormFieldRow[],
): Record<string, unknown> {
  const carried: Record<string, unknown> = {};
  for (const field of to) {
    const before = from.find((item) => item.key === field.key);
    if (before && sameQuestion(before, field) && Object.hasOwn(answers, field.key)) {
      carried[field.key] = answers[field.key];
    }
  }
  return carried;
}

// ---------------------------------------------------------------------------------------------
// Gönderime hazır mı?
// ---------------------------------------------------------------------------------------------

export interface CompletenessInput {
  application: {
    category: string | null;
    fullName: string | null;
    studentNo: string | null;
    phone: string | null;
    facultyId: string | null;
    departmentId: string | null;
    classYear: number | null;
    gpa: number | null;
    transcriptFileId: string | null;
    consentVersion: string | null;
    consentAt: Date | null;
    extraAnswers: Record<string, unknown>;
  };
  /** Transkript dosyasının kaydı; zararlı bulunmuşsa (silinmişse) gönderilemez. */
  transcript: { status: string; deletedAt: Date | null } | undefined;
  form: readonly FormFieldRow[];
}

/** Gönderilmiş bir başvuruda bulunması gereken her şey. Boş dönerse başvuru eksiksizdir. */
export function completenessProblems({
  application,
  transcript,
  form,
}: CompletenessInput): Record<string, string[]> {
  const problems: Record<string, string[]> = {};
  for (const key of REQUIRED_APPLICATION_FIELDS) {
    if (application[key] === null || application[key] === undefined) problems[key] = ['Bu alanı doldur'];
  }
  if (!application.transcriptFileId) {
    problems.transcript = ['Transkriptini yükle'];
  } else if (!transcript || transcript.status === 'rejected' || transcript.deletedAt) {
    problems.transcript = ['Yüklediğin transkript güvenlik taramasından geçemedi. Başka bir dosya yükle'];
  }
  if (application.consentVersion !== CONSENT.version || !application.consentAt) {
    problems.consentVersion = ['Devam etmek için aydınlatma metnini onaylamalısın'];
  }
  Object.assign(problems, checkAnswers(form, application.extraAnswers, 'submit').problems);
  return problems;
}

export const VALIDATION_MESSAGE = 'Bazı alanları düzeltmen gerekiyor.';

/** Alan bazlı doğrulama hatası: arayüz her mesajı kendi kutusunun altında gösterir. */
export const invalidFields = (fields: Record<string, string[]>) =>
  new AppError('VALIDATION_FAILED', VALIDATION_MESSAGE, fields);

/**
 * Organizatörün transkriptle karşılaştırarak onayladığı bilgiler. Bunlardan biri (ya da transkript) değişirse
 * onay düşer: doğrulanmış bir başvuruda öğrenci numarası ya da ad sonradan başkasınınkiyle değiştirilemez.
 */
export const VERIFIED_FIELDS = [
  'fullName',
  'studentNo',
  'facultyId',
  'departmentId',
  'classYear',
  'gpa',
] as const;

/** Zaman damgası için SQL ifadesi: değerler uygulamanın değil veritabanının saatini kullanır. */
export const dbNow = sql`now()`;
