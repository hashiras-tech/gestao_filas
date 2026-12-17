import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { relatorioCsv } from '../../domain/csv';
import { FiltrosDaFila, ParametrosBrutos } from '../../domain/filtros-da-fila';
import { PaginacaoDaFila } from '../../domain/paginacao';
import { ConsultaDaFila } from '../portas/consultas';

/**
 * Relatório CSV da fila com os mesmos filtros da listagem (sem limite de página).
 * Exige `relatorio.exportar` e, como a listagem, `fila.ver` ou `paciente.ver`. A exportação é auditada com os filtros.
 */
@Injectable()
export class ExportarFila {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly fila: ConsultaDaFila,
    private readonly relogio: Relogio,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, parametros: ParametrosBrutos): Promise<string> {
    u.exigir('relatorio.exportar');
    u.exigir('fila.ver', 'paciente.ver');
    const f = FiltrosDaFila.de(parametros).noEscopoDe(u);
    const p = PaginacaoDaFila.paraExportar(parametros);
    const filtros = Object.fromEntries(Object.entries(parametros ?? {}).filter(([, v]) => v !== undefined && v !== ''));

    return this.uow.executar(async () => {
      const { itens } = await this.fila.listar(f, p, this.relogio.hoje());
      await this.auditoria.registrar({
        ator: u,
        acao: 'EXPORTAR',
        entidade: 'guia',
        entidadeId: null,
        resumo: `Exportou relatório com ${itens.length} guias`,
        depois: { filtros },
      });
      return relatorioCsv(itens);
    });
  }
}
