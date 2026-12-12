import { createServer, type Server, type Socket } from 'node:net';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { safeFileName } from '../src/modules/files/file-rules.js';
import {
  ClamAvScanner,
  parseSignatureDate,
  ScanUnavailableError,
} from '../src/modules/files/file-scanner.js';

/** clamd gibi davranan sahte sunucu: INSTREAM parçalarını birleştirir, verilen cevabı döner. */
function fakeClamd(options: { version: string; verdict: (content: Buffer) => string }) {
  const received: Buffer[] = [];
  const server = createServer((socket: Socket) => {
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.toString('latin1').startsWith('zVERSION\0')) {
        socket.end(`${options.version}\0`);
        return;
      }
      if (!buffer.toString('latin1').startsWith('zINSTREAM\0')) return;
      let offset = 'zINSTREAM\0'.length;
      const parts: Buffer[] = [];
      while (offset + 4 <= buffer.length) {
        const size = buffer.readUInt32BE(offset);
        if (size === 0) {
          const content = Buffer.concat(parts);
          received.push(content);
          socket.end(`${options.verdict(content)}\0`);
          return;
        }
        if (offset + 4 + size > buffer.length) return;
        parts.push(buffer.subarray(offset + 4, offset + 4 + size));
        offset += 4 + size;
      }
    });
  });
  return { server, received };
}

let server: Server | undefined;
afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

async function scannerFor(fake: ReturnType<typeof fakeClamd>) {
  server = fake.server;
  await new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve));
  const { port } = fake.server.address() as { port: number };
  return new ClamAvScanner(
    loadEnv({
      DATABASE_URL: 'postgres://yok',
      AUTH_SECRET: 'x'.repeat(32),
      APP_URL: 'http://localhost:3000',
      CLAMAV_HOST: '127.0.0.1',
      CLAMAV_PORT: String(port),
    }),
  );
}

const fresh = () => {
  const now = new Date();
  const text = now.toUTCString(); // "Fri, 11 Dec 2026 01:02:03 GMT"
  const [, day, month, year, time] = /\w+, (\d+) (\w+) (\d+) ([\d:]+)/.exec(text)!;
  return `ClamAV 1.4.1/27482/Fri ${month} ${day!.padStart(2, ' ')} ${time} ${year}`;
};

describe('ClamAV istemcisi', () => {
  it('dosyayı parçalar halinde eksiksiz gönderir ve temiz cevabı okur', async () => {
    const fake = fakeClamd({ version: fresh(), verdict: () => 'stream: OK' });
    const scanner = await scannerFor(fake);
    const content = Buffer.alloc(200_000, 7);
    expect(
      await scanner.scan(() => Readable.from([content.subarray(0, 70_000), content.subarray(70_000)])),
    ).toEqual({
      infected: false,
    });
    expect(fake.received[0]?.equals(content)).toBe(true);
  });

  it('imza bulunan dosyayı zararlı sayar', async () => {
    const scanner = await scannerFor(
      fakeClamd({ version: fresh(), verdict: () => 'stream: Win.Test.EICAR_HDB-1 FOUND' }),
    );
    expect(await scanner.scan(() => Readable.from([Buffer.from('x')]))).toEqual({
      infected: true,
      signature: 'Win.Test.EICAR_HDB-1',
    });
  });

  it('imzalar 48 saatten eskiyse taramaz', async () => {
    const scanner = await scannerFor(
      fakeClamd({ version: 'ClamAV 1.4.1/27000/Mon Jan  5 09:24:01 2026', verdict: () => 'stream: OK' }),
    );
    await expect(scanner.scan(() => Readable.from([Buffer.from('x')]))).rejects.toThrow(ScanUnavailableError);
  });

  it('tarayıcıya ulaşılamazsa ya da cevap anlaşılmazsa taranmış saymaz', async () => {
    const scanner = await scannerFor(
      fakeClamd({ version: fresh(), verdict: () => 'INSTREAM size limit exceeded. ERROR' }),
    );
    await expect(scanner.scan(() => Readable.from([Buffer.from('x')]))).rejects.toThrow(ScanUnavailableError);
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
    await expect(scanner.scan(() => Readable.from([Buffer.from('x')]))).rejects.toThrow(ScanUnavailableError);
  });

  it('dosya okunamazsa hata taramanın sonucu olur, süreci düşürmez', async () => {
    const scanner = await scannerFor(fakeClamd({ version: fresh(), verdict: () => 'stream: OK' }));
    const { createReadStream } = await import('node:fs');
    await expect(scanner.scan(() => createReadStream('C:/yok/olmayan-dosya'))).rejects.toThrow(
      ScanUnavailableError,
    );
  });

  it('imzalar eskiyse dosya hiç açılmaz', async () => {
    const scanner = await scannerFor(
      fakeClamd({ version: 'ClamAV 1.4.1/27000/Mon Jan  5 09:24:01 2026', verdict: () => 'stream: OK' }),
    );
    let opened = false;
    await expect(
      scanner.scan(() => {
        opened = true;
        return Readable.from([Buffer.from('x')]);
      }),
    ).rejects.toThrow(ScanUnavailableError);
    expect(opened).toBe(false);
  });

  it('imza tarihini okur', () => {
    expect(parseSignatureDate('ClamAV 1.4.1/27482/Wed Dec  9 09:24:01 2026')?.toISOString()).toBe(
      '2026-12-09T09:24:01.000Z',
    );
    expect(parseSignatureDate('ClamAV 1.4.1')).toBeUndefined();
  });
});

describe('dosya adı temizliği', () => {
  it('yol, kontrol karakteri ve aşırı uzunluk ekrana taşınmaz', () => {
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('C:\\Windows\\system32\\x.pdf')).toBe('x.pdf');
    expect(safeFileName('a\u0000b\u202e<script>.pdf')).toBe('abscript.pdf');
    expect(safeFileName('Öğrenci Transkripti (2026).pdf')).toBe('Öğrenci Transkripti (2026).pdf');
    expect(safeFileName('...')).toBe('dosya');
    const long = safeFileName(`${'a'.repeat(300)}.pdf`);
    expect([long.length, long.endsWith('.pdf')]).toEqual([120, true]);
  });
});
