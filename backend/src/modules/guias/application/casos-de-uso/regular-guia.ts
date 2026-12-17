import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ehUuid } from '../../../../shared/domain/valores/texto';
import { DecisaoDeRegulacao } from '../../domain/regulacao';
import { RepositorioDeGuias } from '../portas/repositorios';

/** Regulação: classificar risco, aprovar, devolver ou indeferir. Tudo com o nome do regulador e auditado. */
@Injectable()
export class RegularGuia {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly guias: RepositorioDeGuias,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: string, entrada: { acao?: unknown; prioridade?: unknown; justificativa?: unknown }) {
    u.exigir('guia.regular');
    if (!ehUuid(id)) throw new ErroNaoEncontrado('Guia não encontrada');
    const decisao = DecisaoDeRegulacao.criar(entrada);

    return this.uow.executar(async () => {
      const g = await this.guias.obterParaAlterar(id);
      if (!g) throw new ErroNaoEncontrado('Guia não encontrada');
      const antes = { status: g.status, prioridade: g.prioridade };
      g.regular(decisao, u.nome);
      await this.guias.salvar(g);
      await this.auditoria.registrar({
        ator: u,
        acao: 'REGULAR',
        entidade: 'guia',
        entidadeId: id,
        resumo: `${decisao.verbo} guia${decisao.justificativa ? `: ${decisao.justificativa}` : ''}`,
        antes,
        depois: { status: g.status, prioridade: g.prioridade },
      });
      return { ok: true, status: g.status, prioridade: g.prioridade };
    });
  }
}
