import { Injectable } from '@nestjs/common';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { FiltrosDaFila, ParametrosBrutos } from '../../domain/filtros-da-fila';
import { FatiaDoPainel, FatiaPorTipo, IndicadoresDaFila, montarPainel } from '../../domain/painel';
import { STATUS_ABERTOS } from '../../domain/situacao';
import { ConsultaDoPainel, DadosDoPainel } from '../portas/consultas';

export interface Painel extends IndicadoresDaFila {
  porProcedimento: FatiaDoPainel[];
  porTipo: FatiaPorTipo[];
  porStatus: DadosDoPainel['porStatus'];
  porRegiao: DadosDoPainel['porRegiao'];
  topCid: DadosDoPainel['topCid'];
  serie: DadosDoPainel['serie'];
}

/**
 * Painel da gestão: indicadores da fila aberta, distribuições e série de 12 meses (entradas x saídas).
 * Filtros: especialidade, tipo, região e janela em dias; a unidade vem só do escopo do usuário.
 */
@Injectable()
export class ConsultarPainel {
  constructor(
    private readonly painel: ConsultaDoPainel,
    private readonly relogio: Relogio,
  ) {}

  async executar(u: UsuarioAutenticado, parametros: ParametrosBrutos): Promise<Painel> {
    u.exigir('painel.ver');
    const filtros = FiltrosDaFila.paraPainel(parametros).noEscopoDe(u);
    const d = await this.painel.consolidar(filtros, filtros.comStatus(STATUS_ABERTOS), this.relogio.hoje());
    const base = montarPainel(d.indicadores, d.porProcedimento, d.porTipo);
    return { ...base, porStatus: d.porStatus, porRegiao: d.porRegiao, topCid: d.topCid, serie: d.serie };
  }
}
