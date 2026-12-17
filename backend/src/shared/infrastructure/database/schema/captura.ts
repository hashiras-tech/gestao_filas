import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { anexo, guia } from './guias';
import { usuario } from './identidade';

/** Sessão no servidor (migration 005): inatividade, logout e revogação valem na hora. O JWT carrega o `sid`. */
export const sessao = pgTable(
  'sessao',
  {
    id: uuid().defaultRandom().primaryKey(),
    usuarioId: integer('usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
    criadaEm: timestamp('criada_em', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    ultimoUso: timestamp('ultimo_uso', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    /** Limite absoluto (8 h), independe de uso. */
    expiraEm: timestamp('expira_em', { withTimezone: true, mode: 'date' }).notNull(),
    encerradaEm: timestamp('encerrada_em', { withTimezone: true, mode: 'date' }),
    /** LOGOUT, INATIVIDADE, REVOGADA */
    motivo: varchar({ length: 20 }),
    ip: text(),
    agente: text(),
  },
  (t) => [index('sessao_usuario_idx').on(t.usuarioId).where(sql`${t.encerradaEm} IS NULL`)],
);

/**
 * Captura de foto pelo celular (migration 005): o computador abre, o celular envia pelo link do QR.
 * Só o hash do token fica no banco. `guiaId` nulo = guia ainda em cadastro.
 */
export const captura = pgTable('captura', {
  id: uuid().defaultRandom().primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id, { onDelete: 'cascade' }),
  guiaId: uuid('guia_id').references(() => guia.id, { onDelete: 'cascade' }),
  criadaEm: timestamp('criada_em', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  expiraEm: timestamp('expira_em', { withTimezone: true, mode: 'date' }).notNull(),
  maxArquivos: integer('max_arquivos').default(10).notNull(),
  encerradaEm: timestamp('encerrada_em', { withTimezone: true, mode: 'date' }),
  ipCelular: text('ip_celular'),
});

/**
 * Leitura da foto pelo servidor de IA via contrato HTTP push/pull (migration 007, docs/ia-contrato.md).
 * Não confundir com `guia_rascunho` (lote lido pelo extrator na DGX, direto no banco).
 */
export const extracaoIa = pgTable(
  'extracao',
  {
    id: uuid().defaultRandom().primaryKey(),
    anexoId: text('anexo_id').notNull().references(() => anexo.id, { onDelete: 'cascade' }),
    capturaId: uuid('captura_id').references(() => captura.id, { onDelete: 'set null' }),
    usuarioId: integer('usuario_id').references(() => usuario.id, { onDelete: 'set null' }),
    /** PENDENTE · ENVIADA (com a IA) · CONCLUIDA · ERRO */
    status: varchar({ length: 12 }).default('PENDENTE').notNull(),
    tentativas: integer().default(0).notNull(),
    /** Hash do token de retorno (o token vai só para a IA). */
    callbackHash: text('callback_hash'),
    /** Resultado bruto da IA. */
    campos: jsonb().$type<Record<string, unknown>>(),
    /** Resultado validado/normalizado (o que o front usa). */
    sugestao: jsonb().$type<Record<string, unknown>>(),
    modelo: text(),
    erro: text(),
    criadaEm: timestamp('criada_em', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
    enviadaEm: timestamp('enviada_em', { withTimezone: true, mode: 'date' }),
    concluidaEm: timestamp('concluida_em', { withTimezone: true, mode: 'date' }),
  },
  (t) => [
    index('extracao_anexo_idx').on(t.anexoId),
    check('extracao_status_chk', sql`${t.status} IN ('PENDENTE','ENVIADA','CONCLUIDA','ERRO')`),
  ],
);
