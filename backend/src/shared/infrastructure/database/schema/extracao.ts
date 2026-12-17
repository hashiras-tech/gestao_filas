import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgTable, smallint, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { anexo, guia } from './guias';
import { usuario } from './identidade';

/** Guias lidas pela IA (extrator na DGX) aguardando revisão humana. */
export const guiaRascunho = pgTable(
  'guia_rascunho',
  {
    id: uuid().defaultRandom().primaryKey(),
    loteId: uuid('lote_id'),
    anexoId: text('anexo_id').notNull().references(() => anexo.id),
    nomeArquivo: text('nome_arquivo'),
    caixa: varchar({ length: 30 }),
    status: varchar({ length: 12 }).default('PENDENTE').notNull(),
    tentativas: smallint().default(0).notNull(),
    iniciadoEm: timestamp('iniciado_em', { withTimezone: true, mode: 'date' }),
    processadoEm: timestamp('processado_em', { withTimezone: true, mode: 'date' }),
    dados: jsonb().$type<Record<string, unknown>>(),
    /** Valores finais revisados pelo digitador (rótulo para medir acerto e treinar o leitor). Migration 010. */
    dadosConfirmados: jsonb('dados_confirmados').$type<Record<string, string>>(),
    modelo: text(),
    erro: text(),
    criadoPor: integer('criado_por').references(() => usuario.id),
    criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    confirmadoPor: integer('confirmado_por').references(() => usuario.id),
    confirmadoEm: timestamp('confirmado_em', { withTimezone: true, mode: 'date' }),
    guiaId: uuid('guia_id').references(() => guia.id),
  },
  (t) => [
    index('guia_rascunho_lote_idx').on(t.loteId, t.criadoEm),
    check(
      'guia_rascunho_status_chk',
      sql`${t.status} IN ('PENDENTE','PROCESSANDO','EXTRAIDO','FALHA','CONFIRMADO','DESCARTADO')`,
    ),
  ],
);

/** Batimento do extrator (linha única id=1). */
export const extratorEstado = pgTable('extrator_estado', {
  id: smallint().default(1).primaryKey(),
  vistoEm: timestamp('visto_em', { withTimezone: true, mode: 'date' }),
  modelo: text(),
});
