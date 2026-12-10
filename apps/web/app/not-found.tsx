import Link from 'next/link';
import { MessagePage } from '@/components/message-page';
import { textLink } from '@/components/ui';

export default function NotFound() {
  return (
    <MessagePage title="Bu sayfa yok">
      <p>Adres yanlış yazılmış ya da sayfa kaldırılmış olabilir.</p>
      <Link href="/" className={textLink}>
        Etkinliklere dön
      </Link>
    </MessagePage>
  );
}
