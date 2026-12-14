import { Notice, textLink } from '@/components/ui';
import { formatDateTime, type GithubCard } from '@/lib/selection';

const ERRORS = {
  not_found: 'Bu kullanıcı adıyla GitHub’da bir hesap bulunamadı.',
  unavailable: 'GitHub’a şu an ulaşılamıyor.',
  rate_limited: 'GitHub istek sınırı doldu.',
} as const;

/** GitHub özeti yalnızca bilgidir; puana otomatik katılmaz. Veri yoksa "alınamadı" der, sıfır saymaz. */
export function GithubCardView({ github }: { github: GithubCard }) {
  return (
    <section aria-labelledby="github" className="rounded-control border border-line bg-surface p-5">
      <h3 id="github" className="text-lg font-bold">
        GitHub
      </h3>
      <p className="mt-1 text-[0.9375rem] text-ink-soft">Yalnızca bilgi içindir, puana otomatik katılmaz.</p>

      {github.state === 'none' && <p className="mt-3">Başvuruda GitHub kullanıcı adı yok.</p>}

      {github.state === 'unavailable' && (
        <div className="mt-3 grid gap-2">
          <p>
            GitHub bilgisi alınamadı{github.error ? `: ${ERRORS[github.error]}` : '.'} Bu, adayın aleyhine bir
            şey değildir; başvurunun diğer bölümlerine göre değerlendir.
          </p>
          {github.profileUrl && (
            <p>
              <a href={github.profileUrl} target="_blank" rel="noopener noreferrer" className={textLink}>
                {github.username} profilini GitHub’da aç
              </a>
            </p>
          )}
        </div>
      )}

      {(github.state === 'fresh' || github.state === 'stale') && github.summary && (
        <div className="mt-3 grid gap-3">
          {github.state === 'stale' && (
            <Notice tone="danger">
              {github.error ? ERRORS[github.error] : 'GitHub’a ulaşılamadı.'} Eski veri gösteriliyor (
              {formatDateTime(github.fetchedAt)} tarihli).
            </Notice>
          )}
          <p>
            {github.profileUrl ? (
              <a href={github.profileUrl} target="_blank" rel="noopener noreferrer" className={textLink}>
                {github.username}
              </a>
            ) : (
              github.username
            )}
          </p>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
            <div>
              <dt className="text-[0.9375rem] text-ink-soft">Herkese açık depo</dt>
              <dd className="font-semibold">{github.summary.publicRepos}</dd>
            </div>
            <div>
              <dt className="text-[0.9375rem] text-ink-soft">Takipçi</dt>
              <dd className="font-semibold">{github.summary.followers}</dd>
            </div>
            <div>
              <dt className="text-[0.9375rem] text-ink-soft">Son güncelleme</dt>
              <dd className="font-semibold">{formatDateTime(github.summary.lastPushAt)}</dd>
            </div>
            <div>
              <dt className="text-[0.9375rem] text-ink-soft">Hesap açılışı</dt>
              <dd className="font-semibold">{formatDateTime(github.summary.createdAt)}</dd>
            </div>
          </dl>
          {Object.keys(github.summary.languages).length > 0 && (
            <p>
              <span className="text-ink-soft">Diller: </span>
              {Object.entries(github.summary.languages)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 5)
                .map(([language, count]) => `${language} (${count})`)
                .join(', ')}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
