import { listUsersQuerySchema } from '@gamejam/shared';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Button, EmptyState, Field, Notice, textLink } from '@/components/ui';
import { USER_STATUS_LABELS } from '@/lib/labels';
import { getMe, listAdminUsers } from '@/lib/server-api';
import { AccountActions, CreateAccount } from './account-actions';

export const metadata = { title: 'Kullanıcı yönetimi' };
const PATH = '/panel/yonetim/kullanicilar';

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await getMe();
  if (!me?.isAdmin) notFound();

  const raw = await searchParams;
  const first = (value: (typeof raw)[string]) => (Array.isArray(value) ? value[0] : value);
  const parsed = listUsersQuerySchema.safeParse({ search: first(raw.search), page: first(raw.page) });
  const query = parsed.success ? parsed.data : listUsersQuerySchema.parse({});
  const paramsFor = (page: number) => {
    const params = new URLSearchParams({ page: String(page) });
    if (query.search) params.set('search', query.search);
    return params;
  };
  const href = (page: number) => PATH + '?' + paramsFor(page);
  const list = await listAdminUsers(paramsFor(query.page));
  const pages = Math.max(1, Math.ceil(list.total / list.pageSize));
  if (query.page > pages) redirect(href(pages));

  return (
    <div className="grid max-w-3xl gap-8">
      <div>
        <Link href="/panel/yonetim" className={textLink}>
          Yönetim
        </Link>
        <h1 className="mt-2 text-3xl font-bold">Kullanıcı yönetimi</h1>
      </div>
      <section aria-labelledby="kullanici-listesi" className="grid gap-4">
        <h2 id="kullanici-listesi" className="text-xl font-bold">
          Kullanıcılar
        </h2>
        <form method="get" className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <Field
            name="search"
            label="Ad veya e-postaya göre ara"
            type="search"
            minLength={2}
            maxLength={100}
            defaultValue={query.search ?? ''}
          />
          <Button variant="quiet" className="justify-self-start">
            Ara
          </Button>
        </form>
        {!parsed.success && (
          <Notice tone="danger">
            Arama veya sayfa numarası geçersiz. Aramayı en az iki karakterle yeniden dene.
          </Notice>
        )}
        {list.items.length === 0 ? (
          <EmptyState title={query.search ? 'Aramana uyan kullanıcı yok' : 'Henüz kullanıcı yok'}>
            {query.search && (
              <Link href={PATH} className={textLink}>
                Aramayı temizle
              </Link>
            )}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {list.items.map((user) => (
              <li key={user.id} className="grid min-w-0 gap-3 py-4">
                <div className="wrap-anywhere">
                  <p className="font-semibold">
                    {user.name}
                    {user.id === me.id ? ' (sen)' : ''}
                  </p>
                  <p className="text-ink-soft">{user.email}</p>
                  <p className="text-ink-soft">
                    {USER_STATUS_LABELS[user.status]}
                    {user.isAdmin && ' · Sistem yöneticisi'}
                  </p>
                </div>
                {user.id !== me.id && <AccountActions user={user} />}
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label="Sayfalar" className="flex flex-wrap items-center gap-4">
            {query.page > 1 && (
              <Link href={href(query.page - 1)} className={textLink}>
                Önceki
              </Link>
            )}
            <span>
              Sayfa {query.page} / {pages}
            </span>
            {query.page < pages && (
              <Link href={href(query.page + 1)} className={textLink}>
                Sonraki
              </Link>
            )}
          </nav>
        )}
      </section>
      <section aria-labelledby="hesap-ac" className="grid gap-4 border-t border-line pt-6">
        <h2 id="hesap-ac" className="text-xl font-bold">
          Hesap aç
        </h2>
        <CreateAccount />
      </section>
    </div>
  );
}
