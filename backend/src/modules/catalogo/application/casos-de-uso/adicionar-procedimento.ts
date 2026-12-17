import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado, ErroValidacao } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { inteiro, soDigitos, textoOuNulo } from '../../../../shared/domain/valores/texto';
import { tipoDoProcedimento } from '../../domain/procedimento';
import { ProcedimentoDoCatalogo, RepositorioDeProcedimentos } from '../portas/repositorios';

export interface EntradaAdicionarProcedimento {
  sigtapCodigo?: unknown;
  especialidadeId?: unknown;
  tipo?: unknown;
  nome?: unknown;
}

/** Adiciona um procedimento do SIGTAP ao catálogo do município (valor de referência = SIGTAP). */
@Injectable()
export class AdicionarProcedimento {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly procedimentos: RepositorioDeProcedimentos,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, e: EntradaAdicionarProcedimento): Promise<ProcedimentoDoCatalogo> {
    u.exigir('catalogo.gerenciar');
    const codigo = soDigitos(e.sigtapCodigo);

    return this.uow.executar(async () => {
      const s = codigo ? await this.procedimentos.sigtapParaCatalogo(codigo) : null;
      if (!s) throw new ErroNaoEncontrado('Procedimento SIGTAP não encontrado');
      const especialidadeId = inteiro(e.especialidadeId);
      if (!especialidadeId) throw new ErroValidacao('Especialidade obrigatória');
      if (!(await this.procedimentos.especialidadeExiste(especialidadeId))) throw new ErroValidacao('Especialidade não encontrada');

      const r = await this.procedimentos.inserir({
        nome: textoOuNulo(e.nome) ?? s.nome,
        tipo: tipoDoProcedimento(e.tipo, codigo),
        especialidadeId,
        sigtapCodigo: codigo,
        valor: s.valor,
      });
      await this.auditoria.registrar({
        ator: u,
        acao: 'CRIAR',
        entidade: 'procedimento',
        entidadeId: r.id,
        resumo: `Adicionou ao catálogo: ${codigo} ${r.nome}`,
        depois: r,
      });
      return r;
    });
  }
}
