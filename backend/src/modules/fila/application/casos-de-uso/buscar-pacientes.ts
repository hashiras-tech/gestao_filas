import { Injectable } from '@nestjs/common';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { FiltrosDaFila } from '../../domain/filtros-da-fila';
import { PaginacaoDaFila } from '../../domain/paginacao';
import { ConsultaDaFila, ResumoDaGuia } from '../portas/consultas';

const LIMITE_DA_BUSCA = 50;

/** Busca de pacientes (nome, nº da guia, CPF/CNS) pelas guias visíveis ao usuário. Mínimo de 2 caracteres. */
@Injectable()
export class BuscarPacientes {
  constructor(
    private readonly fila: ConsultaDaFila,
    private readonly relogio: Relogio,
  ) {}

  async executar(u: UsuarioAutenticado, q: unknown): Promise<ResumoDaGuia[]> {
    u.exigir('paciente.ver');
    const termo = typeof q === 'string' ? q.trim() : '';
    if (termo.length < 2) return [];
    const f = FiltrosDaFila.de({ q: termo }).noEscopoDe(u);
    const p = PaginacaoDaFila.de({ size: LIMITE_DA_BUSCA });
    return (await this.fila.listar(f, p, this.relogio.hoje())).itens;
  }
}
