import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado, ErroValidacao } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { inteiro, textoOuNulo } from '../../../../shared/domain/valores/texto';
import { ehTipoDeProcedimento } from '../../domain/procedimento';
import { novoValorDoProcedimento } from '../../domain/valor';
import { ProcedimentoDoCatalogo, RepositorioDeProcedimentos } from '../portas/repositorios';

export interface EntradaAtualizarProcedimento {
  nome?: unknown;
  especialidadeId?: unknown;
  tipo?: unknown;
  valor?: unknown;
  valorManual?: unknown;
}

/**
 * Edita um procedimento do catálogo. Valor informado pelo gestor fica "manual" (a sincronização SIGTAP não sobrescreve);
 * `valorManual: false` volta a seguir o valor oficial do SIGTAP.
 */
@Injectable()
export class AtualizarProcedimento {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly procedimentos: RepositorioDeProcedimentos,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: number, e: EntradaAtualizarProcedimento): Promise<ProcedimentoDoCatalogo> {
    u.exigir('catalogo.gerenciar');

    return this.uow.executar(async () => {
      const p = await this.procedimentos.obterParaAlterar(id);
      if (!p) throw new ErroNaoEncontrado('Procedimento não encontrado');
      const oficial = e.valorManual === false ? await this.procedimentos.valorOficial(p.sigtapCodigo) : null;
      const { valor, manual } = novoValorDoProcedimento({ valor: p.valor, manual: p.valorManual }, e, oficial);
      const especialidadeId = inteiro(e.especialidadeId) ?? p.especialidadeId;
      if (especialidadeId !== p.especialidadeId && !(await this.procedimentos.especialidadeExiste(especialidadeId))) {
        throw new ErroValidacao('Especialidade não encontrada');
      }

      const r = await this.procedimentos.alterar(id, {
        nome: textoOuNulo(e.nome) ?? p.nome,
        tipo: ehTipoDeProcedimento(e.tipo) ? e.tipo : p.tipo,
        especialidadeId,
        valor,
        valorManual: manual,
      });
      await this.auditoria.registrar({
        ator: u,
        acao: 'ALTERAR',
        entidade: 'procedimento',
        entidadeId: id,
        resumo: `Alterou procedimento do catálogo: ${r.nome}`,
        antes: p,
        depois: r,
      });
      return r;
    });
  }
}
