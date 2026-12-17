import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { valoresDoOrcamento } from '../../domain/orcamento';
import { Orcamento, RepositorioFinanceiro } from '../portas/repositorios';

/** Atualiza o orçamento municipal (valores >= 0) e audita antes/depois. */
@Injectable()
export class SalvarOrcamento {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly financeiro: RepositorioFinanceiro,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, entrada: Record<string, unknown>): Promise<Orcamento> {
    u.exigir('financeiro.editar');
    const valores = valoresDoOrcamento(entrada);
    return this.uow.executar(async () => {
      const antes = await this.financeiro.orcamento({ travar: true });
      const o = await this.financeiro.salvarOrcamento(valores);
      await this.auditoria.registrar({
        ator: u,
        acao: 'ALTERAR',
        entidade: 'orcamento',
        entidadeId: o.id,
        resumo: 'Alterou o orçamento municipal',
        antes: antes ?? undefined,
        depois: o,
      });
      return o;
    });
  }
}
