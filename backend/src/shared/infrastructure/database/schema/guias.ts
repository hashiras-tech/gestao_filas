import { sql } from 'drizzle-orm';
import {
  AnyPgColumn, check, date, index, integer, pgSequence, pgTable, primaryKey, smallint, text, timestamp, uniqueIndex, uuid, varchar,
} from 'drizzle-orm/pg-core';
import { prestador, unidadeSaude } from './cadastros';
import { procedimento } from './catalogo';
import { bytea } from './tipos';

export const guiaNumeroSeq = pgSequence('guia_numero_seq', { startWith: 100000 });

export const paciente = pgTable(
  'paciente',
  {
    id: uuid().defaultRandom().primaryKey(),
    nome: varchar().notNull(),
    /** Identificação: CPF OU CNS, basta um dos dois (CHECK `paciente_cpf_ou_cns_chk`, migration 014). Ambos únicos. */
    cpf: varchar({ length: 11 }).unique('paciente_cpf_key'),
    /** Único quando preenchido (índice parcial `paciente_cns_unico`). */
    cns: varchar({ length: 15 }),
    nascimento: date({ mode: 'string' }).notNull(),
    telefone: varchar(),
    nomeMae: varchar('nome_mae'),
  },
  (t) => [
    index('paciente_cns_idx').on(t.cns),
    uniqueIndex('paciente_cns_unico').on(t.cns).where(sql`${t.cns} IS NOT NULL`),
    check('paciente_cpf_ou_cns_chk', sql`${t.cpf} IS NOT NULL OR ${t.cns} IS NOT NULL`),
  ],
);

export const guia = pgTable(
  'guia',
  {
    id: uuid().defaultRandom().primaryKey(),
    numero: varchar({ length: 20 }).notNull().unique('guia_numero_key'),
    pacienteId: uuid('paciente_id').notNull().references(() => paciente.id),
    unidadeId: integer('unidade_id').notNull().references(() => unidadeSaude.id),
    procedimentoId: integer('procedimento_id').notNull().references(() => procedimento.id),
    cid: varchar({ length: 4 }),
    prioridade: smallint(),
    dataSolicitacao: date('data_solicitacao', { mode: 'string' }).notNull(),
    dataEntrada: date('data_entrada', { mode: 'string' }).notNull(),
    status: varchar({ length: 20 }).default('AGUARDANDO_ANALISE').notNull(),
    medico: varchar(),
    caixa: varchar({ length: 30 }),
    /** "anexo:<id>" para arquivo guardado pelo sistema. */
    anexoUrl: varchar('anexo_url'),
    criadoEm: timestamp('criado_em', { mode: 'date' }).defaultNow().notNull(),
    origem: varchar({ length: 7 }).default('DIGITAL').notNull(),
    duplicadaDe: uuid('duplicada_de').references((): AnyPgColumn => guia.id),
    prestadorId: integer('prestador_id').references(() => prestador.id),
    regulador: varchar(),
    reguladoEm: timestamp('regulado_em', { withTimezone: true, mode: 'date' }),
    statusEm: timestamp('status_em', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (t) => [
    index('guia_fila_idx').on(t.status, t.procedimentoId, t.prioridade, t.dataEntrada),
    check('guia_status_chk', sql`${t.status} IN ('AGUARDANDO_ANALISE','AGUARDANDO_VAGA','AGENDADO','ENCERRADO','DEVOLVIDO','INDEFERIDO')`),
    check('guia_origem_chk', sql`${t.origem} IN ('ACERVO','DIGITAL')`),
  ],
);

export const guiaHistorico = pgTable(
  'guia_historico',
  {
    id: uuid().defaultRandom().primaryKey(),
    /** varchar por legado (protótipo); guarda o uuid da guia. */
    guiaId: varchar('guia_id').notNull(),
    status: varchar({ length: 20 }).notNull(),
    usuario: varchar().notNull(),
    observacao: varchar(),
    data: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    tipo: varchar({ length: 10 }).default('STATUS').notNull(),
    prioridade: smallint(),
    justificativa: text(),
  },
  (t) => [index('guia_historico_guia_idx').on(t.guiaId)],
);

export const guiaLink = pgTable(
  'guia_link',
  {
    id: uuid().defaultRandom().primaryKey(),
    guiaId: uuid('guia_id').notNull().references(() => guia.id, { onDelete: 'cascade' }),
    url: text().notNull(),
    descricao: text(),
    criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (t) => [index('guia_link_guia_idx').on(t.guiaId)],
);

/**
 * Arquivo guardado pelo sistema. Desde a migration 006, `dados` fica NULL e o conteúdo vai em `anexo_parte`
 * (partes de 256 KB): instruções SQL grandes derrubavam a conexão com o pooler do Supabase.
 */
export const anexo = pgTable('anexo', {
  id: text().primaryKey(),
  mime: text().notNull(),
  /** Formato antigo (arquivo inteiro numa linha). NULL = conteúdo em anexo_parte. */
  dados: bytea('dados'),
  criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).defaultNow(),
  tamanho: integer(),
  nome: text(),
  /** Captura pelo celular que trouxe o arquivo (migration 005). */
  capturaId: uuid('captura_id'),
});

export const anexoParte = pgTable(
  'anexo_parte',
  {
    anexoId: text('anexo_id').notNull().references(() => anexo.id, { onDelete: 'cascade' }),
    ordem: integer().notNull(),
    dados: bytea('dados').notNull(),
  },
  (t) => [primaryKey({ columns: [t.anexoId, t.ordem], name: 'anexo_parte_pkey' })],
);

/** Várias imagens por guia (migration 005). `origem`: UPLOAD (computador) ou CELULAR (captura por QR). */
export const guiaAnexo = pgTable(
  'guia_anexo',
  {
    id: uuid().defaultRandom().primaryKey(),
    guiaId: uuid('guia_id').notNull().references(() => guia.id, { onDelete: 'cascade' }),
    anexoId: text('anexo_id').notNull().references(() => anexo.id),
    descricao: text(),
    origem: varchar({ length: 10 }).default('UPLOAD').notNull(),
    usuario: text(),
    criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  },
  (t) => [index('guia_anexo_guia_idx').on(t.guiaId)],
);

