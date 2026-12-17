import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { LeitorDeParametros } from '../../../../shared/application/portas/parametros';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { alteracaoDeParametros, paraAuditoria } from '../../domain/parametros';
import { GravadorDeParametros } from '../portas/repositorios';

/**
 * Altera os dias dos alertas (inteiros >= 1) e a data de corte do acervo.
 * Valida tudo antes de gravar; devolve todos os parâmetros; audita antes/depois (sem a data da sincronização SIGTAP).
 */
@Injectable()
export class SalvarParametros {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly leitor: LeitorDeParametros,
    private readonly gravador: GravadorDeParametros,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, entrada: Record<string, unknown>): Promise<Record<string, string>> {
    u.exigir('parametro.gerenciar');
    const alteracao = alteracaoDeParametros(entrada);
    return this.uow.executar(async () => {
      const antes = await this.leitor.todos();
      for (const [chave, valor] of Object.entries(alteracao)) await this.gravador.atualizar(chave, valor);
      const depois = await this.leitor.todos();
      await this.auditoria.registrar({
        ator: u,
        acao: 'ALTERAR',
        entidade: 'parametro',
        entidadeId: null,
        resumo: 'Alterou parâmetros do sistema',
        antes: paraAuditoria(antes),
        depois: paraAuditoria(depois),
      });
      return depois;
    });
  }
}
