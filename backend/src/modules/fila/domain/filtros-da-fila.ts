import { ErroValidacao } from '../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../shared/domain/usuario-autenticado';
import { codigoCid } from '../../../shared/domain/valores/documentos';
import { ehDataIso, inteiro, soDigitos } from '../../../shared/domain/valores/texto';
import { ehStatusDaGuia, STATUS_ABERTOS, StatusDaGuia } from './situacao';

/** Critérios já normalizados. Ausente = não filtra. */
export interface CriteriosDaFila {
  /** Busca livre: nome (sem acento), número da guia. */
  q?: string;
  /** Dígitos da busca livre (>= 3): prefixo de CPF/CNS. */
  digitos?: string;
  procedimentoId?: number;
  especialidadeId?: number;
  tipo?: string;
  /** Aceita qualquer inteiro: o escopo usa -1 para "nenhuma unidade". */
  unidadeId?: number;
  regiaoId?: number;
  prestadorId?: number;
  prioridade?: number | 'sem';
  /** Prefixo do CID, já no formato do SIGTAP. */
  cid?: string;
  instrumento?: string;
  origem?: string;
  status?: readonly StatusDaGuia[];
  /** Entrada nos últimos N dias. */
  dias?: number;
  de?: string;
  ate?: string;
  caixa?: string;
  idadeMin?: number;
  idadeMax?: number;
  /** Espera mínima em dias. */
  esperaMin?: number;
}

export type ParametrosBrutos = Record<string, unknown> | null | undefined;

/** Valor de query string: string, ou o primeiro de um parâmetro repetido. */
const texto = (v: unknown): string => {
  const x = Array.isArray(v) ? v[0] : v;
  return typeof x === 'string' || typeof x === 'number' ? String(x) : '';
};
/** Inteiro "verdadeiro" (0 e lixo = ausente), como no sistema antigo. */
const idPositivo = (v: unknown): number | undefined => inteiro(texto(v)) || undefined;

/**
 * Filtros da fila (value object). Mesma semântica do `where()` do sistema antigo (api/src/core/regras.ts),
 * com uma diferença: data inválida em `de`/`ate` é 400 "Data inválida" (antes estourava no banco).
 */
export class FiltrosDaFila {
  private constructor(readonly criterios: Readonly<CriteriosDaFila>) {}

  static vazio(): FiltrosDaFila {
    return new FiltrosDaFila({});
  }

  static de(bruto: ParametrosBrutos): FiltrosDaFila {
    const b = bruto ?? {};
    const c: CriteriosDaFila = {};
    const q = texto(b.q).trim();
    if (q) {
      c.q = q;
      const dig = soDigitos(q);
      if (dig.length >= 3) c.digitos = dig;
    }
    const ids = ['procedimentoId', 'especialidadeId', 'regiaoId', 'prestadorId'] as const;
    for (const k of ids) {
      const n = idPositivo(b[k]);
      if (n !== undefined) c[k] = n;
    }
    const unidade = inteiro(texto(b.unidadeId));
    if (unidade !== undefined) c.unidadeId = unidade;

    for (const k of ['tipo', 'instrumento', 'origem'] as const) {
      const s = texto(b[k]);
      if (s) c[k] = s;
    }
    const prioridade = texto(b.prioridade);
    if (prioridade === 'sem') c.prioridade = 'sem';
    else if (idPositivo(prioridade) !== undefined) c.prioridade = idPositivo(prioridade);

    const cid = texto(b.cid);
    if (cid) c.cid = codigoCid(cid);

    const status = texto(b.status);
    if (status) {
      const lista = status === 'ABERTOS' ? [...STATUS_ABERTOS] : status.split(',');
      if (!lista.every(ehStatusDaGuia)) throw new ErroValidacao('Status inválido');
      c.status = lista;
    }

    const dias = idPositivo(b.dias);
    if (dias !== undefined) c.dias = dias;
    for (const k of ['de', 'ate'] as const) {
      const d = texto(b[k]).trim();
      if (!d) continue;
      if (!ehDataIso(d)) throw new ErroValidacao('Data inválida');
      c[k] = d;
    }
    const caixa = texto(b.caixa).trim();
    if (caixa) c.caixa = caixa;
    for (const k of ['idadeMin', 'idadeMax'] as const) {
      const n = inteiro(texto(b[k]));
      if (n !== undefined) c[k] = n;
    }
    const espera = idPositivo(b.esperaMin);
    if (espera !== undefined) c.esperaMin = espera;
    return new FiltrosDaFila(c);
  }

  /** O painel só aceita estes filtros (a unidade vem apenas do escopo). */
  static paraPainel(bruto: ParametrosBrutos): FiltrosDaFila {
    const b = bruto ?? {};
    return FiltrosDaFila.de({ especialidadeId: b.especialidadeId, tipo: b.tipo, regiaoId: b.regiaoId, dias: b.dias });
  }

  /**
   * Escopo: papéis com `escopo.unidade` (ex.: UBS) só enxergam a própria unidade, seja qual for o filtro pedido.
   * Sem unidade cadastrada, -1: não enxerga nada.
   */
  noEscopoDe(u: UsuarioAutenticado): FiltrosDaFila {
    return u.restritoAUnidade ? new FiltrosDaFila({ ...this.criterios, unidadeId: u.unidadeId ?? -1 }) : this;
  }

  comStatus(status: readonly StatusDaGuia[]): FiltrosDaFila {
    return new FiltrosDaFila({ ...this.criterios, status: [...status] });
  }
}
