// Aplica um arquivo SQL numa transação: node scripts/run-sql.js ../db/migrations/002_regulacao.sql
// Usa DATABASE_URL (pooler em modo sessão, porta 5432).
const { Client } = require('pg');
const fs = require('fs');

(async () => {
  const file = process.argv[2];
  if (!file || !process.env.DATABASE_URL) throw new Error('uso: DATABASE_URL=... node scripts/run-sql.js <arquivo.sql>');
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query('BEGIN');
    await c.query(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    await c.query('COMMIT');
    console.log(`ok: ${file}`);
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => { console.error('ERRO:', e.message); process.exit(1); });
