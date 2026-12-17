import { Permissao } from '../../../shared/domain/permissoes';

export { ehStatusGuia, PRIORIDADE_MAX, PRIORIDADE_NOME, STATUS_ABERTOS, STATUS_GUIA } from '../../../shared/domain/situacao-da-guia';
export type { StatusGuia } from '../../../shared/domain/situacao-da-guia';
import { STATUS_ABERTOS, StatusGuia } from '../../../shared/domain/situacao-da-guia';

export const estaAberta = (s: StatusGuia) => STATUS_ABERTOS.includes(s);

/** Transições fora do módulo de regulação e a permissão que cada uma exige. */
export const TRANSICOES_MANUAIS: readonly { de: StatusGuia; para: StatusGuia; permissao: Permissao }[] = [
  { de: 'DEVOLVIDO', para: 'AGUARDANDO_ANALISE', permissao: 'guia.reenviar' },
  { de: 'AGUARDANDO_VAGA', para: 'AGENDADO', permissao: 'guia.agendar' },
  { de: 'AGENDADO', para: 'AGUARDANDO_VAGA', permissao: 'guia.agendar' },
  { de: 'AGENDADO', para: 'ENCERRADO', permissao: 'guia.agendar' },
];
