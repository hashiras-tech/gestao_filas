import { defineConfig } from 'drizzle-kit';

/**
 * As migrations continuam em SQL versionado (db/migrations): elas têm papéis, RLS, funções SECURITY DEFINER e
 * gatilhos que o drizzle-kit não modela. O schema TypeScript é o contrato tipado das consultas.
 * Fluxo para mudar o banco: editar src/shared/infrastructure/database/schema -> `npx drizzle-kit generate`
 * -> revisar o SQL gerado -> mover para db/migrations/NNN_nome.sql (com o cabeçalho SET ROLE padrão).
 */
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/shared/infrastructure/database/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgres://sus:sus@localhost:5433/gestao_fila' },
  strict: true,
  verbose: true,
});
