import { Inject, Injectable, Logger } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { DB, type Db } from '../../db/client.js';
import { type GithubSummary, githubProfiles } from '../../db/schema/evaluation.js';
import { GITHUB_USERNAME, type GithubFailure, GithubClient } from './github.client.js';

/** Değerlendirme ekranındaki GitHub kartı. Yalnızca bilgidir, puana katılmaz. */
export interface GithubCard {
  username: string | null;
  /** fresh: taze veri · stale: GitHub'a ulaşılamadı, son bilinen veri · unavailable: hiç veri yok · none: kullanıcı adı verilmemiş */
  state: 'fresh' | 'stale' | 'unavailable' | 'none';
  summary: GithubSummary | null;
  fetchedAt: string | null;
  /** Son denemenin neden başarısız olduğu; state 'fresh' ise null. */
  error: GithubFailure | null;
  /** Kullanıcının GitHub sayfası; yalnızca bağlantı olarak gösterilir. */
  profileUrl: string | null;
}

const FRESH_FOR = sql`interval '24 hours'`;

@Injectable()
export class GithubProfilesService {
  private readonly logger = new Logger(GithubProfilesService.name);
  /** Aynı kullanıcı için aynı anda gelen istekler tek GitHub çağrısını paylaşır. */
  private readonly inflight = new Map<string, Promise<GithubCard>>();

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly client: GithubClient,
  ) {}

  /**
   * Hiçbir koşulda hata fırlatmaz: GitHub ya da veritabanı bozuksa bile değerlendirme ekranı açılır.
   * Veri eksikse "alınamadı" denir; eksik veri sıfır puan sayılmaz.
   */
  async getCard(rawUsername: string | null): Promise<GithubCard> {
    const username = rawUsername?.trim().toLowerCase() ?? '';
    if (!username) return card(null, 'none');
    if (!GITHUB_USERNAME.test(username)) return card(username, 'unavailable', { error: 'not_found' });

    const running = this.inflight.get(username);
    if (running) return running;
    const task = this.load(username)
      .catch((error: unknown) => {
        this.logger.warn(
          `GitHub kartı hazırlanamadı (${error instanceof Error ? error.name : 'bilinmeyen'})`,
        );
        return card(username, 'unavailable', { error: 'unavailable' as const });
      })
      .finally(() => this.inflight.delete(username));
    this.inflight.set(username, task);
    return task;
  }

  private async load(username: string): Promise<GithubCard> {
    const [row] = await this.db
      .select({
        summary: githubProfiles.summary,
        fetchedAt: githubProfiles.fetchedAt,
        lastError: githubProfiles.lastError,
        fresh: sql<boolean>`coalesce(${githubProfiles.fetchedAt} > now() - ${FRESH_FOR}, false)`,
        recentlyMissing: sql<boolean>`${githubProfiles.lastError} = 'not_found' and ${githubProfiles.lastAttemptAt} > now() - ${FRESH_FOR}`,
      })
      .from(githubProfiles)
      .where(eq(githubProfiles.username, username));

    // 24 saatten yeni veri varsa GitHub'a gidilmez; bulunamayan kullanıcı da gün içinde yeniden sorulmaz.
    if (row?.fresh && row.summary) return card(username, 'fresh', { row });
    if (row?.recentlyMissing)
      return card(username, row.summary ? 'stale' : 'unavailable', { row, error: 'not_found' });

    const result = await this.client.fetchSummary(username);
    if (result.ok) {
      await this.db
        .insert(githubProfiles)
        .values({
          username,
          summary: result.summary,
          fetchedAt: sql`now()`,
          lastAttemptAt: sql`now()`,
          lastError: null,
        })
        .onConflictDoUpdate({
          target: githubProfiles.username,
          set: { summary: result.summary, fetchedAt: sql`now()`, lastAttemptAt: sql`now()`, lastError: null },
        });
      return card(username, 'fresh', { row: { summary: result.summary, fetchedAt: new Date() } });
    }

    // Başarısız deneme son iyi veriyi silmez; yalnızca denemenin zamanı ve nedeni kaydedilir.
    await this.db
      .insert(githubProfiles)
      .values({ username, lastAttemptAt: sql`now()`, lastError: result.error })
      .onConflictDoUpdate({
        target: githubProfiles.username,
        set: { lastAttemptAt: sql`now()`, lastError: result.error },
      });
    return card(username, row?.summary ? 'stale' : 'unavailable', { row, error: result.error });
  }
}

function card(
  username: string | null,
  state: GithubCard['state'],
  extra: {
    row?: { summary: GithubSummary | null; fetchedAt: Date | null };
    error?: GithubFailure;
  } = {},
): GithubCard {
  return {
    username,
    state,
    summary: state === 'unavailable' || state === 'none' ? null : (extra.row?.summary ?? null),
    fetchedAt:
      state === 'unavailable' || state === 'none' ? null : (extra.row?.fetchedAt?.toISOString() ?? null),
    error: state === 'fresh' || state === 'none' ? null : (extra.error ?? null),
    profileUrl: username && GITHUB_USERNAME.test(username) ? `https://github.com/${username}` : null,
  };
}
