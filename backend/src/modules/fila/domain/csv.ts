import { nomeDaPrioridade } from './situacao';

/** Campos de uma guia que vão para o relatório. */
export interface LinhaDoRelatorio {
  posicao: number | null;
  numero: string;
  pacienteNome: string;
  cpf: string | null;
  procedimento: string;
  sigtapCodigo: string;
  cid: string | null;
  unidade: string;
  regiao: string | null;
  prestador: string | null;
  prioridade: number | null;
  dataEntrada: string;
  dias: number;
  status: string;
  regulador: string | null;
  origem: string;
  caixa: string | null;
}

/**
 * Célula CSV: entre aspas (com aspas dobradas) só se tiver ";", aspas ou quebra de linha. Nulo vira vazio.
 * Texto que começa com = + - @ (ou tab/CR) ganha um apóstrofo: impede injeção de fórmula ao abrir no Excel
 * (ex.: nome de paciente digitado como `=HYPERLINK(...)`). Números não são alterados.
 */
export const celulaCsv = (v: unknown): string => {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const COLUNAS: readonly [string, (g: LinhaDoRelatorio) => unknown][] = [
  ['Posição', (g) => g.posicao],
  ['Nº guia', (g) => g.numero],
  ['Paciente', (g) => g.pacienteNome],
  ['CPF', (g) => g.cpf],
  ['Procedimento', (g) => g.procedimento],
  ['SIGTAP', (g) => g.sigtapCodigo],
  ['CID', (g) => g.cid],
  ['Unidade solicitante', (g) => g.unidade],
  ['Região', (g) => g.regiao],
  ['Prestador', (g) => g.prestador],
  ['Prioridade', (g) => nomeDaPrioridade(g.prioridade)],
  ['Entrada', (g) => g.dataEntrada],
  ['Dias', (g) => g.dias],
  ['Status', (g) => g.status],
  ['Regulador', (g) => g.regulador],
  ['Origem', (g) => g.origem],
  ['Caixa', (g) => g.caixa],
];

/** Relatório da fila: ";" como separador, BOM e CRLF (abre direto no Excel pt-BR). */
export function relatorioCsv(linhas: readonly LinhaDoRelatorio[]): string {
  const cabecalho = COLUNAS.map(([h]) => celulaCsv(h)).join(';');
  const corpo = linhas.map((g) => COLUNAS.map(([, valor]) => celulaCsv(valor(g))).join(';'));
  return '﻿' + [cabecalho, ...corpo].join('\r\n');
}
