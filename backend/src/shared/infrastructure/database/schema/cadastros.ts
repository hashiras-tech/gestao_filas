import { integer, pgTable, serial, text, varchar } from 'drizzle-orm/pg-core';

export const regiaoSanitaria = pgTable('regiao_sanitaria', {
  id: serial().primaryKey(),
  nome: text().notNull().unique('regiao_sanitaria_nome_key'),
});

export const unidadeSaude = pgTable('unidade_saude', {
  id: serial().primaryKey(),
  nome: varchar().notNull(),
  tipo: varchar({ length: 10 }).notNull(),
  regiaoId: integer('regiao_id').references(() => regiaoSanitaria.id),
});

export const prestador = pgTable('prestador', {
  id: serial().primaryKey(),
  nome: text().notNull(),
  razaoSocial: text('razao_social'),
  cnpj: varchar({ length: 14 }).unique('prestador_cnpj_key'),
  servicos: text(),
});

export const especialidade = pgTable('especialidade', {
  id: serial().primaryKey(),
  nome: varchar().notNull().unique('especialidade_nome_key'),
});
