import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { CatalogoDePermissoes, PermissaoDoCatalogo } from '../portas/papeis.repositorio';

/** Catálogo de permissões (para montar papéis e a tela de usuários). */
@Injectable()
export class ListarPermissoes {
  constructor(private readonly catalogo: CatalogoDePermissoes) {}

  async executar(u: UsuarioAutenticado): Promise<PermissaoDoCatalogo[]> {
    u.exigir('papel.gerenciar', 'usuario.gerenciar');
    return this.catalogo.listar();
  }
}
