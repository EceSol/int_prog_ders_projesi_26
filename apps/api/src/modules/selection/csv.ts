/** Excel'de Türkçe karakterlerin düzgün açılması için dosyanın başına konan işaret (UTF-8 BOM). */
const BOM = '\uFEFF';

export type CsvCell = string | number | null;

/**
 * Hücre değeri `= + - @` ya da sekme / satır başı ile başlıyorsa Excel ve benzerleri onu formül sayar
 * (CSV formül enjeksiyonu). Başa `'` konunca düz metne döner. Sayıları biz üretiriz, bu yüzden yalnızca metne uygulanır.
 */
export function neutralizeFormula(text: string): string {
  return /^[\t\r]|^\s*[=+\-@]/.test(text) ? `'${text}` : text;
}

export function csvCell(value: CsvCell): string {
  if (value === null) return '';
  // Türkçe Excel ondalık ayırıcıyı virgül bekler.
  const text = typeof value === 'number' ? String(value).replace('.', ',') : neutralizeFormula(value);
  return /[;"\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** Ayraç `;`, satır sonu CRLF. */
export function toCsv(rows: readonly (readonly CsvCell[])[]): string {
  return BOM + rows.map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
