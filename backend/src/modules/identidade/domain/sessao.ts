import { ErroNaoAutenticado } from '../../../shared/domain/erros';

/**
 * Sessão no servidor (tabela `sessao`): o JWT carrega `sub` e `sid`, e a sessão é conferida a cada requisição.
 * Cai por inatividade (parâmetro `sessao_inatividade_min`), por logout ou pelo limite absoluto de 8 h.
 */
export const DURACAO_MAXIMA_H = 8;
export const INATIVIDADE_PADRAO_MIN = 15;
export const PARAMETRO_INATIVIDADE = 'sessao_inatividade_min';
/** `ultimo_uso` é regravado no máximo uma vez por minuto (não escreve no banco a cada requisição). */
export const RENOVAR_APOS_MS = 60_000;
/** O User-Agent guardado na sessão é cortado neste tamanho. */
export const AGENTE_MAX = 300;

export type MotivoDeEncerramento = 'LOGOUT' | 'INATIVIDADE' | 'REVOGADA';

/** Mensagens do 401 (mesmo contrato do Worker/API antiga, docs/api-contrato.md). */
export const MENSAGENS_DE_SESSAO = {
  INVALIDA: 'Sessão inválida: entre novamente',
  INATIVA: 'Sessão expirada por inatividade',
  VENCIDA: 'Sessão expirada: entre novamente',
  ENCERRADA: 'Sessão encerrada: entre novamente',
} as const;

export const RESUMO_SAIU = 'Saiu do sistema';
export const RESUMO_INATIVIDADE = 'Sessão encerrada por inatividade';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** O `sid` do token tem de ser um uuid; senão o token é de antes da sessão no servidor (ou foi forjado). */
export function exigirSid(sid: unknown): string {
  if (typeof sid !== 'string' || !UUID.test(sid)) throw new ErroNaoAutenticado(MENSAGENS_DE_SESSAO.INVALIDA);
  return sid;
}

/** Minutos de inatividade tolerados: parâmetro do sistema, com padrão 15 se ausente ou inválido. */
export function inatividadeMinDe(parametros: Record<string, string>): number {
  const n = Number(parametros[PARAMETRO_INATIVIDADE]);
  return Number.isInteger(n) && n > 0 ? n : INATIVIDADE_PADRAO_MIN;
}

/** Limite absoluto da sessão aberta agora. */
export const expiraEm = (agora: Date) => new Date(agora.getTime() + DURACAO_MAXIMA_H * 3_600_000);

export interface EstadoDaSessao {
  ultimoUso: Date;
  expiraEm: Date;
  encerradaEm: Date | null;
}

export type SituacaoDaSessao = 'ATIVA' | 'ENCERRADA' | 'VENCIDA' | 'INATIVA';

/** Encerrada > vencida (8 h) > parada além do limite de inatividade > ativa. */
export function situacaoDaSessao(s: EstadoDaSessao, agora: Date, inatividadeMin: number): SituacaoDaSessao {
  if (s.encerradaEm) return 'ENCERRADA';
  if (s.expiraEm.getTime() <= agora.getTime()) return 'VENCIDA';
  if (agora.getTime() - s.ultimoUso.getTime() >= inatividadeMin * 60_000) return 'INATIVA';
  return 'ATIVA';
}

/** Renova `ultimo_uso` só se a última renovação tem mais de um minuto. */
export const precisaRenovar = (s: Pick<EstadoDaSessao, 'ultimoUso'>, agora: Date) => agora.getTime() - s.ultimoUso.getTime() > RENOVAR_APOS_MS;

/** Corta o User-Agent; vazio vira null. */
export const agenteDe = (agente: string | null | undefined) => (agente ?? '').slice(0, AGENTE_MAX) || null;
