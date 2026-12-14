import { CATEGORY_LABELS, CREATIVE_INPUT_KIND_LABELS } from '@gamejam/shared';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ColorSwatch } from '@/components/color-swatch';
import { EmptyState, Notice, textLink } from '@/components/ui';
import { type CreativeInputsOverview, getCreativeInputsOverview, getPanelEvent } from '@/lib/server-api';
import { formatDateTime } from '@/lib/time';
import { ArchivedNote, Badge, DataTable, td, th } from '../kabul/_parts';
import { InputTypeManager } from './input-types';

export const metadata: Metadata = { title: 'Yaratıcı girdi' };

type Person = CreativeInputsOverview['participants'][number];

function Values({ person, types }: { person: Person; types: CreativeInputsOverview['types'] }) {
  if (person.values.length === 0) return <span className="text-ink-soft">Henüz girmedi</span>;
  return (
    <details>
      <summary className="cursor-pointer font-semibold text-action">{person.values.length} girdi</summary>
      <dl className="mt-2 grid gap-2">
        {types.map((type) => {
          const own = person.values.filter((value) => value.typeId === type.id);
          if (own.length === 0) return null;
          return (
            <div key={type.id} className="grid gap-0.5">
              <dt className="text-[0.9375rem] text-ink-soft">{type.label}</dt>
              {own.map((value) => (
                <dd key={value.slot} className="flex items-center gap-2 wrap-anywhere">
                  {type.kind === 'color' && (
                    <ColorSwatch
                      color={value.value}
                      className="size-5 shrink-0 rounded-control border border-line"
                    />
                  )}
                  <span className={type.kind === 'color' ? 'font-mono' : ''}>{value.value}</span>
                </dd>
              ))}
            </div>
          );
        })}
      </dl>
    </details>
  );
}

export default async function CreativeInputsPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, overview] = await Promise.all([getPanelEvent(eventId), getCreativeInputsOverview(eventId)]);
  if (!event || !overview) notFound();

  const archived = event.status === 'archived';
  const deadline = overview.deadline ? new Date(overview.deadline) : null;
  const closed = deadline !== null && deadline <= new Date(overview.now);
  const required = overview.types.reduce((sum, type) => sum + type.count, 0);

  return (
    <div className="grid grid-cols-1 gap-12">
      <header>
        <h1 className="text-3xl font-bold tracking-tight">Yaratıcı girdi</h1>
        <p className="mt-2 max-w-prose text-ink-soft">
          Katılımcılar kavram, renk ve cümle girer; takımlar kurulunca aynı takımdakiler birbirinin girdisini
          görür. Burada neyin sorulacağını belirler, kimin eksik olduğunu izlersin.
        </p>
      </header>

      {archived && <ArchivedNote />}

      <section aria-labelledby="sure" className="grid grid-cols-1 gap-3">
        <h2 id="sure" className="text-xl font-bold">
          Son tarih
        </h2>
        <p className="max-w-prose">
          {deadline
            ? closed
              ? `Girdi girme ${formatDateTime(deadline)} tarihinde kapandı; katılımcılar artık değiştiremez.`
              : `Katılımcılar ${formatDateTime(deadline)} tarihine kadar girdi girebilir ve değiştirebilir.`
            : 'Son tarih girilmemiş: katılımcılar süre sınırı olmadan girdi girebilir.'}
        </p>
        {!archived && (
          <p>
            <Link href={`/panel/${event.id}/ayarlar/kurallar`} className={textLink}>
              Son tarihi Ayarlar, Kurallar bölümünden değiştir
            </Link>
          </p>
        )}
      </section>

      <section aria-labelledby="turler" className="grid grid-cols-1 gap-4">
        <h2 id="turler" className="text-xl font-bold">
          Girdi türleri
        </h2>
        <p className="max-w-prose text-ink-soft">
          Girdi girilmeye başlayınca bir tür silinemez ve sayısı ya da uzunluğu azaltılamaz; adını
          değiştirebilir ve sayısını artırabilirsin.
        </p>
        <InputTypeManager eventId={event.id} items={overview.types} readOnly={archived} />
      </section>

      <section aria-labelledby="eksikler" className="grid grid-cols-1 gap-4">
        <h2 id="eksikler" className="text-xl font-bold">
          Kim neyi girmiş
        </h2>
        {overview.participants.length === 0 ? (
          <EmptyState title="Henüz katılımcı yok">
            Daveti kabul eden katılımcılar burada, girdileriyle birlikte listelenir.
          </EmptyState>
        ) : required === 0 ? (
          <EmptyState title="Girdi türü tanımlı değil">Önce yukarıdan sorulacak girdileri ekle.</EmptyState>
        ) : (
          <>
            {overview.incomplete === 0 ? (
              <Notice tone="success">Bütün katılımcılar girdilerini tamamladı.</Notice>
            ) : (
              <p className="max-w-prose">
                {overview.participants.length} katılımcının {overview.incomplete} tanesinde eksik girdi var.
              </p>
            )}
            <DataTable label="Katılımcıların girdileri" minWidth="min-w-[44rem]">
              <thead>
                <tr>
                  <th className={th}>Kişi</th>
                  <th className={th}>Durum</th>
                  <th className={th}>Eksik</th>
                  <th className={th}>Girdiler</th>
                </tr>
              </thead>
              <tbody>
                {overview.participants.map((person) => (
                  <tr key={person.participantId}>
                    <th scope="row" className={`${td} font-normal`}>
                      <span className="font-semibold">{person.fullName}</span>
                      <span className="block text-[0.9375rem] text-ink-soft">
                        {CATEGORY_LABELS[person.category]}
                      </span>
                    </th>
                    <td className={td}>
                      <Badge tone={person.complete ? 'success' : 'danger'}>
                        {person.complete ? 'Tamam' : `${person.filled} / ${person.required}`}
                      </Badge>
                    </td>
                    <td className={td}>
                      {person.missing.length === 0
                        ? '—'
                        : person.missing.map((item) => `${item.label}: ${item.missing}`).join(', ')}
                    </td>
                    <td className={td}>
                      <Values person={person} types={overview.types} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <p className="text-[0.9375rem] text-ink-soft">
              Türler:{' '}
              {overview.types
                .map((type) => `${type.label} (${CREATIVE_INPUT_KIND_LABELS[type.kind]})`)
                .join(', ')}
            </p>
          </>
        )}
      </section>
    </div>
  );
}
