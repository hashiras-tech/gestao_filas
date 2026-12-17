import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { dadosDeRegiao, RECURSOS_DE_CADASTRO } from '../../domain/cadastros';
import { Regiao, RepositorioDeRegioes } from '../portas/repositorios';
import { EntradaDeCadastro, GravadorDeCadastro } from './gravar-cadastro';

/** Cria ou altera região sanitária. Regras: nome obrigatório e único. */
@Injectable()
export class SalvarRegiao {
  constructor(
    private readonly regioes: RepositorioDeRegioes,
    private readonly gravador: GravadorDeCadastro,
  ) {}

  async executar(u: UsuarioAutenticado, e: EntradaDeCadastro): Promise<Regiao> {
    u.exigir('cadastro.gerenciar');
    return this.gravador.gravar(u, this.regioes, RECURSOS_DE_CADASTRO.regioes, e.id, dadosDeRegiao(e.dados));
  }
}
