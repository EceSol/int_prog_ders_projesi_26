import { PostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';
import { runMigrations } from '../../src/db/migrate.js';

declare module 'vitest' {
  interface ProvidedContext {
    databaseServerUrl: string;
  }
}

export const TEMPLATE_DATABASE = 'gamejam_template';

/** Testler sahte değil gerçek PostgreSQL'le çalışır. Her test dosyası bu şablonun ayrı bir kopyasını alır. */
export default async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer('postgres:18-alpine')
    .withDatabase(TEMPLATE_DATABASE)
    .start();
  await runMigrations(container.getConnectionUri());
  const serverUrl = new URL(container.getConnectionUri());
  serverUrl.pathname = '/postgres';
  project.provide('databaseServerUrl', serverUrl.href);
  return async () => {
    await container.stop();
  };
}
