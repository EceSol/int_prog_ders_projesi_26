'use client';

import { MessagePage } from '@/components/message-page';
import { Button } from '@/components/ui';

export default function ErrorPage({ error }: { error: Error & { digest?: string } }) {
  return (
    <MessagePage title="Sayfa açılamadı">
      <p>Sorun bizim tarafımızda. Biraz sonra yeniden dene.</p>
      <Button onClick={() => window.location.reload()}>Yeniden dene</Button>
      {error.digest && <p className="text-ink-soft">Destek istersen bu kodu ilet: {error.digest}</p>}
    </MessagePage>
  );
}
