import type { Metadata } from 'next';
import { getMe } from '@/lib/server-api';
import { ScanPanel } from './scan-panel';

export const metadata: Metadata = { title: 'Yoklama ver', robots: { index: false } };

export default async function AttendanceScanPage() {
  // Başvuru bağlantısıyla açılan kısa oturum tam giriş sayılmaz; yoklama hesabıyla verilir.
  const signedIn = (await getMe())?.scope === 'full';
  return (
    <>
      <h1 className="text-4xl font-bold tracking-tight">Yoklama ver</h1>
      <ScanPanel signedIn={signedIn} />
    </>
  );
}
