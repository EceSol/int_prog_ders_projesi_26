import { redirect } from 'next/navigation';
import { getMe } from '@/lib/server-api';
import { PasswordForm, ProfileForm } from './account-forms';
import { SessionList } from './session-list';

export const metadata = { title: 'Hesabım' };

export default async function AccountPage() {
  const me = await getMe();
  if (me?.scope !== 'full') redirect('/giris');

  return (
    <div className="grid max-w-2xl gap-8">
      <h1 className="text-3xl font-bold">Hesabım</h1>
      <section aria-labelledby="profil" className="grid gap-4">
        <h2 id="profil" className="text-xl font-bold">
          Profil
        </h2>
        <p className="text-ink-soft wrap-anywhere">{me.email}</p>
        <ProfileForm me={me} />
      </section>
      <section aria-labelledby="parola" className="grid gap-4 border-t border-line pt-6">
        <h2 id="parola" className="text-xl font-bold">
          Parolanı değiştir
        </h2>
        <p className="text-ink-soft">Parolan değiştiğinde diğer açık oturumların kapanır.</p>
        <PasswordForm />
      </section>
      <section aria-labelledby="oturumlar" className="grid gap-4 border-t border-line pt-6">
        <h2 id="oturumlar" className="text-xl font-bold">
          Açık oturumlar
        </h2>
        <SessionList />
      </section>
    </div>
  );
}
