import type { GithubSummary } from '../../db/schema/evaluation.js';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { ENV, type Env } from '../../config/env.js';
import { CircuitBreaker } from './circuit-breaker.js';

/** GitHub kullanıcı adı kuralı: 1–39 karakter, harf/rakam/tire, tire ile başlayıp bitmez, art arda iki tire olmaz. */
export const GITHUB_USERNAME = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

export type GithubFailure = 'not_found' | 'unavailable' | 'rate_limited';
export type GithubResult = { ok: true; summary: GithubSummary } | { ok: false; error: GithubFailure };

export const GITHUB_TIMEOUT_MS = 3000;
const MAX_BODY_BYTES = 2_000_000;
const MAX_LANGUAGES = 8;

const userSchema = z.object({
  public_repos: z.number().int().nonnegative(),
  followers: z.number().int().nonnegative(),
  created_at: z.string(),
});
const reposSchema = z.array(
  z.object({
    language: z.string().nullable().optional(),
    pushed_at: z.string().nullable().optional(),
    fork: z.boolean().optional(),
  }),
);

class GithubHttpError extends Error {
  constructor(readonly status: number) {
    super(`GitHub ${status}`);
  }
}

/**
 * GitHub kamuya açık API istemcisi. Yalnızca env'deki sabit taban adrese gider: kullanıcıdan gelen değer
 * adrese karışmaz, kullanıcı adı kurala uymuyorsa hiç istek atılmaz. Yönlendirme izlenmez, gövde boyutu sınırlıdır.
 * Art arda 3 hatadan sonra 60 saniye boyunca GitHub'a hiç gidilmez (devre kesici).
 */
@Injectable()
export class GithubClient {
  private readonly logger = new Logger(GithubClient.name);
  private readonly breaker = new CircuitBreaker({ threshold: 3, openMs: 60_000 });

  constructor(@Inject(ENV) private readonly env: Env) {}

  async fetchSummary(username: string): Promise<GithubResult> {
    if (!GITHUB_USERNAME.test(username)) return { ok: false, error: 'not_found' };
    const pass = this.breaker.allow();
    if (!pass) return { ok: false, error: 'unavailable' };

    const result = await this.request(username);
    // 404 GitHub'ın sağlam çalıştığını gösterir; yalnızca kesinti ve kota hata sayılır.
    // Sonuç, isteğin başladığı devre dönemiyle bildirilir: devre arada açıldıysa geç gelen cevap onu kapatamaz.
    if (result.ok || result.error === 'not_found') this.breaker.success(pass);
    else this.breaker.failure(pass);
    return result;
  }

  private async request(username: string): Promise<GithubResult> {
    try {
      // İki istek aynı 3 saniyelik süreyi paylaşır: profil ekranı en çok bu kadar bekler.
      const signal = AbortSignal.timeout(GITHUB_TIMEOUT_MS);
      const name = encodeURIComponent(username);
      const user = userSchema.parse(await this.get(`/users/${name}`, signal));
      const repos = reposSchema.parse(
        await this.get(`/users/${name}/repos?per_page=100&sort=pushed`, signal),
      );
      return { ok: true, summary: summarize(user, repos) };
    } catch (error) {
      if (error instanceof GithubHttpError) {
        if (error.status === 404) return { ok: false, error: 'not_found' };
        if (error.status === 403 || error.status === 429) return { ok: false, error: 'rate_limited' };
      }
      // Kullanıcı adı ve ayrıntı loga yazılmaz; yalnızca hata türü.
      this.logger.warn(`GitHub isteği başarısız (${error instanceof Error ? error.name : 'bilinmeyen'})`);
      return { ok: false, error: 'unavailable' };
    }
  }

  private async get(path: string, signal: AbortSignal): Promise<unknown> {
    const response = await fetch(`${this.env.GITHUB_API_URL}${path}`, {
      signal,
      redirect: 'manual',
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'gamejam-platform',
        ...(this.env.GITHUB_TOKEN ? { authorization: `Bearer ${this.env.GITHUB_TOKEN}` } : {}),
      },
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new GithubHttpError(response.status);
    }
    return readJson(response);
  }
}

/** Gövdeyi sınırlı okur: beklenenden büyük cevap belleği doldurmaz. */
async function readJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Boş cevap');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Error('Cevap çok büyük');
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function summarize(user: z.infer<typeof userSchema>, repos: z.infer<typeof reposSchema>): GithubSummary {
  const counts = new Map<string, number>();
  for (const repo of repos) {
    if (repo.fork || !repo.language) continue;
    counts.set(repo.language, (counts.get(repo.language) ?? 0) + 1);
  }
  const languages = Object.fromEntries(
    [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_LANGUAGES),
  );
  const pushes = repos.flatMap((repo) => (repo.pushed_at ? [Date.parse(repo.pushed_at)] : []));
  const latest = pushes.filter((time) => !Number.isNaN(time));
  return {
    publicRepos: user.public_repos,
    followers: user.followers,
    languages,
    lastPushAt: latest.length > 0 ? new Date(Math.max(...latest)).toISOString() : null,
    createdAt: user.created_at,
  };
}
