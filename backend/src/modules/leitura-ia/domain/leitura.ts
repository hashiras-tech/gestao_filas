import { ErroValidacao } from '../../../shared/domain/erros';

/**
 * Leitura da foto da guia pelo servidor de IA local (contrato em docs/ia-contrato.md). Tabela `extracao`.
 *
 *   PENDENTE --(push ou pull: gasta 1 tentativa)--> ENVIADA --(retorno)--> CONCLUIDA | ERRO
 *   ENVIADA --(falha no push / sem retorno em 10 min)--> PENDENTE, ou ERRO depois da 3ª tentativa
 *
 * Nada aqui grava na guia: o resultado vira uma sugestão que uma pessoa revisa e salva.
 */
export const STATUS_LEITURA = ['PENDENTE', 'ENVIADA', 'CONCLUIDA', 'ERRO'] as const;
export type StatusDaLeitura = (typeof STATUS_LEITURA)[number];

export const MAX_TENTATIVAS = 3;
/** ENVIADA há mais que isso sem retorno: a IA perdeu o pedido. */
export const PRAZO_SEM_RETORNO_MS = 10 * 60_000;
/** A rotina só redespacha pendentes com mais que isso (o despacho logo após o upload ainda pode estar em curso). */
export const CARENCIA_PARA_REDESPACHO_MS = 30_000;
/** Pendentes redespachadas por rodada da rotina. */
export const LOTE_DE_REDESPACHO = 20;
export const ERRO_MAX = 300;
export const MODELO_MAX = 100;
/** Limite do JSON do retorno da IA (os campos de uma guia cabem com folga em poucos KB). */
export const RESULTADO_MAX_BYTES = 64 * 1024;
export const MSG_SEM_RETORNO = 'Sem retorno da IA em 10 minutos';
export const MSG_ERRO_PADRAO = 'A IA não conseguiu ler a imagem';

/** Estado mutável da leitura (o resto da linha não muda nas transições). */
export interface SituacaoDaLeitura {
  status: StatusDaLeitura;
  tentativas: number;
  erro: string | null;
}

/** Parâmetro `ia_leitura_ativa`: '1' liga (padrão), qualquer outro valor desliga. */
export const leituraAtiva = (parametros: Readonly<Record<string, string>>): boolean => (parametros.ia_leitura_ativa ?? '1') === '1';

export const limitarErro = (m: unknown): string => String(m ?? '').slice(0, ERRO_MAX);

const modeloDe = (m: unknown): string | null => (m === undefined || m === null ? null : String(m).slice(0, MODELO_MAX) || null);

/** PENDENTE -> ENVIADA, gastando uma tentativa. null: não está pendente (outro processo já pegou). */
export function enviar(s: SituacaoDaLeitura): SituacaoDaLeitura | null {
  if (s.status !== 'PENDENTE') return null;
  return { status: 'ENVIADA', tentativas: s.tentativas + 1, erro: s.erro };
}

/** Volta para a fila, ou ERRO se as tentativas acabaram. */
function devolver(s: SituacaoDaLeitura, erro: string): SituacaoDaLeitura {
  return { status: s.tentativas >= MAX_TENTATIVAS ? 'ERRO' : 'PENDENTE', tentativas: s.tentativas, erro: limitarErro(erro) };
}

/** Falha no envio (push): só vale para ENVIADA (o retorno pode ter chegado antes). */
export function falhaNoEnvio(s: SituacaoDaLeitura, motivo: string): SituacaoDaLeitura | null {
  return s.status === 'ENVIADA' ? devolver(s, motivo) : null;
}

/** ENVIADA sem retorno no prazo. Mantém o erro anterior, se houver (como o legado). */
export function semRetorno(s: SituacaoDaLeitura): SituacaoDaLeitura | null {
  return s.status === 'ENVIADA' ? devolver(s, s.erro ?? MSG_SEM_RETORNO) : null;
}

/** O que a IA devolveu (callback ou resposta 200 do push), já validado na forma. */
export type ResultadoDaIa =
  | { tipo: 'ERRO'; erro: string; modelo: string | null }
  | { tipo: 'CONCLUIDA'; campos: Record<string, unknown>; modelo: string | null };

const ehObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Resposta 200 do push que já traz o resultado (síncrona). Sem isso, a IA vai chamar o callback. */
export const ehResultadoSincrono = (corpo: unknown): boolean => ehObjeto(corpo) && (!!corpo.campos || corpo.status === 'ERRO');

/** Valida a forma do resultado. Lança ErroValidacao. */
export function interpretarResultado(corpo: unknown): ResultadoDaIa {
  if (JSON.stringify(corpo ?? null).length > RESULTADO_MAX_BYTES) throw new ErroValidacao('Resultado grande demais');
  const c = ehObjeto(corpo) ? corpo : {};
  if (c.status === 'ERRO') return { tipo: 'ERRO', erro: limitarErro(c.erro ?? MSG_ERRO_PADRAO), modelo: modeloDe(c.modelo) };
  if (!ehObjeto(c.campos)) throw new ErroValidacao('Resultado sem "campos"');
  return { tipo: 'CONCLUIDA', campos: c.campos, modelo: modeloDe(c.modelo) };
}

/** Token do header `Authorization: Bearer <token>` (mesma leitura do legado), ou null. */
export function tokenBearer(authorization: string | undefined | null): string | null {
  const [tipo, t] = (authorization ?? '').split(' ');
  return tipo === 'Bearer' && t ? t : null;
}
