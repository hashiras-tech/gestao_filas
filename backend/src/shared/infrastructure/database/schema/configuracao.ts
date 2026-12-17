import { bigserial, index, integer, jsonb, numeric, pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core';

export const parametro = pgTable('parametro', {
  chave: text().primaryKey(),
  valor: text().notNull(),
});

export const orcamento = pgTable('orcamento', {
  id: integer().primaryKey(),
  tetoMac: numeric('teto_mac', { precision: 14, scale: 2, mode: 'number' }).notNull(),
  atencaoEspecializada: numeric('atencao_especializada', { precision: 14, scale: 2, mode: 'number' }).notNull(),
  faec: numeric({ precision: 14, scale: 2, mode: 'number' }).notNull(),
  comprometido: numeric({ precision: 14, scale: 2, mode: 'number' }).notNull(),
});

/** Só-inserção: gatilhos no banco impedem UPDATE, DELETE e TRUNCATE (migration 004). */
export const auditoria = pgTable(
  'auditoria',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    em: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    usuarioId: integer('usuario_id'),
    usuarioNome: text('usuario_nome'),
    acao: varchar({ length: 30 }).notNull(),
    entidade: varchar({ length: 40 }).notNull(),
    entidadeId: text('entidade_id'),
    resumo: text(),
    antes: jsonb(),
    depois: jsonb(),
    ip: text(),
  },
  (t) => [index('auditoria_entidade_idx').on(t.entidade, t.entidadeId), index('auditoria_usuario_idx').on(t.usuarioId, t.em)],
);
