/**
 * Vocabulário da fila usado pelo lado de leitura (base no shared kernel `shared/domain/situacao-da-guia.ts`).
 */
import { ehStatusGuia, PRIORIDADE_NOME, STATUS_ABERTOS as ABERTOS, STATUS_GUIA, StatusGuia } from '../../../shared/domain/situacao-da-guia';

export const STATUS_DA_GUIA = STATUS_GUIA;
export type StatusDaGuia = StatusGuia;
export const ehStatusDaGuia = ehStatusGuia;
export const STATUS_ABERTOS = ABERTOS;

/** Situações que contam como "saída" da fila na série mensal do painel. */
export const STATUS_DE_SAIDA: readonly StatusDaGuia[] = ['AGENDADO', 'ENCERRADO'];

export { PRIORIDADE_NOME };
export const nomeDaPrioridade = (p: number | null): string => (p !== null && PRIORIDADE_NOME[p] !== undefined ? PRIORIDADE_NOME[p] : 'Sem classificação');

/** Ordem de exibição dos tipos de procedimento no painel. */
export const TIPOS_DE_PROCEDIMENTO = ['CIRURGIA', 'CONSULTA', 'EXAME', 'OUTRO'] as const;
