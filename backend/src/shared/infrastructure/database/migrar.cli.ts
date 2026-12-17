/* Migração avulsa (Job do Kubernetes / CI): DATABASE_URL e MIGRATIONS_DIR do ambiente. */
import { Pool } from 'pg';
import { resolve } from 'node:path';
import { aplicarMigrations } from './migrador';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL não definida');
  const pool = new Pool({ connectionString: url, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined });
  try {
    const feitas = await aplicarMigrations(pool, resolve(process.env.MIGRATIONS_DIR ?? '../db/migrations'));
    console.log(feitas.length ? `aplicadas: ${feitas.join(', ')}` : 'banco em dia');
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
