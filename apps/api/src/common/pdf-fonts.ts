import { createRequire } from 'node:module';

const resolve = createRequire(import.meta.url).resolve;
export const pdfFont = resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
export const pdfBoldFont = resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');
