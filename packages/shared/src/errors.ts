/** API'nin döndürdüğü hata kodları. Arayüz metne değil koda göre davranır. */
export const ERROR_CODES = [
  'VALIDATION_FAILED',
  'UNAUTHENTICATED',
  'FORBIDDEN',
  'NOT_FOUND',
  'CONFLICT',
  'INVALID_STATE',
  'DEADLINE_PASSED',
  'QUOTA_FULL',
  'TOKEN_INVALID',
  'ORIGIN_REJECTED',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'FILE_REJECTED',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    /** Destek için iz kimliği; aynı kimlik sunucu logunda da bulunur. */
    requestId: string;
    /** Alan bazlı doğrulama hataları: { "email": ["Geçerli bir e-posta gir"] } */
    fields?: Record<string, string[]>;
  };
}
