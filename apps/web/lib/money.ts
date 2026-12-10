/** Para kuruş olarak, tam sayı tutulur. Yalnızca ekrana yazarken liraya çevrilir; hesap hep kuruşla yapılır. */
const TRY = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });

export const formatKurus = (kurus: number) => TRY.format(kurus / 100);

/** Forma geri konan değer: "1500" ya da "1500,50" (şema bu biçimi kuruşa çevirir). */
export function kurusToInput(kurus: number | null | undefined): string {
  if (kurus === null || kurus === undefined) return '';
  const lira = Math.floor(kurus / 100);
  const rest = kurus % 100;
  return rest === 0 ? String(lira) : `${lira},${String(rest).padStart(2, '0')}`;
}
