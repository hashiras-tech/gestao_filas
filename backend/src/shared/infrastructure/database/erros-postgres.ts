import { ErroConflito } from '../../domain/erros';
import { ContextoTransacional } from './contexto-transacional';

const VIOLACAO_DE_CHAVE_ESTRANGEIRA = '23503';
const VIOLACAO_DE_UNICIDADE = '23505';

/** Código SQLSTATE do erro do Postgres. O Drizzle 0.45 embrulha o erro do `pg` (vem em `cause`). */
export function codigoPostgres(e: unknown): string | undefined {
  const x = e as { code?: unknown; cause?: { code?: unknown } } | null;
  const c = x?.code ?? x?.cause?.code;
  return typeof c === 'string' ? c : undefined;
}

/**
 * Exclui num savepoint (UnidadeDeTrabalho aninhada): se a linha estiver em uso (chave estrangeira),
 * desfaz só o DELETE e devolve false, sem abortar a transação de quem chamou.
 */
export async function excluirSeLivre(ctx: ContextoTransacional, apagar: () => Promise<unknown>): Promise<boolean> {
  try {
    await ctx.executar(apagar);
    return true;
  } catch (e) {
    if (codigoPostgres(e) === VIOLACAO_DE_CHAVE_ESTRANGEIRA) return false;
    throw e;
  }
}

/** Grava num savepoint e traduz violação de unicidade para conflito (409) com mensagem clara, em vez de 500. */
export async function gravarUnico<T>(ctx: ContextoTransacional, mensagem: string, gravar: () => Promise<T>): Promise<T> {
  try {
    return await ctx.executar(gravar);
  } catch (e) {
    if (codigoPostgres(e) === VIOLACAO_DE_UNICIDADE) throw new ErroConflito(mensagem);
    throw e;
  }
}
