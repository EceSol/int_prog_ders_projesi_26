import { passwordSchema } from '@gamejam/shared';
import 'reflect-metadata';
import { hashPassword } from '../modules/auth/password.js';
import { LocalFileStorage } from '../modules/files/file-storage.js';
import { createDb, createPool } from './client.js';
import { insertDemoData } from './demo-data.js';

const { DATABASE_URL, SEED_PASSWORD, STORAGE_DIR = './storage' } = process.env;
if (!DATABASE_URL) throw new Error('DATABASE_URL tanımlı değil');
const password = passwordSchema.safeParse(SEED_PASSWORD);
if (!password.success) throw new Error('SEED_PASSWORD en az 12 karakter olmalı (.env)');

const pool = createPool(DATABASE_URL);
try {
  const storage = new LocalFileStorage({ STORAGE_DIR });
  await storage.onModuleInit();
  const added = await insertDemoData(createDb(pool), storage, await hashPassword(password.data));
  console.log(added.length ? 'Eklenen örnek kayıtlar: ' + added.join(', ') : 'Örnek kayıtlar zaten var.');
} finally {
  await pool.end();
}
