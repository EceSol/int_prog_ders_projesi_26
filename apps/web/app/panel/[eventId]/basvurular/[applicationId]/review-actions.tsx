'use client';

import { documentRequestSchema, markIneligibleSchema } from '@gamejam/shared';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmButton } from '@/components/confirm-button';
import { Field, TextArea } from '@/components/ui';
import { type ApiResult, api } from '@/lib/api';

/** Şema hatasını onay penceresinin gösterebileceği biçime çevirir. */
const invalid = (message: string): ApiResult<never> => ({
  ok: false,
  error: { code: 'VALIDATION_FAILED', message, fields: {} },
});

/**
 * Organizatörün kararları. Her biri onay penceresinden geçer; gerekçeler denetim kaydına yazılır.
 * Düğmenin açık olması yetki değildir, API her işlemi ayrıca denetler.
 */
export function ReviewActions({
  eventId,
  applicationId,
  fileId,
  revision,
  can,
}: {
  eventId: string;
  applicationId: string;
  /** İncelenen transkript: karar bu dosyaya bağlanır, aday bu arada değiştirdiyse reddedilir. */
  fileId: string | null;
  /** İncelenen başvuru sürümü: aday bilgilerini bu arada güncellediyse karar reddedilir ("yenile" denir). */
  revision: string;
  can: { verify: boolean; ineligible: boolean; requestDocument: boolean };
}) {
  const router = useRouter();
  const base = `/events/${eventId}/applications/${applicationId}`;
  // Her işlemin gerekçesi ayrı tutulur: "belgeyi yeniden iste" için yazılan metin "uygun değil" gerekçesi olmasın.
  const [documentReason, setDocumentReason] = useState('');
  const [ineligibleReason, setIneligibleReason] = useState('');
  const [hours, setHours] = useState('48');
  // Transkript yoksa karar verilemez; dosya kimliği olmadan istek göndermek yerine ekran söyler.
  const reviewed = fileId ? { fileId, revision } : null;
  const noTranscript = (): ApiResult<never> =>
    invalid('Bu başvuruda incelenecek bir transkript yok. Önce adayın transkript yüklemesini bekle.');

  if (!can.verify && !can.ineligible && !can.requestDocument) {
    return <p className="text-ink-soft">Bu başvuru için yapılabilecek bir işlem yok.</p>;
  }

  return (
    <div className="flex flex-wrap items-start gap-3">
      {can.verify && (
        <ConfirmButton
          label="Öğrenci durumunu doğrula"
          title="Öğrenci durumu doğrulansın mı?"
          confirmLabel="Doğrula"
          pendingLabel="Doğrulanıyor"
          onConfirm={() =>
            reviewed
              ? api(`${base}/verify`, { method: 'POST', body: reviewed })
              : Promise.resolve(noTranscript())
          }
          onDone={() => router.refresh()}
        >
          <p>
            Transkripti açıp ad, öğrenci numarası ve bölümün başvurudakiyle uyuştuğunu kontrol ettin mi?
            Doğrulama bu dosyaya bağlanır: aday dosyayı değiştirirse ya da bu bilgileri güncellerse onay
            düşer.
          </p>
        </ConfirmButton>
      )}
      {can.requestDocument && (
        <ConfirmButton
          label="Belgeyi yeniden iste"
          title="Aday transkriptini yeniden yüklesin mi?"
          confirmLabel="İste"
          pendingLabel="Gönderiliyor"
          onConfirm={async () => {
            const parsed = documentRequestSchema.safeParse({ reason: documentReason, hours });
            if (!parsed.success) return invalid(parsed.error.issues[0]?.message ?? 'Alanları kontrol et.');
            const result = await api(`${base}/document-request`, { method: 'POST', body: parsed.data });
            if (result.ok) setDocumentReason('');
            return result;
          }}
          onDone={() => router.refresh()}
        >
          <p>
            Adaya e-posta gider. Süre içinde başvuru tarihi geçmiş olsa bile yalnızca transkriptini
            yükleyebilir.
          </p>
          <TextArea
            name="reason"
            label="Adaya ne söyleyelim?"
            rows={3}
            maxLength={500}
            hint="Örn. Transkriptin okunmuyor, daha net bir tarama yükle."
            value={documentReason}
            onChange={(event) => setDocumentReason(event.target.value)}
          />
          <Field
            name="hours"
            label="Kaç saat süre verilsin?"
            inputMode="numeric"
            autoComplete="off"
            hint="1 ile 168 saat (7 gün) arası"
            value={hours}
            onChange={(event) => setHours(event.target.value)}
            className="sm:max-w-32"
          />
        </ConfirmButton>
      )}
      {can.ineligible && (
        <ConfirmButton
          label="Uygun değil"
          tone="danger"
          title="Başvuru uygun değil olarak işaretlensin mi?"
          confirmLabel="Uygun değil"
          pendingLabel="Kaydediliyor"
          onConfirm={async () => {
            if (!reviewed) return noTranscript();
            const parsed = markIneligibleSchema.safeParse({ ...reviewed, reason: ineligibleReason });
            if (!parsed.success) return invalid(parsed.error.issues[0]?.message ?? 'Gerekçe yaz.');
            const result = await api(`${base}/ineligible`, { method: 'POST', body: parsed.data });
            if (result.ok) setIneligibleReason('');
            return result;
          }}
          onDone={() => router.refresh()}
        >
          <p>Bu işlem geri alınamaz; başvuru değerlendirmeye alınmaz. Gerekçe denetim kaydına yazılır.</p>
          <TextArea
            name="reason"
            label="Gerekçe"
            rows={3}
            maxLength={500}
            hint="En az 5 karakter"
            value={ineligibleReason}
            onChange={(event) => setIneligibleReason(event.target.value)}
          />
        </ConfirmButton>
      )}
    </div>
  );
}
