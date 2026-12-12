import type { Metadata } from 'next';
import { ConfirmSignIn } from './confirm-sign-in';

export const metadata: Metadata = { title: 'Başvuru girişi' };

export default function ApplicantSignInPage() {
  return (
    <>
      <h1 className="text-4xl font-bold tracking-tight">Başvuru girişi</h1>
      <ConfirmSignIn />
    </>
  );
}
