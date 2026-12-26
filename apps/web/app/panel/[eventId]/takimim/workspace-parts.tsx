import Link from 'next/link';
import { EmptyState, Notice, textLink } from '@/components/ui';

const pages = [
  { segment: 'gorevler', label: 'Görevler' },
  { segment: 'gunluk', label: 'Geliştirme günlüğü' },
  { segment: 'destek', label: 'Destek talepleri' },
] as const;

export function TeamWorkspaceLinks({
  eventId,
  current,
}: {
  eventId: string;
  current?: (typeof pages)[number]['segment'];
}) {
  return (
    <nav aria-label="Takım çalışma alanı" className="flex flex-wrap gap-x-5 gap-y-2">
      {pages.map(({ segment, label }) => (
        <Link
          key={segment}
          href={`/panel/${eventId}/takimim/${segment}`}
          aria-current={segment === current ? 'page' : undefined}
          className={segment === current ? 'font-bold text-ink' : textLink}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function WorkspaceReadError({ kind }: { kind: 'missing' | 'error' }) {
  return kind === 'missing' ? (
    <EmptyState title="Bu alana erişimin yok" />
  ) : (
    <Notice tone="danger">Kayıtlar şu an yüklenemedi. Sayfayı yenileyip yeniden dene.</Notice>
  );
}
