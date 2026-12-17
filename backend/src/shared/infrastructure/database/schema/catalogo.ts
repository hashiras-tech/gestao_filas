import { sql } from 'drizzle-orm';
import { boolean, index, integer, numeric, pgTable, primaryKey, serial, text, timestamp, varchar } from 'drizzle-orm/pg-core';
import { especialidade } from './cadastros';

export const sigtapGrupo = pgTable('sigtap_grupo', {
  codigo: varchar({ length: 2 }).primaryKey(),
  nome: text().notNull(),
});

export const sigtapSubgrupo = pgTable('sigtap_subgrupo', {
  codigo: varchar({ length: 4 }).primaryKey(),
  grupo: varchar({ length: 2 }).notNull(),
  nome: text().notNull(),
});

/** Tabela oficial do SUS (carga mensal + conferência pelo web service SOAP). */
export const sigtap = pgTable(
  'sigtap',
  {
    codigo: varchar({ length: 10 }).primaryKey(),
    nome: varchar().notNull(),
    valor: numeric({ precision: 12, scale: 2, mode: 'number' }).notNull(),
    grupo: varchar({ length: 2 }),
    subgrupo: varchar({ length: 4 }),
    forma: varchar({ length: 6 }),
    instrumentos: text().array().default(sql`'{}'::text[]`).notNull(),
    competencia: varchar({ length: 6 }),
    valorAmbulatorial: numeric('valor_ambulatorial', { precision: 12, scale: 2, mode: 'number' }).default(0).notNull(),
    valorHospitalar: numeric('valor_hospitalar', { precision: 12, scale: 2, mode: 'number' }).default(0).notNull(),
  },
  (t) => [index('sigtap_nome_idx').using('gin', sql`to_tsvector('portuguese'::regconfig, (${t.nome})::text)`)],
);

export const cid = pgTable('cid', {
  codigo: varchar({ length: 4 }).primaryKey(),
  nome: text().notNull(),
});

export const sigtapCid = pgTable(
  'sigtap_cid',
  {
    procedimento: varchar({ length: 10 }).notNull(),
    cid: varchar({ length: 4 }).notNull(),
    principal: boolean().default(false).notNull(),
  },
  (t) => [primaryKey({ columns: [t.procedimento, t.cid], name: 'sigtap_cid_pkey' }), index('sigtap_cid_cid_idx').on(t.cid)],
);

/** Catálogo do município: os procedimentos SIGTAP que a regulação trabalha. */
export const procedimento = pgTable('procedimento', {
  id: serial().primaryKey(),
  nome: varchar().notNull(),
  tipo: varchar({ length: 10 }).notNull(),
  especialidadeId: integer('especialidade_id').notNull().references(() => especialidade.id),
  sigtapCodigo: varchar('sigtap_codigo', { length: 10 }).notNull(),
  valor: numeric({ precision: 12, scale: 2, mode: 'number' }).default(0).notNull(),
  valorManual: boolean('valor_manual').default(false).notNull(),
  sigtapSyncEm: timestamp('sigtap_sync_em', { withTimezone: true, mode: 'date' }),
  sigtapStatus: varchar('sigtap_status', { length: 20 }),
});
