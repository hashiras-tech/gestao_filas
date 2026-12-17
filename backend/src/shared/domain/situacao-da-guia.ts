/**
 * Vocabulário publicado da guia (shared kernel): usado pela escrita (guias), leitura (fila), cadastros e gestão.
 * As regras de transição continuam no agregado `modules/guias/domain/guia.ts`.
 */
export const STATUS_GUIA = ['AGUARDANDO_ANALISE', 'AGUARDANDO_VAGA', 'AGENDADO', 'ENCERRADO', 'DEVOLVIDO', 'INDEFERIDO'] as const;
export type StatusGuia = (typeof STATUS_GUIA)[number];
export const ehStatusGuia = (v: unknown): v is StatusGuia => (STATUS_GUIA as readonly unknown[]).includes(v);

/** Guias que ainda disputam lugar na fila. DEVOLVIDO não perde o lugar (decisão da reunião de 28/11/2026). */
export const STATUS_ABERTOS: readonly StatusGuia[] = ['AGUARDANDO_ANALISE', 'AGUARDANDO_VAGA', 'DEVOLVIDO'];

/** Escala de risco (1 = maior). Aguarda documento oficial da Regulação: trocar aqui e no front. */
export const PRIORIDADE_MAX = 4;
export const PRIORIDADE_NOME = ['', 'Vermelho', 'Amarelo', 'Verde', 'Azul'] as const;
