'use client';

import { Button, Notice } from '@/components/ui';

export default function SelectionError({ error }: { error: Error & { digest?: string } }) {
  return (
    <div className="grid max-w-prose justify-items-start gap-4">
      <Notice tone="danger">Bu bölüm açılamadı. Biraz sonra yeniden dene.</Notice>
      <Button onClick={() => window.location.reload()}>Yeniden dene</Button>
      {error.digest && <p className="text-ink-soft">Destek istersen bu kodu ilet: {error.digest}</p>}
    </div>
  );
}
