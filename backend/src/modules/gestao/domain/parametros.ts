import { ErroValidacao } from '../../../shared/domain/erros';
import { ehDataIso, inteiro } from '../../../shared/domain/valores/texto';

/** Dias para os alertas da gerência (análise parada, pendência parada, regulador sem acessar). */
export const PARAMETROS_DE_ALERTA = ['alerta_analise_dias', 'alerta_pendencia_dias', 'alerta_regulador_dias'] as const;

/**
 * Valida o que a gerência pode alterar e devolve só as chaves enviadas, já normalizadas.
 * Tudo é validado antes de gravar: um valor inválido não deixa o lote pela metade.
 */
/** Parâmetros numéricos editáveis: [chave, mínimo, máximo]. */
export const LIMITES_DOS_PARAMETROS: readonly (readonly [string, number, number])[] = [
  ['alerta_analise_dias', 1, 365],
  ['alerta_pendencia_dias', 1, 365],
  ['alerta_regulador_dias', 1, 365],
  /** Segurança: a sessão cai depois de N minutos sem uso. */
  ['sessao_inatividade_min', 5, 240],
  /** Validade do QR code de foto pelo celular. */
  ['captura_validade_min', 5, 60],
  /** Tamanho máximo de cada imagem/PDF. */
  ['anexo_max_mb', 1, 25],
];

export function alteracaoDeParametros(b: Record<string, unknown>): Record<string, string> {
  const r: Record<string, string> = {};
  for (const [k, min, max] of LIMITES_DOS_PARAMETROS) {
    if (b[k] === undefined) continue;
    const n = inteiro(b[k]);
    if (!n || n < min || n > max) throw new ErroValidacao(`Valor inválido para ${k}: use de ${min} a ${max}`);
    r[k] = String(n);
  }
  if (b.corte_acervo !== undefined) {
    if (!ehDataIso(b.corte_acervo)) throw new ErroValidacao('Data de corte inválida');
    r.corte_acervo = b.corte_acervo;
  }
  return r;
}

export interface DiasDeAlerta {
  analise: number;
  pendencia: number;
  regulador: number;
}

/** Padrões: 15 dias em análise, 15 dias em pendência, 7 dias sem acesso do regulador. */
export const diasDeAlerta = (p: Record<string, string>): DiasDeAlerta => ({
  analise: Number(p.alerta_analise_dias ?? 15),
  pendencia: Number(p.alerta_pendencia_dias ?? 15),
  regulador: Number(p.alerta_regulador_dias ?? 7),
});

/** A data da última sincronização SIGTAP muda sozinha: não entra no antes/depois da auditoria. */
export function paraAuditoria(p: Record<string, string>): Record<string, string> {
  const { sigtap_ultima_sync: _, ...resto } = p;
  return resto;
}
