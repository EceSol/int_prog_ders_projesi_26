const same = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date
    ? a.getTime() === b.getTime()
    : JSON.stringify(a) === JSON.stringify(b);

/** Denetim kaydına uzun metin girmez: yalnızca başı yazılır. */
const clip = (value: unknown) =>
  typeof value === 'string' && value.length > 200 ? `${value.slice(0, 200)}…` : value;

/**
 * Gelen değişiklik ile mevcut kaydı karşılaştırır; yalnızca gerçekten değişen alanları döndürür.
 * Denetim kaydına eski ve yeni değerler birlikte yazılır.
 */
export function diffFields<Patch extends object>(current: object, patch: Patch) {
  const existing = current as Record<string, unknown>;
  const changed: Partial<Patch> = {};
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch) as [keyof Patch & string, unknown][]) {
    if (value === undefined || same(existing[key], value)) continue;
    changed[key] = value as Patch[keyof Patch & string];
    before[key] = clip(existing[key]);
    after[key] = clip(value);
  }
  return { changed, before, after, isEmpty: Object.keys(changed).length === 0 };
}
