import { Injectable } from '@nestjs/common';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { LinhaFinanceira, Orcamento, RepositorioFinanceiro } from '../portas/repositorios';

/** Orçamento municipal e demanda reprimida (guias abertas × valor do procedimento). */
@Injectable()
export class ConsultarFinanceiro {
  constructor(private readonly financeiro: RepositorioFinanceiro) {}

  async executar(u: UsuarioAutenticado): Promise<{ orcamento: Orcamento | null; linhas: LinhaFinanceira[] }> {
    u.exigir('financeiro.ver');
    const orcamento = await this.financeiro.orcamento();
    const linhas = await this.financeiro.demandaPorProcedimento();
    return { orcamento, linhas };
  }
}
