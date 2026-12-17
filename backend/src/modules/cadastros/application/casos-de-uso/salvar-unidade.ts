import { Injectable } from '@nestjs/common';
import { ErroValidacao } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { dadosDeUnidade, RECURSOS_DE_CADASTRO } from '../../domain/cadastros';
import { RepositorioDeUnidades, Unidade } from '../portas/repositorios';
import { EntradaDeCadastro, GravadorDeCadastro } from './gravar-cadastro';

/** Cria ou altera unidade de saúde. Regras: nome obrigatório; tipo UBS/UPA/HOSPITAL/PSF; região existente. */
@Injectable()
export class SalvarUnidade {
  constructor(
    private readonly unidades: RepositorioDeUnidades,
    private readonly gravador: GravadorDeCadastro,
  ) {}

  async executar(u: UsuarioAutenticado, e: EntradaDeCadastro): Promise<Unidade> {
    u.exigir('cadastro.gerenciar');
    const dados = dadosDeUnidade(e.dados);
    if (dados.regiaoId !== null && !(await this.unidades.regiaoExiste(dados.regiaoId))) {
      throw new ErroValidacao('Região não encontrada');
    }
    return this.gravador.gravar(u, this.unidades, RECURSOS_DE_CADASTRO.unidades, e.id, dados);
  }
}
