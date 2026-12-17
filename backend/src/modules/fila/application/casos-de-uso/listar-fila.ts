import { Injectable } from '@nestjs/common';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { FiltrosDaFila, ParametrosBrutos } from '../../domain/filtros-da-fila';
import { PaginacaoDaFila } from '../../domain/paginacao';
import { ConsultaDaFila, ResumoDaGuia } from '../portas/consultas';

export interface PaginaDaFila {
  items: ResumoDaGuia[];
  total: number;
  page: number;
  size: number;
}

/** Fila com filtros, posição e paginação. Usuário com escopo de unidade só vê a própria unidade. */
@Injectable()
export class ListarFila {
  constructor(
    private readonly fila: ConsultaDaFila,
    private readonly relogio: Relogio,
  ) {}

  async executar(u: UsuarioAutenticado, parametros: ParametrosBrutos): Promise<PaginaDaFila> {
    u.exigir('fila.ver', 'paciente.ver');
    const f = FiltrosDaFila.de(parametros).noEscopoDe(u);
    const p = PaginacaoDaFila.de(parametros);
    const { itens, total } = await this.fila.listar(f, p, this.relogio.hoje());
    return { items: itens, total, page: p.pagina, size: p.tamanho };
  }
}
