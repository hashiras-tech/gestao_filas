import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { Pool, PoolClient } from 'pg';
import { Db } from './core/db';

const MIGRATIONS_DIR = process.env.MIGRATIONS_DIR ?? join(__dirname, '..', '..', 'db', 'migrations');

/** Pool `pg` exposto como a interface `Db` do núcleo; aplica as migrations SQL de db/migrations no boot. */
@Injectable()
export class Database implements Db, OnApplicationBootstrap, OnModuleDestroy {
  private log = new Logger('Database');
  private pool = new Pool({ connectionString: process.env.DATABASE_URL ?? 'postgres://sus:sus@localhost:5433/gestao_fila' });

  query<T>(sql: string, args: unknown[] = []): Promise<T[]> {
    return this.pool.query(sql, args).then((r) => r.rows as T[]);
  }

  async tx<T>(fn: (db: Db) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const r = await fn(Database.cliente(client));
      await client.query('COMMIT');
      return r;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  private static cliente(c: PoolClient): Db {
    return {
      query: (sql, args = []) => c.query(sql, args).then((r) => r.rows),
      tx: (fn) => fn(Database.cliente(c)), // já dentro da transação
    };
  }

  async onApplicationBootstrap() {
    await this.query(`CREATE TABLE IF NOT EXISTS schema_migrations (nome text PRIMARY KEY, aplicada_em timestamptz DEFAULT now())`);
    const feitas = new Set((await this.query<{ nome: string }>(`SELECT nome FROM schema_migrations`)).map((r) => r.nome));
    for (const nome of readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort()) {
      if (feitas.has(nome)) continue;
      this.log.log(`aplicando ${nome}`);
      await this.tx(async (db) => {
        await db.query(readFileSync(join(MIGRATIONS_DIR, nome), 'utf8').replace(/^﻿/, ''));
        await db.query(`INSERT INTO schema_migrations (nome) VALUES ($1)`, [nome]);
      });
    }
    await this.primeiroGestor();
  }

  /** Banco sem usuários: cria o gestor inicial com a senha de GESTOR_SENHA (obrigatória em produção). */
  private async primeiroGestor() {
    const [{ n }] = await this.query<{ n: number }>(`SELECT COUNT(*)::int AS n FROM usuario`);
    if (n > 0) return;
    const senha = process.env.GESTOR_SENHA ?? (process.env.NODE_ENV === 'production' ? '' : 'gestor123');
    if (senha.length < 8) throw new Error('Defina GESTOR_SENHA (mínimo 8 caracteres) para criar o primeiro usuário');
    await this.query(`INSERT INTO usuario (login, nome, perfil, papel_id, senha_hash)
      SELECT 'gestor', 'Gerência de Regulação', 'GESTOR', p.id, crypt($1, gen_salt('bf', 10)) FROM papel p WHERE p.codigo = 'GESTOR'`, [senha]);
    this.log.warn('usuário inicial "gestor" criado');
  }

  onModuleDestroy() { return this.pool.end(); }
}
