import { boolean, char, integer, pgTable, primaryKey, serial, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { unidadeSaude } from './cadastros';

export const permissao = pgTable('permissao', {
  codigo: varchar({ length: 40 }).primaryKey(),
  nome: text().notNull(),
  grupo: text().notNull(),
  descricao: text(),
});

export const papel = pgTable('papel', {
  id: serial().primaryKey(),
  codigo: varchar({ length: 30 }).notNull().unique('papel_codigo_key'),
  nome: text().notNull(),
  descricao: text(),
  sistema: boolean().default(false).notNull(),
});

export const papelPermissao = pgTable(
  'papel_permissao',
  {
    papelId: integer('papel_id').notNull().references(() => papel.id, { onDelete: 'cascade' }),
    permissao: varchar({ length: 40 }).notNull().references(() => permissao.codigo, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.papelId, t.permissao], name: 'papel_permissao_pkey' })],
);

export const usuario = pgTable('usuario', {
  id: serial().primaryKey(),
  login: varchar().notNull().unique('usuario_login_key'),
  nome: varchar().notNull(),
  senhaHash: varchar('senha_hash').notNull(),
  /** Legado: código do papel (mantido em sincronia com papel_id para o front antigo). */
  perfil: varchar({ length: 30 }),
  unidadeId: integer('unidade_id').references(() => unidadeSaude.id),
  ultimoAcesso: timestamp('ultimo_acesso', { withTimezone: true, mode: 'date' }),
  ativo: boolean().default(true).notNull(),
  papelId: integer('papel_id').references(() => papel.id),
});

/** Tokens de integração (migration 012): só o hash fica guardado. */
export const tokenIntegracao = pgTable('token_integracao', {
  id: uuid().defaultRandom().primaryKey(),
  usuarioId: integer('usuario_id').notNull().references(() => usuario.id),
  nome: text().notNull(),
  prefixo: varchar({ length: 16 }).notNull(),
  hash: char({ length: 64 }).notNull().unique(),
  criadoPor: integer('criado_por').references(() => usuario.id),
  criadoEm: timestamp('criado_em', { withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  expiraEm: timestamp('expira_em', { withTimezone: true, mode: 'date' }).notNull(),
  ultimoUsoEm: timestamp('ultimo_uso_em', { withTimezone: true, mode: 'date' }),
  revogadoEm: timestamp('revogado_em', { withTimezone: true, mode: 'date' }),
});
