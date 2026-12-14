import { passwordSchema } from '@gamejam/shared';
import { hashPassword } from '../modules/auth/password.js';
import { createDb, createPool } from './client.js';
import {
  accounts,
  categoryQuotas,
  departments,
  eventRoles,
  events,
  eventSettings,
  eventStages,
  faculties,
  formFields,
  formVersions,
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

/** Başvuru formundaki fakülte ve bölüm seçimi için örnek liste: kurum adlarıdır, kişi verisi değildir. */
const FACULTIES: Record<string, string[]> = {
  'Mühendislik Fakültesi': [
    'Bilgisayar Mühendisliği',
    'Yazılım Mühendisliği',
    'Elektrik-Elektronik Mühendisliği',
    'Endüstri Mühendisliği',
    'Makine Mühendisliği',
  ],
  'Fen-Edebiyat Fakültesi': ['Matematik', 'Fizik', 'Türk Dili ve Edebiyatı', 'Psikoloji'],
  'İktisadi ve İdari Bilimler Fakültesi': ['İşletme', 'İktisat', 'Yönetim Bilişim Sistemleri'],
  'Güzel Sanatlar Fakültesi': ['Grafik Tasarımı', 'Resim'],
  'Meslek Yüksekokulu': ['Bilgisayar Programcılığı', 'Grafik Tasarımı'],
};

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
    for (const [facultyName, departmentNames] of Object.entries(FACULTIES)) {
      const [faculty] = await tx
        .insert(faculties)
        .values({ name: facultyName })
        .returning({ id: faculties.id });
      if (!faculty) throw new Error('Fakülte eklenemedi');
      await tx.insert(departments).values(departmentNames.map((name) => ({ facultyId: faculty.id, name })));
    }
    // Örnek ek sorular: başvuru formunda "Etkinliğe özel sorular" olarak görünür.
    const [form] = await tx
      .insert(formVersions)
      .values({ eventId: event.id, version: 1, isActive: true })
      .returning({ id: formVersions.id });
    if (!form) throw new Error('Form sürümü eklenemedi');
    await tx.insert(formFields).values([
      {
        eventId: event.id,
        formVersionId: form.id,
        key: 'oyun_motoru',
        label: 'En rahat kullandığın oyun motoru hangisi?',
        type: 'select',
        required: true,
        options: ['Unity', 'Godot', 'Unreal Engine', 'Başka', 'Henüz kullanmadım'],
        position: 0,
      },
      {
        eventId: event.id,
        formVersionId: form.id,
        key: 'onceki_game_jam',
        label: 'Daha önce bir game jam’e katıldın mı?',
        helpText: 'Katıldıysan kısaca nerede ve ne zaman olduğunu yaz.',
        type: 'long_text',
        required: false,
        position: 1,
      },
    ]);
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
