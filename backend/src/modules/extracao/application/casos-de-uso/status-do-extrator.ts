import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ConsultaDeRascunhos, EstadoDoExtrator } from '../portas/rascunhos';

/** Extrator sem batimento há mais que isso = offline. */
export const EXTRATOR_ONLINE_SEG = 90;

const SEM_ESTADO: EstadoDoExtrator = { vistoEm: null, modelo: null, online: false, pendentes: 0, lendo: 0, aRevisar: 0 };

/** Saúde do leitor de IA na DGX (batimento) + tamanho da fila de leitura e de revisão. */
@Injectable()
export class StatusDoExtrator {
  constructor(private readonly consulta: ConsultaDeRascunhos) {}

  async executar(u: UsuarioAutenticado): Promise<EstadoDoExtrator> {
    u.exigir('guia.cadastrar');
    return (await this.consulta.estadoDoExtrator(EXTRATOR_ONLINE_SEG)) ?? { ...SEM_ESTADO };
  }
}
