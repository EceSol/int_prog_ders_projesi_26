import { passwordSchema } from '@gamejam/shared';
import { hashPassword } from '../modules/auth/password.js';
import { createDb, createPool } from './client.js';
import {
  accounts,
  categoryQuotas,
  eventRoles,
  events,
  eventSettings,
  eventStages,
  users,
} from './schema/index.js';
import { insertDefaultInputTypes } from '../modules/teams/creative-input-defaults.js';

/**
 * Geliştirme için örnek veri. Bütün kişiler uydurmadır; gerçek öğrenci verisi kullanılmaz.
 * Var olan veriye dokunmaz: veritabanında kullanıcı varsa çalışmaz.
 */
const PEOPLE = [
  { email: 'yonetici@ornek.test', name: 'Deniz Yönetici', isAdmin: true, role: undefined },
  { email: 'organizator@ornek.test', name: 'Ekin Organizatör', isAdmin: false, role: 'organizer' },
  { email: 'egitmen@ornek.test', name: 'Umut Eğitmen', isAdmin: false, role: 'instructor' },
  { email: 'yardimci@ornek.test', name: 'Derya Yardımcı', isAdmin: false, role: 'assistant' },
  { email: 'juri@ornek.test', name: 'Toprak Jüri', isAdmin: false, role: 'jury' },
] as const;

const { DATABASE_URL, SEED_PASSWORD } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL tanımlı değil');
const password = passwordSchema.safeParse(SEED_PASSWORD);
if (!password.success) throw new Error('SEED_PASSWORD en az 12 karakter olmalı (.env)');

const days = (count: number) => new Date(Date.now() + count * 24 * 60 * 60 * 1000);
const pool = createPool(DATABASE_URL);
try {
  const passwordHash = await hashPassword(password.data);
  await createDb(pool).transaction(async (tx) => {
    if ((await tx.select({ id: users.id }).from(users).limit(1)).length > 0) {
      throw new Error('Veritabanı boş değil, örnek veri eklenmedi.');
    }
    const [event] = await tx
      .insert(events)
      .values({
        slug: 'ornek-game-jam',
        name: 'Örnek Oyun Kampı ve Game Jam',
        year: new Date().getFullYear(),
        description: 'Geliştirme için örnek etkinlik.',
        location: 'Balıkesir',
        status: 'published',
        publishedAt: new Date(),
      })
      .returning({ id: events.id });
    if (!event) throw new Error('Etkinlik eklenemedi');
    await tx.insert(eventSettings).values({ eventId: event.id, allowedEmailDomains: ['ogr.ornek.test'] });
    await insertDefaultInputTypes(tx, event.id);
    await tx.insert(categoryQuotas).values([
      { eventId: event.id, category: 'programmer', capacity: 16, waitlistCapacity: 8 },
      { eventId: event.id, category: 'designer', capacity: 8, waitlistCapacity: 4 },
    ]);
    await tx.insert(eventStages).values([
      { eventId: event.id, stage: 'application', startsAt: days(-3), endsAt: days(14) },
      { eventId: event.id, stage: 'training', startsAt: days(30), endsAt: days(37) },
      { eventId: event.id, stage: 'jam', startsAt: days(38), endsAt: days(40) },
      { eventId: event.id, stage: 'results', startsAt: days(41), endsAt: days(42) },
    ]);
    for (const { role, ...person } of PEOPLE) {
      const [user] = await tx
        .insert(users)
        .values({ ...person, status: 'active', emailVerified: true })
        .returning({ id: users.id });
      if (!user) throw new Error('Kullanıcı eklenemedi');
      await tx
        .insert(accounts)
        .values({ userId: user.id, accountId: user.id, providerId: 'credential', password: passwordHash });
      if (role) await tx.insert(eventRoles).values({ eventId: event.id, userId: user.id, role });
    }
  });
  console.log(`Örnek veri eklendi: ${PEOPLE.map((person) => person.email).join(', ')}`);
} finally {
  await pool.end();
}
