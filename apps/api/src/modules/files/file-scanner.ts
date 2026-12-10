import { Inject, Injectable } from '@nestjs/common';
import { connect, type Socket } from 'node:net';
import type { Readable } from 'node:stream';
import { ENV, type Env } from '../../config/env.js';

export type ScanResult = { infected: false } | { infected: true; signature: string };

/** Tarama yapılamadı (tarayıcı kapalı, imzalar eski, zaman aşımı). Dosya karantinada kalır, iş yeniden denenir. */
export class ScanUnavailableError extends Error {}

export abstract class FileScanner {
  abstract scan(content: Readable): Promise<ScanResult>;
}

const TIMEOUT_MS = 60_000;
const CHUNK = 64 * 1024;

/**
 * ClamAV'ın clamd sunucusuyla INSTREAM protokolü: dosya parçalar halinde, her parçanın önünde 4 baytlık
 * uzunlukla gönderilir; 0 uzunluk bitişi bildirir. Cevap "stream: OK" ya da "stream: <imza> FOUND".
 */
@Injectable()
export class ClamAvScanner extends FileScanner {
  constructor(@Inject(ENV) private readonly env: Env) {
    super();
  }

  async scan(content: Readable): Promise<ScanResult> {
    await this.checkSignatures();
    const reply = await this.exchange(async (socket) => {
      socket.write('zINSTREAM\0');
      for await (const chunk of content) {
        const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
        for (let offset = 0; offset < data.length; offset += CHUNK) {
          const part = data.subarray(offset, offset + CHUNK);
          const size = Buffer.alloc(4);
          size.writeUInt32BE(part.length);
          if (!socket.write(Buffer.concat([size, part]))) await once(socket, 'drain');
        }
      }
      socket.write(Buffer.alloc(4));
    });
    return parseScanReply(reply);
  }

  /** İmzalar eskiyse "temiz" demek yanıltıcı olur: yeni zararlıları tanımıyor olabilir. */
  private async checkSignatures() {
    const reply = await this.exchange(async (socket) => {
      socket.write('zVERSION\0');
    });
    const builtAt = parseSignatureDate(reply);
    const maxAge = this.env.CLAMAV_MAX_SIGNATURE_AGE_HOURS * 60 * 60 * 1000;
    if (!builtAt || Date.now() - builtAt.getTime() > maxAge) {
      throw new ScanUnavailableError('Virüs imzaları güncel değil');
    }
  }

  private exchange(send: (socket: Socket) => Promise<void>): Promise<string> {
    return new Promise((resolve, reject) => {
      const socket = connect({ host: this.env.CLAMAV_HOST, port: this.env.CLAMAV_PORT });
      const chunks: Buffer[] = [];
      const fail = (error: Error) => {
        socket.destroy();
        reject(error instanceof ScanUnavailableError ? error : new ScanUnavailableError(error.message));
      };
      socket.setTimeout(TIMEOUT_MS, () => fail(new ScanUnavailableError('Tarayıcı zaman aşımına uğradı')));
      socket.on('error', fail);
      socket.on('data', (chunk: Buffer) => chunks.push(chunk));
      socket.on('end', () => {
        socket.destroy();
        resolve(Buffer.concat(chunks).toString('utf8').replace(/\0+$/, '').trim());
      });
      socket.once('connect', () => {
        send(socket).catch(fail);
      });
    });
  }
}

export function parseScanReply(reply: string): ScanResult {
  if (/^stream: OK$/.test(reply)) return { infected: false };
  const found = /^stream: (.+) FOUND$/.exec(reply);
  if (found?.[1]) return { infected: true, signature: found[1].slice(0, 200) };
  throw new ScanUnavailableError(`Tarayıcı cevabı anlaşılamadı: ${reply.slice(0, 100)}`);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "ClamAV 1.4.1/27482/Wed Dec  9 09:24:01 2026" → imzaların derlendiği an (UTC kabul edilir). */
export function parseSignatureDate(reply: string): Date | undefined {
  const match = /\/(?:\w{3}) (\w{3}) +(\d{1,2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/.exec(reply);
  if (!match) return undefined;
  const [, month, day, hour, minute, second, year] = match;
  const monthIndex = MONTHS.indexOf(month!);
  if (monthIndex < 0) return undefined;
  return new Date(
    Date.UTC(Number(year), monthIndex, Number(day), Number(hour), Number(minute), Number(second)),
  );
}

function once(socket: Socket, event: 'drain') {
  return new Promise<void>((resolve, reject) => {
    socket.once(event, resolve);
    socket.once('error', reject);
  });
}
