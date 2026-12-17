import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { PapelDetalhado, RepositorioDePapeis } from '../portas/papeis.repositorio';

/** Papéis com permissões e quantidade de usuários (o cadastro de usuário também precisa da lista). */
@Injectable()
export class ListarPapeis {
  constructor(private readonly papeis: RepositorioDePapeis) {}

  async executar(u: UsuarioAutenticado): Promise<PapelDetalhado[]> {
    u.exigir('papel.gerenciar', 'usuario.gerenciar');
    return this.papeis.listar();
  }
}
