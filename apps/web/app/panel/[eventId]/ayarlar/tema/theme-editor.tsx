'use client';

import {
  createThemeSchema,
  HOME_SECTION_LABELS,
  HOME_SECTIONS,
  THEME_FONT_LABELS,
  THEME_FONTS,
  THEME_LAYOUT_LABELS,
  THEME_LAYOUTS,
  type ThemeTokens,
} from '@gamejam/shared';
import { useState } from 'react';
import { ColorField } from '@/components/color-field';
import { OrderedPicker } from '@/components/ordered-picker';
import { SaveForm } from '@/components/save-form';
import { Select } from '@/components/ui';
import { api } from '@/lib/api';
import type { ThemeVersionItem } from '@/lib/server-api';
import { contrastRatio, isHexColor } from '@/lib/theme';
import { ThemePreview } from './theme-preview';

const FONT_OPTIONS = THEME_FONTS.map((value) => ({ value, label: THEME_FONT_LABELS[value] }));
const LAYOUT_OPTIONS = THEME_LAYOUTS.map((value) => ({ value, label: THEME_LAYOUT_LABELS[value] }));
const SECTION_OPTIONS = HOME_SECTIONS.map((value) => ({ value, label: HOME_SECTION_LABELS[value] }));

export function ThemeEditor({
  eventId,
  eventName,
  year,
  active,
  initial,
  readOnly,
}: {
  eventId: string;
  eventName: string;
  year: number;
  /** Geçerli sürüm; yeni sürüm onun görsellerini korur. Henüz yoksa null. */
  active: ThemeVersionItem | null;
  initial: ThemeTokens;
  readOnly: boolean;
}) {
  const [primary, setPrimary] = useState(initial.primary);
  const [accent, setAccent] = useState(initial.accent);
  const [background, setBackground] = useState(initial.background);
  const [font, setFont] = useState<ThemeTokens['font']>(initial.font);
  const [layout, setLayout] = useState<ThemeTokens['layout']>(initial.layout);
  const [sections, setSections] = useState<string[]>(initial.sections);

  // Etkin sürüm değişince (eski bir sürüme dönüldü ya da yeni sürüm kaydedildi) kutular yeni sürümün değerleriyle
  // yeniden kurulur. Yoksa eski değerler ekranda kalır ve küçük bir değişiklik kaydedilince az önce bırakılan
  // tema geri gelirdi. Kaydet bildirimi korunsun diye bileşen yeniden kurulmaz, değerler render sırasında sıfırlanır.
  const activeId = active?.id ?? null;
  const [shownId, setShownId] = useState(activeId);
  if (shownId !== activeId) {
    setShownId(activeId);
    setPrimary(initial.primary);
    setAccent(initial.accent);
    setBackground(initial.background);
    setFont(initial.font);
    setLayout(initial.layout);
    setSections(initial.sections);
  }

  // Üst şeritle sayfa zemini neredeyse aynı renkteyse şerit ayırt edilmez; yazı yine okunur ama yerleşim kaybolur.
  const similar = isHexColor(primary) && isHexColor(background) && contrastRatio(primary, background) < 1.3;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,34rem)_minmax(0,1fr)] lg:items-start">
      <SaveForm
        schema={createThemeSchema}
        readOnly={readOnly}
        // Dosya yükleme henüz yok; ama önceki sürümün logosu varsa yeni sürümde kaybolmasın.
        extra={{
          logoFileId: active?.logoFileId ?? '',
          coverFileId: active?.coverFileId ?? '',
          backgroundFileId: active?.backgroundFileId ?? '',
        }}
        send={(body) => api(`/events/${eventId}/themes`, { method: 'POST', body })}
        submitLabel="Yeni sürüm olarak kaydet"
        pendingLabel="Kaydediliyor"
        savedMessage="Yeni sürüm kaydedildi ve etkinleştirildi."
      >
        {(errors) => (
          <>
            <ColorField
              name="primary"
              label="Ana renk"
              value={primary}
              onChange={setPrimary}
              error={errors.primary}
              hint="Sayfanın üst şeridi. Üstündeki yazı beyaz ya da siyah seçilir, hangi renkte olursa olsun okunur."
            />
            <ColorField
              name="accent"
              label="Vurgu rengi"
              value={accent}
              onChange={setAccent}
              error={errors.accent}
              hint="Çizgi ve işaretler için."
            />
            <ColorField
              name="background"
              label="Sayfa zemini"
              value={background}
              onChange={setBackground}
              error={errors.background}
            />
            {similar && (
              <p role="status" className="rounded-control bg-surface px-4 py-3">
                Ana renk ile sayfa zemini birbirine çok yakın; üst şerit zeminden ayırt edilemeyecek.
              </p>
            )}
            <Select
              name="font"
              label="Yazı tipi"
              options={FONT_OPTIONS}
              value={font}
              onChange={(event) => setFont(event.target.value as ThemeTokens['font'])}
              error={errors.font}
              className="sm:max-w-72"
            />
            <Select
              name="layout"
              label="Yerleşim"
              options={LAYOUT_OPTIONS}
              value={layout}
              onChange={(event) => setLayout(event.target.value as ThemeTokens['layout'])}
              error={errors.layout}
              className="sm:max-w-72"
              hint="Klasik: dengeli. Afiş: büyük başlıklı. Sıkı: telefonda ve geniş ekranda daha çok içerik."
            />
            <OrderedPicker
              key={activeId ?? 'surum-yok'}
              name="sections"
              label="Sayfadaki bölümler"
              options={SECTION_OPTIONS}
              initial={initial.sections}
              onChange={setSections}
              error={errors.sections}
              hint="Bölümler yukarıdan aşağıya bu sırayla görünür. İçeriği boş olan bölüm görünmez."
              emptyText="Hiç bölüm seçilmedi: sayfada yalnızca üst şerit görünür."
            />
            <p className="text-ink-soft">
              Her kayıt yeni bir sürüm olur ve hemen etkinleşir. Eski sürümler silinmez; aşağıdan geri
              dönebilirsin. Logo ve kapak görseli şimdilik eklenemez.
            </p>
          </>
        )}
      </SaveForm>
      <div className="grid gap-2 lg:sticky lg:top-6">
        <h3 className="font-semibold">Canlı ön izleme</h3>
        <ThemePreview
          eventName={eventName}
          year={year}
          tokens={{ primary, accent, background, font, layout, sections }}
        />
        <p className="text-[0.9375rem] text-ink-soft">
          Kaydetmeden önce burada görürsün. Gerçek sayfa Ön izleme sekmesinde.
        </p>
      </div>
    </div>
  );
}
