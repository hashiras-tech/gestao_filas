import { Injectable } from '@nestjs/common';
import { LeitorDeParametros } from '../../../../shared/application/portas/parametros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';

/** Parâmetros do sistema. A tela de alertas também lê (para mostrar os limites em dias). */
@Injectable()
export class LerParametros {
  constructor(private readonly parametros: LeitorDeParametros) {}

  async executar(u: UsuarioAutenticado): Promise<Record<string, string>> {
    u.exigir('parametro.gerenciar', 'alertas.ver');
    return this.parametros.todos();
  }
}
