import { Injectable } from '@nestjs/common';
import { AssinadorDeAnexos } from '../../../../shared/application/portas/anexos';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { idDoRascunho, loteDoFiltro, STATUS_EM_ABERTO, StatusRascunho, statusDoFiltro } from '../../domain/rascunho';
import { ConsultaDeRascunhos, DetalheDoRascunho, ResumoDoRascunho } from '../portas/rascunhos';

/** Lista rascunhos: de um lote (todos os status), por status (`EXTRAIDO,FALHA`) ou, sem filtro, os em aberto. */
@Injectable()
export class ListarRascunhos {
  constructor(private readonly consulta: ConsultaDeRascunhos) {}

  async executar(u: UsuarioAutenticado, q: { loteId?: unknown; status?: unknown }): Promise<ResumoDoRascunho[]> {
    u.exigir('guia.cadastrar');
    const loteId = loteDoFiltro(q.loteId);
    let status: StatusRascunho[] = [];
    if (q.status) status = statusDoFiltro(q.status);
    else if (!loteId) status = [...STATUS_EM_ABERTO];
    return this.consulta.listar({ loteId, status });
  }
}

export type RascunhoParaRevisao = Omit<DetalheDoRascunho, 'anexoId'> & { anexoUrl: string };

/** Um rascunho com os campos lidos e o link assinado (1 h) da imagem original, para a revisão lado a lado. */
@Injectable()
export class ObterRascunho {
  constructor(
    private readonly consulta: ConsultaDeRascunhos,
    private readonly assinador: AssinadorDeAnexos,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: string): Promise<RascunhoParaRevisao> {
    u.exigir('guia.cadastrar');
    const r = await this.consulta.obter(idDoRascunho(id));
    if (!r) throw new ErroNaoEncontrado('Rascunho não encontrado');
    // Os campos lidos são dado pessoal do paciente (LGPD): a abertura fica na trilha.
    await this.auditoria.registrar({ ator: u, acao: 'VISUALIZAR', entidade: 'guia_rascunho', entidadeId: r.id, resumo: 'Abriu guia lida por IA para revisão' });
    const { anexoId, ...resto } = r;
    return { ...resto, anexoUrl: this.assinador.assinar(anexoId) };
  }
}
