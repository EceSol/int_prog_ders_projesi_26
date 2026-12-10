import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { SmtpTransport } from '../src/modules/mail/mail.transport.js';

type Reply = string | 'kopar';
let server: Server | undefined;
afterEach(() => server?.close());

/** Elle yönetilen SMTP sunucusu: hangi adımda ne cevap vereceğini test belirler. */
async function smtp(replies: { greeting?: Reply; rcpt?: Reply; data?: Reply; content?: Reply } = {}) {
  const received: string[] = [];
  const listening = createServer((socket: Socket) => {
    const reply = (value: Reply) => (value === 'kopar' ? socket.destroy() : socket.write(`${value}\r\n`));
    let buffer = '';
    let inContent = false;
    socket.on('error', () => undefined);
    reply(replies.greeting ?? '220 test');
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      for (;;) {
        const separator = inContent ? '\r\n.\r\n' : '\r\n';
        const end = buffer.indexOf(separator);
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + separator.length);
        if (inContent) {
          inContent = false;
          received.push(line);
          reply(replies.content ?? '250 alindi');
        } else if (line.startsWith('RCPT')) reply(replies.rcpt ?? '250 ok');
        else if (line === 'DATA') {
          inContent = true;
          reply(replies.data ?? '354 devam');
        } else reply('250 ok');
      }
    });
  });
  server = listening;
  await new Promise<void>((resolve) => listening.listen(0, '127.0.0.1', resolve));
  return { received, port: (listening.address() as AddressInfo).port };
}

function send(port: number) {
  const env = loadEnv({
    NODE_ENV: 'test',
    APP_URL: 'http://localhost:3000',
    DATABASE_URL: 'postgres://kullanilmiyor',
    AUTH_SECRET: 'x'.repeat(32),
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(port),
  });
  const mail = { to: 'kisi@ornek.test', subject: 'Şifre', text: 'Merhaba', messageId: '<1@ornek.test>' };
  return new SmtpTransport(env).send(mail);
}

describe('SMTP hatalarının sınıflandırılması', () => {
  it('e-postayı gönderir', async () => {
    const { port, received } = await smtp();
    await send(port);
    expect(received).toHaveLength(1);
    expect(received[0]).toContain('Message-ID: <1@ornek.test>');
  });

  it('içerik gönderilmeden kopan bağlantı yeniden denenir', async () => {
    const { port } = await smtp({ greeting: 'kopar' });
    await expect(send(port)).rejects.toMatchObject({ kind: 'temporary' });
    server?.close();
    await expect(send(port)).rejects.toMatchObject({ kind: 'temporary' });
  });

  it('alıcı ya da DATA komutu sırasında kopan bağlantı da yeniden denenir', async () => {
    for (const replies of [{ rcpt: 'kopar' }, { data: 'kopar' }]) {
      const { port, received } = await smtp(replies);
      await expect(send(port)).rejects.toMatchObject({ kind: 'temporary' });
      expect(received).toEqual([]);
      server?.close();
    }
  });

  it('içerik gittikten sonra cevapsız kopan bağlantı belirsizdir', async () => {
    const { port, received } = await smtp({ content: 'kopar' });
    await expect(send(port)).rejects.toMatchObject({ kind: 'uncertain' });
    expect(received).toHaveLength(1);
  });

  it('sunucunun reddi: 5xx kalıcı, 4xx geçici; adres hata metnine yazılmaz', async () => {
    const permanent = await smtp({ rcpt: '550 kisi@ornek.test yok' });
    const error = await send(permanent.port).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ kind: 'permanent' });
    expect(String(error)).not.toContain('kisi@ornek.test');
    server?.close();
    const temporary = await smtp({ content: '451 sonra dene' });
    await expect(send(temporary.port)).rejects.toMatchObject({ kind: 'temporary' });
  });
});
