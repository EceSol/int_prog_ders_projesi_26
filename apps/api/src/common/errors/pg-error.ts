interface PgErrorLike {
  code: string;
  constraint?: string;
  table?: string;
}

const isPgError = (error: unknown): error is PgErrorLike =>
  error instanceof Error &&
  'code' in error &&
  typeof error.code === 'string' &&
  /^[0-9A-Z]{5}$/.test(error.code);

/** Drizzle, veritabanı hatasını kendi hatasının içine (cause) sarar; asıl hatayı bulur. */
export function findPgError(error: unknown): PgErrorLike | undefined {
  for (let current = error; current instanceof Error; current = current.cause) {
    if (isPgError(current)) return current;
  }
  return undefined;
}

export const isUniqueViolation = (error: unknown, constraint?: string): boolean => {
  const pgError = findPgError(error);
  return pgError?.code === '23505' && (constraint === undefined || pgError.constraint === constraint);
};
