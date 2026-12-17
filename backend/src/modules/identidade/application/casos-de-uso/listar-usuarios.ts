import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { RepositorioDeUsuarios, UsuarioListado } from '../portas/usuarios.repositorio';

/** Usuários do sistema (tela de Configurações), por nome. */
@Injectable()
export class ListarUsuarios {
  constructor(private readonly usuarios: RepositorioDeUsuarios) {}

  async executar(u: UsuarioAutenticado): Promise<UsuarioListado[]> {
    u.exigir('usuario.gerenciar');
    return this.usuarios.listar();
  }
}
