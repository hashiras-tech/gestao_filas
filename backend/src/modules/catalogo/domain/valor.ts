import { ErroValidacao } from '../../../shared/domain/erros';

/** Diferenças abaixo de meio centavo são arredondamento, não mudança de valor. */
export const TOLERANCIA_DE_VALOR = 0.005;

export const valoresDiferem = (a: number, b: number): boolean => Math.abs(a - b) > TOLERANCIA_DE_VALOR;

export interface ValorDoProcedimento {
  valor: number;
  /** true = o gestor fixou o valor; a sincronização com o SIGTAP não sobrescreve. */
  manual: boolean;
}

export interface PedidoDeValor {
  valor?: unknown;
  valorManual?: unknown;
}

const numero = (v: unknown): number => (v === null || v === '' || typeof v === 'boolean' ? Number.NaN : Number(v));

/**
 * Valor após a edição do gestor:
 * - informar `valor` torna o valor manual;
 * - `valorManual: false` volta a seguir o valor oficial do SIGTAP (prevalece sobre o valor informado);
 * - valor negativo ou não numérico é inválido.
 */
export function novoValorDoProcedimento(atual: ValorDoProcedimento, pedido: PedidoDeValor, valorOficial: number | null): ValorDoProcedimento {
  let valor = pedido.valor !== undefined ? numero(pedido.valor) : atual.valor;
  let manual = pedido.valor !== undefined ? true : atual.manual;
  if (pedido.valorManual === false) {
    valor = valorOficial ?? valor;
    manual = false;
  }
  if (!Number.isFinite(valor) || valor < 0) throw new ErroValidacao('Valor inválido');
  return { valor, manual };
}

/** Na sincronização, o valor oficial só substitui o do catálogo se o gestor não fixou um valor manual. */
export const valorAposSincronizacao = (atual: ValorDoProcedimento, valorOficial: number): number =>
  atual.manual ? atual.valor : valorOficial;
