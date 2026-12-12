import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getApplicationForms, getPanelEvent } from '@/lib/server-api';
import { FormBuilder } from './form-builder';
import { VersionList } from './version-list';

export const metadata: Metadata = { title: 'Başvurular · Form' };

export default async function ApplicationFormPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  const [event, versions] = await Promise.all([getPanelEvent(eventId), getApplicationForms(eventId)]);
  if (!event || !versions) notFound();
  const readOnly = event.status === 'archived';
  // Düzenleme, etkin sürümden (yoksa en yeniden) başlar.
  const source = versions.find((version) => version.isActive) ?? versions[0];

  return (
    <div className="grid max-w-3xl gap-12">
      <section aria-labelledby="form-aciklama">
        <h2 id="form-aciklama" className="text-2xl font-bold">
          Etkinliğe özel sorular
        </h2>
        <p className="mt-1 max-w-prose text-ink-soft">
          Ad, öğrenci numarası, transkript gibi sabit alanlara ek olarak adaya sormak istediklerin. Form
          sürümlüdür: düzenleme yeni bir sürüm açar. Taslaklar etkin sürümü doldurur; gönderilmiş başvuru,
          doldurduğu sürüme bağlı kalır, bu yüzden soruyu sonradan değiştirmek eski yanıtların anlamını
          bozmaz.
        </p>
      </section>

      <section aria-labelledby="surumler">
        <h2 id="surumler" className="text-xl font-bold">
          Sürümler
        </h2>
        <VersionList eventId={eventId} versions={versions} readOnly={readOnly} />
      </section>

      {!readOnly && (
        <section aria-labelledby="duzenle">
          <h2 id="duzenle" className="text-xl font-bold">
            {source ? `Sürüm ${source.version} temel alınarak yeni sürüm` : 'İlk sürüm'}
          </h2>
          <p className="mt-1 mb-6 max-w-prose text-ink-soft">
            Sorular başvuru formunda bu sırayla görünür. Kaydettiğinde yeni bir sürüm oluşur; etkinleştirene
            kadar adaylar eski sürümü görmeye devam eder.
          </p>
          <FormBuilder
            // Sürüm değişince (kaydedilince) kutular yeniden kurulur.
            key={source?.id ?? 'bos'}
            eventId={eventId}
            initial={source?.fields ?? []}
          />
        </section>
      )}
    </div>
  );
}
