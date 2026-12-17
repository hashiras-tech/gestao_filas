import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client, Pool } from 'pg';
import { aplicarMigrations } from '../../src/shared/infrastructure/database/migrador';

export const DIR_MIGRATIONS = process.env.MIGRATIONS_DIR ?? join(__dirname, '..', '..', '..', 'db', 'migrations');
const ADMIN = () => process.env.TEST_ADMIN_URL ?? 'postgres://sus:sus@localhost:5433/postgres';

const urlPara = (banco: string) => {
  const u = new URL(ADMIN());
  u.pathname = `/${banco}`;
  return u.toString();
};

/** Nome do template muda quando qualquer migration muda: banco de teste sempre com o schema atual. */
function nomeDoTemplate(): string {
  const h = createHash('sha256');
  for (const f of readdirSync(DIR_MIGRATIONS).filter((x) => x.endsWith('.sql')).sort()) {
    h.update(f).update(readFileSync(join(DIR_MIGRATIONS, f)));
  }
  return `gestao_tpl_${h.digest('hex').slice(0, 12)}`;
}

/**
 * Cria (se preciso) o template migrado e um banco descartável copiado dele. Seguro com execuções paralelas
 * (vários agentes/CI): advisory lock no servidor durante a criação.
 */
export async function criarBancoDeTeste(): Promise<{ url: string; nome: string }> {
  const admin = new Client({ connectionString: ADMIN() });
  await admin.connect();
  const tpl = nomeDoTemplate();
  const nome = `gestao_test_${Date.now()}_${randomBytes(3).toString('hex')}`;
  try {
    await admin.query(`SELECT pg_advisory_lock(hashtext('gestao_fila_template'))`);
    const { rowCount } = await admin.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [tpl]);
    if (!rowCount) {
      await admin.query(`CREATE DATABASE ${tpl}`);
      const pool = new Pool({ connectionString: urlPara(tpl), max: 1 });
      try {
        await aplicarMigrations(pool, DIR_MIGRATIONS, { log: () => undefined } as never);
      } catch (e) {
        await pool.end();
        await admin.query(`DROP DATABASE IF EXISTS ${tpl}`);
        throw e;
      }
      await pool.end();
    }
    await admin.query(`CREATE DATABASE ${nome} TEMPLATE ${tpl}`);
  } finally {
    await admin.query(`SELECT pg_advisory_unlock(hashtext('gestao_fila_template'))`).catch(() => undefined);
    await admin.end();
  }
  return { url: urlPara(nome), nome };
}

export async function apagarBancoDeTeste(nome: string) {
  if (!/^gestao_test_\w+$/.test(nome)) return;
  const admin = new Client({ connectionString: ADMIN() });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${nome} WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}
