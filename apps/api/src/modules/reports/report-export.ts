import { CATEGORY_LABELS, eventReportSections, formatReportMetric, type EventReport } from '@gamejam/shared';
import PDFDocument from 'pdfkit';
import { toCsv, type CsvCell } from '../../common/csv.js';
import { pdfBoldFont, pdfFont } from '../../common/pdf-fonts.js';
import { formatIstanbul } from '../../common/time.js';

const filterValues = (report: EventReport) =>
  [
    report.filters.category ? CATEGORY_LABELS[report.filters.category] : 'Tümü',
    report.filters.faculty ?? 'Tümü',
  ] as const;

export function reportCsv(report: EventReport) {
  const [category, faculty] = filterValues(report);
  const rows: CsvCell[][] = [
    ['Etkinlik', report.event.name],
    ['Yıl', report.event.year],
    ['Üretim zamanı', formatIstanbul(new Date(report.generatedAt))],
    ['Başvuru kategori süzgeci', category],
    ['Başvuru fakülte süzgeci', faculty],
    [],
    ['Bölüm', 'Dağılım', 'Gösterge', 'Değer', 'Birim'],
  ];
  for (const section of eventReportSections(report)) {
    for (const metric of section.metrics) {
      const unit = { count: 'adet', hours: 'saat', percent: '%', lira: 'TL' }[metric.unit ?? 'count'];
      const value =
        metric.value === null
          ? null
          : metric.unit === 'lira'
            ? metric.value / 100
            : Number(metric.value.toFixed(2));
      rows.push([section.title, null, metric.label, value, unit]);
    }
    for (const distribution of section.distributions ?? []) {
      for (const row of distribution.rows)
        rows.push([section.title, distribution.title, row.label, row.count, 'adet']);
    }
    if (section.note) rows.push([section.title, null, section.note]);
  }
  return toCsv(rows);
}

export function reportPdf(report: EventReport) {
  const doc = new PDFDocument({ size: 'A4', info: { Title: report.event.name + ' · Etkinlik raporu' } });
  const [category, faculty] = filterValues(report);
  doc.font(pdfBoldFont).fontSize(21).text('Etkinlik raporu');
  doc.font(pdfFont).fontSize(12).text(`${report.event.name} (${report.event.year})`);
  doc.fontSize(10).text(`Üretim zamanı: ${formatIstanbul(new Date(report.generatedAt))}`);
  doc.text(`Başvuru süzgeçleri: Kategori · ${category} / Fakülte · ${faculty}`);
  for (const section of eventReportSections(report)) {
    doc.moveDown().font(pdfBoldFont).fontSize(13).text(section.title);
    doc.font(pdfFont).fontSize(10);
    for (const metric of section.metrics) doc.text(`${metric.label}: ${formatReportMetric(metric)}`);
    for (const distribution of section.distributions ?? []) {
      if (!distribution.rows.length) continue;
      doc.moveDown(0.4).font(pdfBoldFont).text(distribution.title).font(pdfFont);
      for (const row of distribution.rows) doc.text(`${row.label}: ${row.count}`);
    }
    if (section.note) doc.text(section.note);
  }
  doc.end();
  return doc;
}
