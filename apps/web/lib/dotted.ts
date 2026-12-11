/**
 * Formdaki "application.startsAt" gibi noktalı alan adlarını iç içe nesneye çevirir:
 * { application: { startsAt } }. İç içe şemalar (örn. aşama takvimi) bu sayede form verisini doğrudan doğrular.
 */
export function nestDotted(input: unknown): unknown {
  if (typeof input !== 'object' || input === null) return input;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    const parts = key.split('.');
    const last = parts.pop();
    if (!last) continue;
    let target = result;
    for (const part of parts) {
      const next = target[part];
      target =
        typeof next === 'object' && next !== null
          ? (next as Record<string, unknown>)
          : ((target[part] = {}) as Record<string, unknown>);
    }
    target[last] = value;
  }
  return result;
}
