import { ErroConflito, ErroValidacao } from '../../../shared/domain/erros';
import { Permissao } from '../../../shared/domain/permissoes';
import { DecisaoDeRegulacao } from './regulacao';
import { estaAberta, StatusGuia, TRANSICOES_MANUAIS } from './status';

/** Linha que vai para guia_historico. */
export interface EventoDaGuia {
  tipo: 'STATUS' | 'PRIORIDADE';
  status: StatusGuia;
  prioridade: number | null;
  usuario: string;
  observacao?: string | null;
  justificativa?: string | null;
}

/**
 * Agregado Guia (ciclo de vida na fila). Guarda as regras de estado; o repositório persiste o resultado e
 * os eventos pendentes numa transação. Métodos lançam erro antes de mudar qualquer coisa.
 */
export class Guia {
  private _eventos: EventoDaGuia[] = [];
  private _regulador: string | null = null;
  private _statusMudou = false;

  constructor(
    readonly id: string,
    private _status: StatusGuia,
    private _prioridade: number | null,
  ) {}

  get status() {
    return this._status;
  }
  get prioridade() {
    return this._prioridade;
  }
  /** Nome do regulador quando esta operação foi uma regulação (para gravar regulador/regulado_em). */
  get regulador() {
    return this._regulador;
  }
  get statusMudou() {
    return this._statusMudou;
  }
  get eventos(): readonly EventoDaGuia[] {
    return this._eventos;
  }

  /**
   * Módulo do regulador: classificar/reclassificar risco (justificativa obrigatória ao reclassificar),
   * aprovar (-> aguardando vaga), devolver (pendência, não perde o lugar) ou indeferir.
   */
  regular(d: DecisaoDeRegulacao, regulador: string): void {
    if (!estaAberta(this._status)) throw new ErroConflito('Guia já saiu da fila de regulação');
    let prioridade = this._prioridade;
    const eventos: EventoDaGuia[] = [];

    if (d.prioridade !== undefined && d.prioridade !== this._prioridade) {
      if (this._prioridade !== null && !d.justificativa) throw new ErroValidacao('Justificativa obrigatória para reclassificar');
      prioridade = d.prioridade;
      eventos.push({
        tipo: 'PRIORIDADE',
        status: this._status,
        prioridade,
        usuario: regulador,
        justificativa: d.justificativa ?? (this._prioridade === null ? 'Classificação inicial' : null),
      });
    } else if (d.acao === 'PRIORIDADE') {
      throw new ErroValidacao('Informe a nova prioridade');
    }

    let status = this._status;
    if (d.acao !== 'PRIORIDADE') {
      const para: StatusGuia = d.acao === 'APROVAR' ? 'AGUARDANDO_VAGA' : d.acao === 'DEVOLVER' ? 'DEVOLVIDO' : 'INDEFERIDO';
      if (d.acao === 'APROVAR' && this._status !== 'AGUARDANDO_ANALISE') throw new ErroConflito('Só guias em análise podem ser aprovadas');
      if (d.acao === 'APROVAR' && prioridade === null) throw new ErroValidacao('Defina a prioridade antes de aprovar');
      if (d.acao !== 'APROVAR' && !d.justificativa) throw new ErroValidacao('Motivo obrigatório');
      if (this._status === para) throw new ErroConflito('Guia já está nessa situação');
      status = para;
      eventos.push({ tipo: 'STATUS', status: para, prioridade, usuario: regulador, observacao: d.justificativa });
    }

    // Só chega aqui se todas as regras passaram: aplica de uma vez.
    if (eventos.length) this._regulador = regulador;
    this._statusMudou = status !== this._status;
    this._status = status;
    this._prioridade = prioridade;
    this._eventos.push(...eventos);
  }

  /**
   * Permissão necessária para mudar manualmente para `para` (reenviar, agendar, remarcar, encerrar).
   * null = já está nesse status (nada a fazer). Transição fora da tabela é conflito.
   */
  permissaoParaMudarPara(para: StatusGuia): Permissao | null {
    if (this._status === para) return null;
    const t = TRANSICOES_MANUAIS.find((x) => x.de === this._status && x.para === para);
    if (!t) throw new ErroConflito(`Mudança de ${this._status} para ${para} não permitida (use o módulo de regulação)`);
    return t.permissao;
  }

  mudarStatus(para: StatusGuia, usuario: string, observacao: string | null): void {
    if (this.permissaoParaMudarPara(para) === null) return;
    this._status = para;
    this._statusMudou = true;
    this._eventos.push({ tipo: 'STATUS', status: para, prioridade: this._prioridade, usuario, observacao });
  }
}
