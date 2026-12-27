import type { EventRole, UserStatus } from '@gamejam/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Readable } from 'node:stream';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { Client } from 'pg';
import 'reflect-metadata';
import { inject } from 'vitest';
import { AppModule } from '../../src/app.module.js';
import { setupApp } from '../../src/app.setup.js';
import { loadEnv } from '../../src/config/env.js';
import { DB, type Db } from '../../src/db/client.js';
import { accounts, eventRoles, events, eventSettings, users } from '../../src/db/schema/index.js';
import { hashPassword } from '../../src/modules/auth/password.js';
import { FileScanner, type ScanResult } from '../../src/modules/files/file-scanner.js';
import { MailTransport, type OutgoingMail } from '../../src/modules/mail/mail.transport.js';
import { TEMPLATE_DATABASE } from './postgres.js';

export const PASSWORD = 'dogru-parola-123';
let passwordHash: Promise<string> | undefined;

/** Gerçek SMTP yerine: gönderilenleri biriktirir, istenirse hata verir. */
export class FakeMailTransport extends MailTransport {
  sent: OutgoingMail[] = [];
  failure: Error | undefined;

  override async send(mail: OutgoingMail) {
    if (this.failure) throw this.failure;
    this.sent.push(mail);
  }
}

/**
 * Sahte virüs tarayıcı. Gerçek EICAR dizisi bilerek kullanılmaz: bilgisayardaki antivirüs test dosyasını
 * ya da yüklenen dosyayı silip testi bozar. Bu işareti taşıyan içerik "zararlı" sayılır.
 */
export const MALWARE_MARKER = 'GAMEJAM-ZARARLI-TEST-ICERIGI';

export class FakeScanner extends FileScanner {
  failure: Error | undefined;

  override async scan(open: () => Readable): Promise<ScanResult> {
    if (this.failure) throw this.failure;
    const chunks: Buffer[] = [];
    for await (const chunk of open()) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).includes(MALWARE_MARKER)
      ? { infected: true, signature: 'Gamejam.Test.Isaret' }
      : { infected: false };
  }
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

export async function createTestApp(overrides: Record<string, string> = {}) {
  const env = loadEnv({
    NODE_ENV: 'test',
    APP_URL: 'http://localhost:3000',
    AUTH_SECRET: 'yalnizca-testlerde-kullanilan-uzun-deger',
    LOG_LEVEL: 'silent',
    DATABASE_URL: await createDatabase(),
    STORAGE_DIR: await mkdtemp(path.join(tmpdir(), 'gamejam-dosya-')),
    ...overrides,
  });
  const mail = new FakeMailTransport();
  const scanner = new FakeScanner();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(env)] })
    .overrideProvider(MailTransport)
    .useValue(mail)
    .overrideProvider(FileScanner)
    .useValue(scanner)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ bodyParser: false });
  setupApp(app);
  await app.listen(0);
  const baseUrl = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  const db = app.get<Db>(DB);

  return {
    app,
    db,
    env,
    mail,
    scanner,
    close: () => app.close(),
    client: () => new TestClient(baseUrl, env.APP_URL),

    async createUser(values: { status?: UserStatus; isAdmin?: boolean; email?: string } = {}) {
      const id = randomUUID();
      const email = values.email ?? `${id}@ornek.test`;
      await db.insert(users).values({ id, email, name: 'Test Kişisi', status: 'active', ...values });
      if ((values.status ?? 'active') !== 'pending') {
        const password = await (passwordHash ??= hashPassword(PASSWORD));
        await db.insert(accounts).values({ userId: id, accountId: id, providerId: 'credential', password });
      }
      return { id, email };
    },

    async createEvent(values: Partial<typeof events.$inferInsert> = {}) {
      const id = randomUUID();
      await db.insert(events).values({ id, slug: `e-${id}`, name: 'Test Etkinliği', year: 2026, ...values });
      await db.insert(eventSettings).values({ eventId: id });
      return { id };
    },

    async grant(userId: string, eventId: string, role: EventRole) {
      const [row] = await db.insert(eventRoles).values({ userId, eventId, role }).returning();
      return row!;
    },

    async signIn(user: { email: string }) {
      const client = new TestClient(baseUrl, env.APP_URL);
      const response = await client.post('/api/auth/sign-in/email', {
        email: user.email,
        password: PASSWORD,
      });
      if (response.status !== 200) throw new Error(`Test girişi başarısız: ${response.status}`);
      return client;
    },
  };
}

/**
 * Yarış testleri şansa bırakılmaz: veritabanında tam bu kadar sorgu kilitte bekleyene kadar durur.
 * Kilidi testin kendisi tutar; bırakınca bekleyenler gerçekten aynı anda devam eder.
 * Transaction'ın dışından (t.db ile) çağrılmalı: PostgreSQL bu görünümü transaction boyunca sabit tutar.
 */
export async function waitForBlockedQueries(db: Db, expected: number) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { rows } = await db.execute<{ total: number }>(
      sql`select count(*)::int as total from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
    );
    if (rows[0]?.total === expected) return;
    await sleep(25);
  }
  throw new Error(`${expected} sorgu kilitte beklemedi`);
}

/** Tarayıcı gibi davranır: çerezi saklar, Origin başlığını koyar. Her istemcinin IP'si farklıdır. */
export class TestClient {
  cookie = '';
  ip = `10.${byte()}.${byte()}.${byte()}`;
  extraHeaders: Record<string, string> = {};

  constructor(
    private readonly baseUrl: string,
    public origin: string | undefined,
  ) {}

  get = (path: string) => this.request('GET', path);
  post = (path: string, body: unknown = {}) => this.request('POST', path, body);
  put = (path: string, body: unknown = {}) => this.request('PUT', path, body);
  patch = (path: string, body: unknown = {}) => this.request('PATCH', path, body);
  delete = (path: string, body: unknown = {}) => this.request('DELETE', path, body);

  /** Tarayıcıdaki dosya seçme kutusu gibi: multipart/form-data, "file" alanında tek dosya. */
  upload(path: string, file: { name: string; content: Buffer }) {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(file.content)]), file.name);
    return this.multipart(path, form);
  }

  multipart(path: string, form: FormData) {
    return this.send('POST', path, form, {});
  }

  async request(method: string, path: string, body?: unknown) {
    return this.send(
      method,
      path,
      body === undefined ? undefined : JSON.stringify(body),
      body === undefined ? {} : { 'content-type': 'application/json' },
    );
  }

  private async send(
    method: string,
    path: string,
    body: RequestInit['body'],
    headers: Record<string, string>,
  ) {
    const response = await fetch(this.baseUrl + path, {
      method,
      headers: {
        ...this.extraHeaders,
        'x-forwarded-for': this.ip,
        ...(this.cookie ? { cookie: this.cookie } : {}),
        ...(this.origin && method !== 'GET' ? { origin: this.origin } : {}),
        ...headers,
      },
      body,
    });
    const setCookies = response.headers.getSetCookie();
    const session = setCookies.find((cookie) => cookie.includes('session_token='));
    if (session) this.cookie = session.split(';')[0]!;
    const bytes = Buffer.from(await response.arrayBuffer());
    const isJson = response.headers.get('content-type')?.includes('application/json');
    const text = isJson ? bytes.toString('utf8') : '';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test cevapları serbest biçimli
    const json: any = text ? JSON.parse(text) : undefined;
    return { status: response.status, body: json, bytes, headers: response.headers, setCookies };
  }
}

const byte = () => Math.floor(Math.random() * 254) + 1;

async function createDatabase(): Promise<string> {
  const url = new URL(inject('databaseServerUrl'));
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const client = new Client({ connectionString: url.href });
  await client.connect();
  try {
    // Şablondan kopyalama tek tek yapılabilir; paralel dosyalar bu kilitte sıraya girer.
    await client.query('select pg_advisory_lock(1)');
    await client.query(`create database ${name} template ${TEMPLATE_DATABASE}`);
  } finally {
    await client.end();
  }
  url.pathname = `/${name}`;
  return url.href;
}
