import { inteiro } from '../../../shared/domain/valores/texto';
import { ParametrosBrutos } from './filtros-da-fila';

/** Ordens da listagem. Lista fechada: o adaptador traduz cada uma para um ORDER BY fixo. */
export type OrdemDaFila = 'fila' | 'recentes' | 'situacao';

export const TAMANHO_PADRAO = 25;
export const TAMANHO_MAXIMO = 200;
/** Exportação CSV: tudo de uma vez (mesmo limite do sistema antigo). */
export const TAMANHO_EXPORTACAO = 100_000;

const primeiro = (v: unknown) => (Array.isArray(v) ? v[0] : v);

export class PaginacaoDaFila {
  readonly deslocamento: number;

  private constructor(
    readonly pagina: number,
    readonly tamanho: number,
    readonly ordem: OrdemDaFila,
  ) {
    this.deslocamento = (pagina - 1) * tamanho;
  }

  static de(bruto: ParametrosBrutos, tamanhoFixo?: number): PaginacaoDaFila {
    const b = bruto ?? {};
    const pagina = Math.max(1, inteiro(primeiro(b.page)) ?? 1);
    const tamanho = tamanhoFixo ?? Math.min(TAMANHO_MAXIMO, Math.max(1, inteiro(primeiro(b.size)) ?? TAMANHO_PADRAO));
    const o = primeiro(b.ordem);
    const ordem: OrdemDaFila = o === 'recentes' || o === 'situacao' ? o : 'fila';
    return new PaginacaoDaFila(pagina, tamanho, ordem);
  }

  static paraExportar(bruto: ParametrosBrutos): PaginacaoDaFila {
    return PaginacaoDaFila.de(bruto, TAMANHO_EXPORTACAO);
  }
}
