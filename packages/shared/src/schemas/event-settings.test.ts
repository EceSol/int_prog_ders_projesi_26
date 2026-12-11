import { describe, expect, it } from 'vitest';
import { wholeNumber } from './common.js';
import { randomUUID } from 'node:crypto';
import {
  MAX_ORDERED_ITEMS,
  createThemeSchema,
  reorderSchema,
  sponsorSchema,
  updateEventSchema,
  updateQuotaSchema,
  updateSettingsSchema,
  updateStagesSchema,
} from './event-settings.js';
import { dateTimeSchema, optionalDateTimeSchema } from './event-time.js';
import { createEventSchema, themeTokensSchema } from './event.js';

describe('tarih ve saat', () => {
  it('datetime-local değerini İstanbul saati sayar, UTC olarak döndürür', () => {
    expect(dateTimeSchema.parse('2027-03-01T10:00').toISOString()).toBe('2027-03-01T07:00:00.000Z');
    expect(dateTimeSchema.parse('2027-07-15T00:30:15').toISOString()).toBe('2027-07-14T21:30:15.000Z');
  });

  it('sapma ya da Z içeren tarihi olduğu gibi kabul eder', () => {
    expect(dateTimeSchema.parse('2027-03-01T07:00:00Z').toISOString()).toBe('2027-03-01T07:00:00.000Z');
    expect(dateTimeSchema.parse('2027-03-01T10:00:00+03:00').toISOString()).toBe('2027-03-01T07:00:00.000Z');
  });

  it('var olmayan ve biçimi bozuk tarihleri reddeder', () => {
    for (const bad of [
      '',
      '2027-02-31T10:00',
      '2027-13-01T10:00',
      '2027-03-01',
      '01.03.2027 10:00',
      '2027-03-01T25:00',
      '2019-12-31T10:00',
      'yarın',
    ]) {
      expect(dateTimeSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it('saniye 00–59 dışındaysa iki biçimde de reddeder; sonraki dakikaya kaymaz', () => {
    for (const bad of [
      '2027-03-01T10:59:60',
      '2027-03-01T10:00:61',
      '2027-03-01T10:59:60Z',
      '2027-03-01T13:59:60+03:00',
    ]) {
      expect(dateTimeSchema.safeParse(bad).success, bad).toBe(false);
    }
    expect(dateTimeSchema.parse('2027-03-01T10:59:59').toISOString()).toBe('2027-03-01T07:59:59.000Z');
  });

  it('yıl sınırı (2020–2100) İstanbul saatine göre denetlenir; iki biçim aynı sonucu verir', () => {
    // İstanbul saatiyle 2020 başı: UTC'de bir önceki yılın son saatleri olsa da kabul edilir.
    expect(dateTimeSchema.parse('2020-01-01T00:00').toISOString()).toBe('2019-12-31T21:00:00.000Z');
    expect(dateTimeSchema.safeParse('2019-12-31T21:00:00Z').success).toBe(true);
    expect(dateTimeSchema.safeParse('2020-01-01T00:00:00+03:00').success).toBe(true);
    expect(dateTimeSchema.safeParse('2019-12-31T23:59').success).toBe(false);
    expect(dateTimeSchema.safeParse('2019-12-31T20:59:59Z').success).toBe(false);

    // 2101 başı İstanbul'da 2101'dir: UTC'de hâlâ 2100 olsa da reddedilir.
    expect(dateTimeSchema.safeParse('2101-01-01T00:00').success).toBe(false);
    expect(dateTimeSchema.safeParse('2100-12-31T21:00:00Z').success).toBe(false);
    expect(dateTimeSchema.safeParse('2101-01-01T00:00:00+03:00').success).toBe(false);
    expect(dateTimeSchema.safeParse('2100-12-31T23:59').success).toBe(true);
    expect(dateTimeSchema.safeParse('2100-12-31T20:59:59Z').success).toBe(true);
  });

  it('boş bırakılan isteğe bağlı tarih null olur', () => {
    expect(optionalDateTimeSchema.parse('')).toBeNull();
    expect(optionalDateTimeSchema.parse(null)).toBeNull();
    expect(optionalDateTimeSchema.parse('2027-03-01T10:00')).toBeInstanceOf(Date);
  });
});

describe('form değerleri', () => {
  it('boş sayı kutusu sıfır sayılmaz, hata verir', () => {
    const schema = wholeNumber(0, 10);
    expect(schema.parse('7')).toBe(7);
    expect(schema.parse(' 7 ')).toBe(7);
    expect(schema.parse(7)).toBe(7);
    for (const bad of ['', '  ', 'abc', '1.5', '11', '-1', null]) {
      expect(schema.safeParse(bad).success, String(bad)).toBe(false);
    }
  });

  it('binlik ayırıcılı ya da rakam dışı yazım sessizce başka sayıya dönmez, reddedilir', () => {
    const quota = wholeNumber(0, 10_000);
    expect(quota.parse('1000')).toBe(1000);
    // "1.000" Number() ile 1 olurdu; "1,000" ve "1 000" da aynı biçimde yanlış okunabilir.
    for (const bad of ['1.000', '1,000', '1 000', '1e3', '0x10', '+5', '5.0', '٣']) {
      const result = quota.safeParse(bad);
      expect(result.success, bad).toBe(false);
      expect(result.error?.issues[0]?.message, bad).toContain('rakam');
    }
    // Boş alanın mesajı eskisi gibi kalır.
    expect(quota.safeParse('').error?.issues[0]?.message).toBe('Bir sayı gir');
    expect(
      updateQuotaSchema.safeParse({ capacity: '1.000', waitlistCapacity: '8', reason: 'Salon büyüdü' })
        .success,
    ).toBe(false);
  });

  it('etkinlik oluşturmada boş e-posta null, boş kopya seçimi yok sayılır', () => {
    const base = { name: 'Yeni Etkinlik', slug: 'yeni-etkinlik', year: '2028' };
    expect(createEventSchema.parse({ ...base, contactEmail: '', copyFromEventId: '' })).toMatchObject({
      year: 2028,
      contactEmail: null,
      copyFromEventId: undefined,
    });
    expect(createEventSchema.safeParse({ ...base, copyFromEventId: 'kimlik-degil' }).success).toBe(false);
  });

  it('etkinlik güncellemesi en az bir alan ister; kısa adda büyük harf olmaz', () => {
    expect(updateEventSchema.safeParse({}).success).toBe(false);
    expect(updateEventSchema.safeParse({ slug: 'Büyük' }).success).toBe(false);
    expect(updateEventSchema.parse({ name: ' Yeni Ad ' })).toEqual({ name: 'Yeni Ad' });
  });
});

describe('takvim', () => {
  const window = (start: string, end: string) => ({ startsAt: start, endsAt: end });
  const valid = {
    application: window('2027-03-01T10:00', '2027-03-10T10:00'),
    training: window('2027-04-01T10:00', '2027-04-08T10:00'),
    jam: window('2027-04-10T10:00', '2027-04-12T10:00'),
    results: window('2027-04-15T10:00', '2027-04-15T12:00'),
  };

  it('sıralı pencereleri kabul eder; bitişle başlangıcın aynı an olması serbest', () => {
    expect(updateStagesSchema.safeParse(valid).success).toBe(true);
    const touching = { ...valid, training: window('2027-03-10T10:00', '2027-04-08T10:00') };
    expect(updateStagesSchema.safeParse(touching).success).toBe(true);
  });

  it('ters, eşit ve çakışan pencereleri hatalı alanıyla reddeder', () => {
    const paths = (input: unknown) => {
      const result = updateStagesSchema.safeParse(input);
      return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
    };
    expect(paths({ ...valid, jam: window('2027-04-12T10:00', '2027-04-10T10:00') })).toContain('jam.endsAt');
    expect(paths({ ...valid, jam: window('2027-04-10T10:00', '2027-04-10T10:00') })).toContain('jam.endsAt');
    expect(paths({ ...valid, training: window('2027-03-05T10:00', '2027-04-08T10:00') })).toEqual([
      'training.startsAt',
    ]);
    expect(paths({ ...valid, application: undefined })).toEqual(['application']);
  });

  it('kontenjan gerekçesiz ve eksi değerle kaydedilemez', () => {
    expect(
      updateQuotaSchema.safeParse({ capacity: '16', waitlistCapacity: '8', reason: 'Salon büyüdü' }).success,
    ).toBe(true);
    expect(updateQuotaSchema.safeParse({ capacity: 16, waitlistCapacity: 8 }).success).toBe(false);
    expect(
      updateQuotaSchema.safeParse({ capacity: -1, waitlistCapacity: 8, reason: 'Salon büyüdü' }).success,
    ).toBe(false);
  });
});

describe('kurallar', () => {
  it('alan adları küçük harfe çevrilir, tekrarlar atılır, @ içerenler reddedilir', () => {
    expect(updateSettingsSchema.parse({ allowedEmailDomains: ['OGR.Ornek.TR', 'ogr.ornek.tr '] })).toEqual({
      allowedEmailDomains: ['ogr.ornek.tr'],
    });
    expect(updateSettingsSchema.parse({ allowedEmailDomains: 'a.ornek.tr, b.ornek.tr\nc.ornek.tr' })).toEqual(
      {
        allowedEmailDomains: ['a.ornek.tr', 'b.ornek.tr', 'c.ornek.tr'],
      },
    );
    for (const bad of ['@ogr.ornek.tr', 'kisi@ornek.tr', 'tekparca', 'a b.tr', '-x.tr', 'x..tr']) {
      expect(updateSettingsSchema.safeParse({ allowedEmailDomains: [bad] }).success, bad).toBe(false);
    }
  });

  it('eşitlik bozucular sıralı ve tekrarsız olmalı', () => {
    expect(updateSettingsSchema.parse({ tieBreakers: 'gpa,priority' })).toEqual({
      tieBreakers: ['gpa', 'priority'],
    });
    expect(updateSettingsSchema.safeParse({ tieBreakers: ['gpa', 'gpa'] }).success).toBe(false);
    expect(updateSettingsSchema.safeParse({ tieBreakers: ['rastgele'] }).success).toBe(false);
  });

  it('sınırlar veritabanı kısıtlarıyla aynı', () => {
    const fails = (patch: Record<string, unknown>) => !updateSettingsSchema.safeParse(patch).success;
    expect(fails({ evaluatorsPerApplication: 0 })).toBe(true);
    expect(fails({ invitationHours: 0 })).toBe(true);
    expect(fails({ minResponseHours: 0 })).toBe(true);
    expect(fails({ scoreThreshold: 101 })).toBe(true);
    expect(fails({ attendanceThreshold: -1 })).toBe(true);
    expect(fails({ lateCountsAsPercent: 101 })).toBe(true);
    expect(fails({ teamCount: 0 })).toBe(true);
    expect(fails({ programmersPerTeam: 0, designersPerTeam: 0 })).toBe(true);
    expect(fails({ priorityClassPoints: -1 })).toBe(true);
    expect(fails({})).toBe(true);
    expect(fails({ teamCount: 1, programmersPerTeam: 0, designersPerTeam: 1 })).toBe(false);
  });

  it('sıralı tarih kuralları: yedek daveti < son yanıt, oylama başı < sonu', () => {
    expect(
      updateSettingsSchema.safeParse({
        lastWaitlistInviteAt: '2027-04-01T10:00',
        lastResponseAt: '2027-04-01T10:00',
      }).success,
    ).toBe(false);
    expect(
      updateSettingsSchema.safeParse({
        lastWaitlistInviteAt: '2027-03-30T10:00',
        lastResponseAt: '2027-04-01T10:00',
      }).success,
    ).toBe(true);
    expect(
      updateSettingsSchema.safeParse({ votingStartsAt: '2027-05-02T10:00', votingEndsAt: '2027-05-01T10:00' })
        .success,
    ).toBe(false);
    expect(updateSettingsSchema.parse({ juryResultsAt: '' })).toEqual({ juryResultsAt: null });
  });

  it('onay kutusu "true" ve "false" metniyle gelir', () => {
    expect(updateSettingsSchema.parse({ showWaitlistRank: 'true' })).toEqual({ showWaitlistRank: true });
    expect(updateSettingsSchema.parse({ showWaitlistRank: 'false' })).toEqual({ showWaitlistRank: false });
    expect(updateSettingsSchema.safeParse({ showWaitlistRank: 'belki' }).success).toBe(false);
  });
});

describe('tema', () => {
  const tokens = {
    primary: '#112233',
    accent: '#445566',
    background: '#778899',
    font: 'atkinson',
    layout: 'poster',
    sections: ['faq', 'about'],
  };

  it('bölüm sırası korunur; formdaki virgüllü metin diziye çevrilir', () => {
    expect(themeTokensSchema.parse(tokens).sections).toEqual(['faq', 'about']);
    expect(themeTokensSchema.parse({ ...tokens, sections: 'faq,about,people' }).sections).toEqual([
      'faq',
      'about',
      'people',
    ]);
    expect(themeTokensSchema.parse({ ...tokens, sections: '' }).sections).toEqual([]);
  });

  it('aynı bölüm iki kez, bilinmeyen bölüm ve CSS sızdıran renk reddedilir', () => {
    expect(themeTokensSchema.safeParse({ ...tokens, sections: ['faq', 'faq'] }).success).toBe(false);
    expect(themeTokensSchema.safeParse({ ...tokens, sections: ['bilinmeyen'] }).success).toBe(false);
    expect(themeTokensSchema.safeParse({ ...tokens, primary: '#112233;x:y' }).success).toBe(false);
  });

  it('görsel kimlikleri isteğe bağlıdır ve boş değer null olur', () => {
    expect(createThemeSchema.parse({ ...tokens, logoFileId: '' })).toMatchObject({
      logoFileId: null,
      coverFileId: null,
      backgroundFileId: null,
    });
    expect(createThemeSchema.safeParse({ ...tokens, logoFileId: 'kimlik-degil' }).success).toBe(false);
  });
});

describe('sponsor', () => {
  it('formdaki tutar lira olarak yazılır, kuruşa çevrilir; JSON sayısı kuruştur', () => {
    const parse = (amountKurus: unknown) =>
      sponsorSchema.parse({ name: 'Örnek Firma', amountKurus }).amountKurus;
    expect(parse('1500')).toBe(150000);
    expect(parse('1500,5')).toBe(150050);
    expect(parse('1500.75')).toBe(150075);
    expect(parse('')).toBeNull();
    expect(parse(150000)).toBe(150000);
    expect(parse(undefined)).toBeNull();
  });

  it('baştaki ve sondaki boşluk atılır; araya girmiş boşluk başka tutara dönmez, hata verir', () => {
    const parse = (amountKurus: unknown) => sponsorSchema.safeParse({ name: 'Örnek Firma', amountKurus });
    expect(parse(' 1500 ').data?.amountKurus).toBe(150000);
    expect(parse('  ').data?.amountKurus).toBeNull();
    // "15 00" eskiden sessizce 1500 TL olarak kaydedilirdi.
    for (const bad of ['15 00', '1 500', '15\t00', '1500 ,50']) {
      expect(parse(bad).success, bad).toBe(false);
    }
  });

  it('bozuk tutar, eksi tutar, ondalık kuruş ve http bağlantı reddedilir', () => {
    for (const amountKurus of ['1.500,50', '-5', 'çok', '12,345', 10.5, -1]) {
      expect(sponsorSchema.safeParse({ name: 'Örnek Firma', amountKurus }).success, String(amountKurus)).toBe(
        false,
      );
    }
    expect(sponsorSchema.safeParse({ name: 'Örnek Firma', websiteUrl: 'http://ornek.test' }).success).toBe(
      false,
    );
    expect(sponsorSchema.parse({ name: 'Örnek Firma', websiteUrl: '' }).websiteUrl).toBeNull();
    expect(sponsorSchema.parse({ name: 'Örnek Firma', websiteUrl: 'https://ornek.test' }).websiteUrl).toBe(
      'https://ornek.test',
    );
  });
});

describe('sıralama isteği', () => {
  it('ekleme sınırı sıralama sınırıyla aynıdır; sınıra kadar kabul, üstü reddedilir', () => {
    expect(MAX_ORDERED_ITEMS).toBe(200);
    const ids = (count: number) => Array.from({ length: count }, () => randomUUID());
    expect(reorderSchema.safeParse({ ids: ids(MAX_ORDERED_ITEMS) }).success).toBe(true);
    expect(reorderSchema.safeParse({ ids: ids(MAX_ORDERED_ITEMS + 1) }).success).toBe(false);
    const [first] = ids(1);
    expect(reorderSchema.safeParse({ ids: [first, first] }).success).toBe(false);
  });
});
