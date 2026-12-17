import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroConflito, ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import {
  ehRecursoDeCadastro, mensagemEmUso, mensagemNaoEncontrado, RECURSOS_DE_CADASTRO, RecursoDeCadastro,
} from '../../domain/cadastros';
import {
  RepositorioDeCadastro, RepositorioDeEspecialidades, RepositorioDePrestadores, RepositorioDeRegioes, RepositorioDeUnidades,
} from '../portas/repositorios';

export interface EntradaExcluirCadastro {
  recurso: RecursoDeCadastro;
  id: number;
}

/** Exclui unidade, região, prestador ou especialidade se nada depender dele; senão 409 com mensagem amigável. */
@Injectable()
export class ExcluirCadastro {
  private readonly repositorios: Record<RecursoDeCadastro, RepositorioDeCadastro<{ id: number; nome: string }, never>>;

  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly auditoria: Auditoria,
    unidades: RepositorioDeUnidades,
    regioes: RepositorioDeRegioes,
    prestadores: RepositorioDePrestadores,
    especialidades: RepositorioDeEspecialidades,
  ) {
    this.repositorios = { unidades, regioes, prestadores, especialidades };
  }

  async executar(u: UsuarioAutenticado, e: EntradaExcluirCadastro): Promise<{ ok: true }> {
    u.exigir('cadastro.gerenciar');
    if (!ehRecursoDeCadastro(e.recurso)) throw new ErroNaoEncontrado('Recurso não encontrado');
    const entidade = RECURSOS_DE_CADASTRO[e.recurso];
    const repo = this.repositorios[e.recurso];

    return this.uow.executar(async () => {
      const antes = await repo.obterParaAlterar(e.id);
      if (!antes) throw new ErroNaoEncontrado(mensagemNaoEncontrado(entidade));
      if (!(await repo.excluir(e.id))) throw new ErroConflito(mensagemEmUso(entidade));
      await this.auditoria.registrar({
        ator: u,
        acao: 'EXCLUIR',
        entidade,
        entidadeId: e.id,
        resumo: `Excluiu ${entidade}: ${antes.nome}`,
        antes,
      });
      return { ok: true };
    });
  }
}
