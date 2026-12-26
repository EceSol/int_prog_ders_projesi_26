/** Excel'de Türkçe karakterlerin düzgün açılması için dosyanın başına konan işaret (UTF-8 BOM). */
const BOM = '\uFEFF';

export type CsvCell = string | number | null;

/**
 * Hücre değeri `= + - @` ya da sekme / satır başı ile başlıyorsa Excel ve benzerleri onu formül sayar
 * (CSV formül enjeksiyonu). Başa `'` konunca düz metne döner. Sayıları biz üretiriz, bu yüzden yalnızca metne uygulanır.
 */
export function neutralizeFormula(text: string): string {
  return /^[\t\r\n]|^\s*[=+\-@]/.test(text) ? `'${text}` : text;
}

export function textCell(value: string, alwaysQuote = true): string {
  const safe = neutralizeFormula(value);
  return alwaysQuote || /[;"\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function csvCell(value: CsvCell): string {
  if (value === null) return '';
  // Türkçe Excel ondalık ayırıcıyı virgül bekler.
  return typeof value === 'number' ? String(value).replace('.', ',') : textCell(value, false);
}

/** Ayraç `;`, satır sonu CRLF. */
export function toCsv(rows: readonly (readonly CsvCell[])[]): string {
  return csvDocument(rows.map((row) => row.map(csvCell).join(';')));
}

export function csvDocument(lines: readonly string[]): string {
  return BOM + lines.join('\r\n') + '\r\n';
}
