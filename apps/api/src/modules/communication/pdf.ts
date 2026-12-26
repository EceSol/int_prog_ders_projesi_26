import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import { formatIstanbul } from '../../common/time.js';

const resolve = createRequire(import.meta.url).resolve;
const normal = resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
const bold = resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');
interface DocumentData {
  title: string;
  holderName: string;
  eventName: string;
  body: string;
  serialNo: string;
  issuedAt: Date;
  category: string | null;
  rank: number | null;
}

/** Tek sayfalık belge. Aynı şablon sürümünden üretilir, herkese açık depolamaya yazılmaz. */
export function certificatePdf(data: DocumentData, origin: string) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: data.title } });
  const width = doc.page.width;
  const height = doc.page.height;
  doc.rect(0, 0, width, height).fill('#f7fafb');
  doc
    .rect(17, 17, width - 34, height - 34)
    .lineWidth(2)
    .stroke('#0b1637');
  doc
    .rect(25, 25, width - 50, height - 50)
    .lineWidth(1)
    .stroke('#007a75');
  for (const x of [39, width - 59])
    for (const y of [39, height - 59]) {
      doc.rect(x, y, 20, 20).fill('#007a75');
      doc.rect(x + 6, y + 6, 8, 8).fill('#f7fafb');
    }
  function line(value: string, top: number, space: number, size: number, strong = false, color = '#0b1637') {
    const text = value.replace(/\s+/g, ' ').trim();
    const options = { width: width - 146, align: 'center' as const };
    doc
      .font(strong ? bold : normal)
      .fillColor(color)
      .fontSize(size);
    while (doc.heightOfString(text, options) > space && size > 6) doc.fontSize(--size);
    doc.text(text, 73, top + (space - doc.heightOfString(text, options)) / 2, options);
  }
  line(data.eventName, 40, 50, 17, true, '#00655f');
  line(data.title, 99, 76, 31, true);
  doc.rect(width / 2 - 30, 186, 60, 4).fill('#de7d18');
  line(data.holderName, 204, 76, 28, true, '#00655f');
  line(data.body, 289, 109, 16);
  if (data.category) line(`${data.category} · ${data.rank}. sıra`, 404, 34, 15, true);
  doc
    .moveTo(110, 458)
    .lineTo(width - 110, 458)
    .lineWidth(1)
    .stroke('#a0b5ba');
  line(`${formatIstanbul(data.issuedAt)}   •   Belge no  ${data.serialNo}`, 470, 24, 11);
  const url = origin + '/belge/' + data.serialNo;
  line(url, 498, 34, 11, true, '#00655f');
  doc.link(73, 498, width - 146, 34, url);
  doc.end();
  return doc;
}
