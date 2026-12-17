import { ErroValidacao } from '../../../shared/domain/erros';
import { ehDataIso, inteiro, textoOuNulo } from '../../../shared/domain/valores/texto';

export const TAMANHO_PADRAO = 50;
export const TAMANHO_MAXIMO = 200;

export type ParametrosDeAuditoria = Partial<Record<
  'usuarioId' | 'acao' | 'entidade' | 'entidadeId' | 'de' | 'ate' | 'q' | 'page' | 'size', string
>>;

const data = (v: string | undefined): string | null => {
  const s = textoOuNulo(v);
  if (s === null) return null;
  if (!ehDataIso(s)) throw new ErroValidacao('Data inválida (use AAAA-MM-DD)');
  return s;
};

/**
 * Filtros da consulta da trilha. `de` e `ate` são datas civis (America/Sao_Paulo), ambas inclusivas;
 * `q` procura no resumo e no nome do usuário. Paginação: `page` >= 1, `size` de 1 a 200 (padrão 50).
 */
export class FiltroDeAuditoria {
  private constructor(
    readonly usuarioId: number | null,
    readonly acao: string | null,
    readonly entidade: string | null,
    readonly entidadeId: string | null,
    readonly de: string | null,
    readonly ate: string | null,
    readonly q: string | null,
    readonly page: number,
    readonly size: number,
  ) {}

  static criar(p: ParametrosDeAuditoria): FiltroDeAuditoria {
    return new FiltroDeAuditoria(
      inteiro(p.usuarioId) || null,
      textoOuNulo(p.acao),
      textoOuNulo(p.entidade),
      textoOuNulo(p.entidadeId),
      data(p.de),
      data(p.ate),
      textoOuNulo(p.q),
      Math.max(1, inteiro(p.page) ?? 1),
      Math.min(TAMANHO_MAXIMO, Math.max(1, inteiro(p.size) ?? TAMANHO_PADRAO)),
    );
  }

  get deslocamento(): number {
    return (this.page - 1) * this.size;
  }
}
