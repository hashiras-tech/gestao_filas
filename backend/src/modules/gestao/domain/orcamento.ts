import { ErroValidacao } from '../../../shared/domain/erros';

export interface ValoresDoOrcamento {
  tetoMac: number;
  atencaoEspecializada: number;
  faec: number;
  comprometido: number;
}

const CAMPOS = ['tetoMac', 'atencaoEspecializada', 'faec', 'comprometido'] as const;

/** Orçamento municipal: todos os valores obrigatórios, finitos e não negativos. */
export function valoresDoOrcamento(b: Record<string, unknown>): ValoresDoOrcamento {
  const v = {} as ValoresDoOrcamento;
  for (const campo of CAMPOS) {
    const n = Number(b[campo]);
    if (!Number.isFinite(n) || n < 0) throw new ErroValidacao(`Valor inválido: ${campo}`);
    v[campo] = n;
  }
  return v;
}
