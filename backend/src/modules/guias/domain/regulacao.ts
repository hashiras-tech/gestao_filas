import { ErroValidacao } from '../../../shared/domain/erros';
import { inteiro, textoOuNulo } from '../../../shared/domain/valores/texto';
import { PRIORIDADE_MAX } from './status';

export const ACOES_REGULACAO = ['APROVAR', 'DEVOLVER', 'INDEFERIR', 'PRIORIDADE'] as const;
export type AcaoRegulacao = (typeof ACOES_REGULACAO)[number];

/** Decisão do regulador já validada quanto ao formato (as regras de estado ficam no agregado Guia). */
export class DecisaoDeRegulacao {
  private constructor(
    readonly acao: AcaoRegulacao,
    readonly prioridade: number | undefined,
    readonly justificativa: string | null,
  ) {}

  static criar(e: { acao?: unknown; prioridade?: unknown; justificativa?: unknown }): DecisaoDeRegulacao {
    const acao = String(e.acao ?? '');
    if (!(ACOES_REGULACAO as readonly string[]).includes(acao)) throw new ErroValidacao('Ação inválida');
    const p = e.prioridade === undefined || e.prioridade === null || e.prioridade === '' ? undefined : inteiro(e.prioridade);
    if (e.prioridade !== undefined && e.prioridade !== null && e.prioridade !== '' && (p === undefined || p < 1 || p > PRIORIDADE_MAX)) {
      throw new ErroValidacao('Prioridade inválida');
    }
    return new DecisaoDeRegulacao(acao as AcaoRegulacao, p, textoOuNulo(e.justificativa));
  }

  get verbo(): string {
    return { PRIORIDADE: 'Classificou risco', APROVAR: 'Aprovou', DEVOLVER: 'Devolveu', INDEFERIR: 'Indeferiu' }[this.acao];
  }
}
