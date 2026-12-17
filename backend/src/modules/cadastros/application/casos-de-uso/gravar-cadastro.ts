import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { mensagemNaoEncontrado } from '../../domain/cadastros';
import { RepositorioDeCadastro } from '../portas/repositorios';

/** Entrada comum dos casos de uso de cadastro: sem `id` cria, com `id` altera. */
export interface EntradaDeCadastro {
  id?: number;
  dados: Record<string, unknown>;
}

/**
 * Grava um cadastro (INSERT ou UPDATE) numa transação e audita com o estado antes e depois.
 * Usado pelos casos de uso de cada cadastro, que validam os dados e a permissão antes.
 */
@Injectable()
export class GravadorDeCadastro {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly auditoria: Auditoria,
  ) {}

  gravar<T extends { id: number; nome: string }, D extends { nome: string }>(
    u: UsuarioAutenticado,
    repo: RepositorioDeCadastro<T, D>,
    entidade: string,
    id: number | undefined,
    dados: D,
  ): Promise<T> {
    return this.uow.executar(async () => {
      let antes: T | undefined;
      let r: T;
      if (id) {
        antes = (await repo.obterParaAlterar(id)) ?? undefined;
        if (!antes) throw new ErroNaoEncontrado(mensagemNaoEncontrado(entidade));
        r = await repo.atualizar(id, dados);
      } else {
        r = await repo.inserir(dados);
      }
      await this.auditoria.registrar({
        ator: u,
        acao: id ? 'ALTERAR' : 'CRIAR',
        entidade,
        entidadeId: r.id,
        resumo: `${id ? 'Alterou' : 'Criou'} ${entidade}: ${dados.nome}`,
        antes,
        depois: r,
      });
      return r;
    });
  }
}
