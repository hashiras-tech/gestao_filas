import { ErroValidacao } from '../../../shared/domain/erros';

/** Procedimentos conferidos por rodada: a rotina diária completa o ciclo aos poucos. */
export const LIMITE_PADRAO_DE_SINCRONIZACAO = 40;
export const LIMITE_MAXIMO_DE_SINCRONIZACAO = 1000;

export function limiteDeSincronizacao(v: unknown): number {
  if (v === undefined || v === null) return LIMITE_PADRAO_DE_SINCRONIZACAO;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > LIMITE_MAXIMO_DE_SINCRONIZACAO) throw new ErroValidacao('Limite inválido');
  return n;
}

export interface ValorAlterado {
  procedimento: string;
  codigo: string;
  antes: number;
  depois: number;
}

/** Resumo gravado em `parametro.sigtap_ultima_sync` e exibido na tela SIGTAP. */
export interface ResumoDaSincronizacao {
  em: string;
  origem: string;
  verificados: number;
  totalCatalogo: number;
  alterados: ValorAlterado[];
  naoEncontrados: string[];
  erros: string[];
}
