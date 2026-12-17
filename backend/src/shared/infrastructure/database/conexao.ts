import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { drizzle, NodePgDatabase, NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import { PgDatabase } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import { Configuracao } from '../config/configuracao';
import * as schema from './schema';

export type Schema = typeof schema;
/** Banco ou transação: os dois têm a mesma API do Drizzle. */
export type Executor = PgDatabase<NodePgQueryResultHKT, Schema>;

/** Pool de conexões + instância Drizzle. Único lugar que conhece `pg`. */
@Injectable()
export class ConexaoBanco implements OnModuleDestroy {
  readonly pool: Pool;
  readonly db: NodePgDatabase<Schema>;

  constructor(cfg: Configuracao) {
    this.pool = new Pool({
      connectionString: cfg.v.DATABASE_URL,
      max: cfg.v.DATABASE_POOL_MAX,
      ssl: cfg.v.DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
      application_name: 'gestao-fila-backend',
    });
    this.db = drizzle(this.pool, { schema, casing: 'snake_case' });
  }

  async onModuleDestroy() {
    await this.pool.end();
  }
}
