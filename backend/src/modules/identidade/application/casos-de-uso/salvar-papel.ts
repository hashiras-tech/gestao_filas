import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroConflito, ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { EntradaFichaDePapel, exigirQueNaoPercaAGestao, FichaDePapel } from '../../domain/papel';
import { CatalogoDePermissoes, PapelDetalhado, RepositorioDePapeis } from '../portas/papeis.repositorio';

export interface EntradaSalvarPapel extends EntradaFichaDePapel {
  /** Ausente = criar. */
  id?: number;
}

/**
 * Cria ou altera papel (RBAC). Regras: nome obrigatório; permissões existentes; código gerado do nome e único
 * (só na criação); o papel de quem está alterando não pode perder `papel.gerenciar`. Vale na próxima requisição
 * de cada usuário do papel (a sessão recarrega as permissões do banco).
 */
@Injectable()
export class SalvarPapel {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly papeis: RepositorioDePapeis,
    private readonly catalogo: CatalogoDePermissoes,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, e: EntradaSalvarPapel): Promise<PapelDetalhado> {
    u.exigir('papel.gerenciar');
    const id = e.id;
    const ficha = FichaDePapel.criar(e);
    ficha.exigirPermissoesExistentes(await this.catalogo.codigos());

    return this.uow.executar(async () => {
      let antes: PapelDetalhado | undefined;
      let pid: number;
      if (id) {
        const atual = await this.papeis.travar(id);
        if (!atual) throw new ErroNaoEncontrado('Papel não encontrado');
        antes = atual;
        exigirQueNaoPercaAGestao((await this.papeis.papelIdDoUsuario(u.id)) === id, ficha.permissoes);
        await this.papeis.atualizar(id, { nome: ficha.nome, descricao: ficha.descricao });
        pid = id;
      } else {
        const novo = await this.papeis.inserir({ codigo: ficha.codigo, nome: ficha.nome, descricao: ficha.descricao });
        if (novo === null) throw new ErroConflito('Já existe papel com esse código');
        pid = novo;
      }
      await this.papeis.definirPermissoes(pid, ficha.permissoes);
      const depois = (await this.papeis.obter(pid))!;
      await this.auditoria.registrar({
        ator: u,
        acao: id ? 'ALTERAR' : 'CRIAR',
        entidade: 'papel',
        entidadeId: pid,
        resumo: `${id ? 'Alterou' : 'Criou'} papel ${depois.nome}`,
        antes,
        depois,
      });
      return depois;
    });
  }
}
