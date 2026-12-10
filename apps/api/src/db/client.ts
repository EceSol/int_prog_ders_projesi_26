import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema/index.js';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** Hem doğrudan bağlantıyla hem açık bir transaction içinde çalışabilen sorgular için. */
export type DbOrTx = Db | Tx;

export const DB = Symbol('DB');
export const PG_POOL = Symbol('PG_POOL');

export const createPool = (connectionString: string) => new Pool({ connectionString, max: 20 });
export const createDb = (pool: Pool): Db => drizzle(pool, { schema, casing: 'snake_case' });
