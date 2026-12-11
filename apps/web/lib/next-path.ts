/**
 * Girişten sonra dönülecek adres. Yalnızca bu sitedeki bir yol kabul edilir: "//başka.site" ya da tam adres
 * verilirse yok sayılır (açık yönlendirme açığı olmasın).
 */
export function safeNextPath(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 200) return undefined;
  return /^\/(?![/\\])[A-Za-z0-9\-._~/%?=&]*$/.test(value) ? value : undefined;
}
