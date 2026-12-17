import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { exigirQuePossaExcluir } from '../../domain/papel';
import { RepositorioDePapeis } from '../portas/papeis.repositorio';

/** Exclui papel criado pela gerência. Papéis do sistema e papéis com usuários ficam (409). */
@Injectable()
export class ExcluirPapel {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly papeis: RepositorioDePapeis,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: number): Promise<{ ok: true }> {
    u.exigir('papel.gerenciar');
    return this.uow.executar(async () => {
      const p = await this.papeis.travar(id);
      if (!p) throw new ErroNaoEncontrado('Papel não encontrado');
      exigirQuePossaExcluir(p);
      await this.papeis.excluir(id);
      await this.auditoria.registrar({ ator: u, acao: 'EXCLUIR', entidade: 'papel', entidadeId: id, resumo: `Excluiu papel ${p.nome}`, antes: p });
      return { ok: true as const };
    });
  }
}
