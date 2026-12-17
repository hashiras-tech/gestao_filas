import { TIPOS_DE_PROCEDIMENTO } from './situacao';

export interface IndicadoresDaFila {
  total: number;
  cirurgias: number;
  semClassificacao: number;
  esperaMedia: number;
  custo: number;
}

/** Guias abertas por procedimento, da maior quantidade para a menor. */
export interface ContagemPorProcedimento {
  id: number;
  nome: string;
  tipo: string;
  qtd: number;
}

export interface FatiaDoPainel {
  id: number | null;
  nome: string;
  qtd: number;
  pct: number;
}

export interface FatiaPorTipo {
  tipo: string;
  qtd: number;
  pct: number;
}

const QTD_EM_DESTAQUE = 4;
export const NOME_OUTROS = 'Outros procedimentos';

/**
 * Pós-processamento do painel (regra do sistema antigo):
 * - destaque: os 4 procedimentos de maior fila que não são do tipo OUTRO, ordenados por tipo e quantidade;
 *   o restante (inclusive OUTRO) soma em "Outros procedimentos";
 * - porTipo: sempre os 4 tipos, na ordem fixa;
 * - percentuais sobre o total, com uma casa.
 */
export function montarPainel<K extends IndicadoresDaFila>(
  kpis: K,
  porProcedimentoDesc: readonly ContagemPorProcedimento[],
  porTipoBruto: readonly { tipo: string; qtd: number }[],
): K & { porProcedimento: FatiaDoPainel[]; porTipo: FatiaPorTipo[] } {
  const pct = (n: number) => (kpis.total ? Math.round((n / kpis.total) * 1000) / 10 : 0);
  const ordem = (t: string) => (TIPOS_DE_PROCEDIMENTO as readonly string[]).indexOf(t);
  const destaque = porProcedimentoDesc
    .filter((r) => r.tipo !== 'OUTRO')
    .slice(0, QTD_EM_DESTAQUE)
    .sort((a, b) => ordem(a.tipo) - ordem(b.tipo) || b.qtd - a.qtd);
  const porProcedimento: FatiaDoPainel[] = destaque.map((r) => ({ id: r.id, nome: r.nome, qtd: r.qtd, pct: pct(r.qtd) }));
  const resto = kpis.total - destaque.reduce((a, r) => a + r.qtd, 0);
  if (resto > 0) porProcedimento.push({ id: null, nome: NOME_OUTROS, qtd: resto, pct: pct(resto) });
  const porTipo = TIPOS_DE_PROCEDIMENTO.map((tipo) => {
    const qtd = porTipoBruto.find((r) => r.tipo === tipo)?.qtd ?? 0;
    return { tipo, qtd, pct: pct(qtd) };
  });
  return { ...kpis, porProcedimento, porTipo };
}
