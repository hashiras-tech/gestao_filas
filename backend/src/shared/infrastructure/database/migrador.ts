import { Logger } from '@nestjs/common';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Pool } from 'pg';

/**
 * Aplica db/migrations/*.sql em ordem, uma vez cada (tabela schema_migrations), cada uma em sua transação.
 * Um advisory lock evita duas réplicas migrando ao mesmo tempo (vários pods no EKS).
 */
export async function aplicarMigrations(pool: Pool, dir: string, log = new Logger('Migrations')): Promise<string[]> {
  const c = await pool.connect();
  const aplicadas: string[] = [];
  try {
    await c.query(`SELECT pg_advisory_lock(hashtext('gestao_fila_migrations'))`);
    await c.query(`CREATE TABLE IF NOT EXISTS schema_migrations (nome text PRIMARY KEY, aplicada_em timestamptz DEFAULT now())`);
    const feitas = new Set((await c.query<{ nome: string }>(`SELECT nome FROM schema_migrations`)).rows.map((r) => r.nome));
    for (const nome of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      if (feitas.has(nome)) continue;
      log.log(`aplicando ${nome}`);
      await c.query('BEGIN');
      try {
        await c.query(readFileSync(join(dir, nome), 'utf8').replace(/^﻿/, ''));
        await c.query(`INSERT INTO schema_migrations (nome) VALUES ($1)`, [nome]);
        await c.query('COMMIT');
        aplicadas.push(nome);
      } catch (e) {
        await c.query('ROLLBACK');
        throw new Error(`migration ${nome} falhou: ${(e as Error).message}`);
      }
    }
  } finally {
    await c.query(`SELECT pg_advisory_unlock(hashtext('gestao_fila_migrations'))`).catch(() => undefined);
    c.release();
  }
  return aplicadas;
}
