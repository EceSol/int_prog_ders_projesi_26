import { describe, expect, it } from 'vitest';
import {
  createDeadlineExtensionSchema,
  saveGameSchema,
  submitLinkVersionSchema,
  updateJamScheduleSchema,
} from './jam.js';

describe('jam takvimi', () => {
  it('formdaki yerel saati İstanbul saati sayar; son tarih başlangıçtan sonra olmalı', () => {
    const ok = updateJamScheduleSchema.parse({
      startsAt: '2027-03-01T10:00',
      submissionDeadline: '2027-03-03T18:00',
      reason: '',
    });
    expect(ok.startsAt.toISOString()).toBe('2027-03-01T07:00:00.000Z');
    expect(ok.reason).toBeUndefined();
    const reversed = updateJamScheduleSchema.safeParse({
      startsAt: '2027-03-03T18:00',
      submissionDeadline: '2027-03-01T10:00',
    });
    expect(reversed.success).toBe(false);
  });

  it('süre uzatmada gerekçe zorunlu, takım boşsa herkese uygulanır', () => {
    const all = createDeadlineExtensionSchema.parse({
      teamId: '',
      newDeadline: '2027-03-03T20:00',
      reason: 'Sunucu kesintisi oldu',
    });
    expect(all.teamId).toBeNull();
    expect(
      createDeadlineExtensionSchema.safeParse({ teamId: null, newDeadline: '2027-03-03T20:00', reason: '' })
        .success,
    ).toBe(false);
    expect(
      createDeadlineExtensionSchema.safeParse({
        teamId: 'takim',
        newDeadline: '2027-03-03T20:00',
        reason: 'Sunucu kesintisi oldu',
      }).success,
    ).toBe(false);
  });
});

describe('oyun kaydı', () => {
  it('teknolojiler virgül ve satır sonuyla ayrılır; bağlantılar yalnızca https olur', () => {
    const game = saveGameSchema.parse({
      title: 'Kedi Macerası',
      technologies: 'Unity, C#\nAseprite;  ',
      videoUrl: '',
      sourceUrl: 'https://github.com/ornek/oyun',
    });
    expect(game.technologies).toEqual(['Unity', 'C#', 'Aseprite']);
    expect(game.videoUrl).toBeNull();
    expect(saveGameSchema.safeParse({ title: 'Kedi', sourceUrl: 'http://ornek.test' }).success).toBe(false);
    expect(saveGameSchema.safeParse({ title: 'K' }).success).toBe(false);
  });

  it('indirme bağlantısı https olmalı', () => {
    expect(submitLinkVersionSchema.safeParse({ downloadUrl: 'https://ornek.itch.io/oyun' }).success).toBe(
      true,
    );
    for (const bad of ['http://ornek.test/a.zip', 'javascript:alert(1)', 'ftp://ornek.test/a'])
      expect(submitLinkVersionSchema.safeParse({ downloadUrl: bad }).success, bad).toBe(false);
  });
});
