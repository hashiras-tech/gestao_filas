import { Injectable } from '@nestjs/common';
import { ErroConflito } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { dadosDeEspecialidade, RECURSOS_DE_CADASTRO } from '../../domain/cadastros';
import { Especialidade, RepositorioDeEspecialidades } from '../portas/repositorios';
import { EntradaDeCadastro, GravadorDeCadastro } from './gravar-cadastro';

/**
 * Cria ou altera especialidade (também usada na criação rápida da tela SIGTAP, por isso aceita catalogo.gerenciar).
 * Duplicidade sem diferenciar maiúsculas: ao criar, devolve a existente; ao alterar, conflito.
 */
@Injectable()
export class SalvarEspecialidade {
  constructor(
    private readonly especialidades: RepositorioDeEspecialidades,
    private readonly gravador: GravadorDeCadastro,
  ) {}

  async executar(u: UsuarioAutenticado, e: EntradaDeCadastro): Promise<Especialidade> {
    u.exigir('cadastro.gerenciar', 'catalogo.gerenciar');
    const dados = dadosDeEspecialidade(e.dados);
    const dup = await this.especialidades.mesmoNome(dados.nome, e.id ?? null);
    if (dup) {
      if (!e.id) return dup;
      throw new ErroConflito('Já existe especialidade com esse nome');
    }
    return this.gravador.gravar(u, this.especialidades, RECURSOS_DE_CADASTRO.especialidades, e.id, dados);
  }
}
