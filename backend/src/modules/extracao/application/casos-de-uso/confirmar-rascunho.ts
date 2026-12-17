import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { CadastrarGuia, GuiaCadastrada } from '../../../guias/application/casos-de-uso/cadastrar-guia';
import { idDoRascunho } from '../../domain/rascunho';
import { RepositorioDeRascunhos } from '../portas/rascunhos';

/**
 * Revisão humana: o digitador confere/corrige os campos lidos e a guia entra na fila.
 * Tudo numa transação: rascunho travado, guia cadastrada (com o mesmo anexo, sem duplicar o binário) e rascunho
 * marcado CONFIRMADO. Se o cadastro falhar, o rascunho continua como estava.
 * `capturaId`: fotos tiradas pelo celular durante a revisão também entram na guia.
 */
@Injectable()
export class ConfirmarRascunho {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly rascunhos: RepositorioDeRascunhos,
    private readonly cadastrarGuia: CadastrarGuia,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: string, campos: Record<string, unknown>, capturaId?: string | null): Promise<GuiaCadastrada> {
    u.exigir('guia.cadastrar');
    const rascunhoId = idDoRascunho(id);

    return this.uow.executar(async () => {
      const r = await this.rascunhos.travar(rascunhoId);
      if (!r) throw new ErroNaoEncontrado('Rascunho não encontrado');
      r.garantirConfirmavel();
      const revisados = { ...campos, caixa: campos.caixa ?? r.caixa ?? '' };
      const g = await this.cadastrarGuia.executar(u, {
        campos: revisados,
        anexoExistenteId: r.anexoId,
        rascunhoId: r.id,
        capturaId,
      });
      r.confirmar(g.id, u.id, revisados);
      await this.rascunhos.salvar(r);
      await this.auditoria.registrar({
        ator: u,
        acao: 'ALTERAR',
        entidade: 'guia_rascunho',
        entidadeId: r.id,
        resumo: 'Confirmou guia lida por IA',
        depois: { status: r.status, guiaId: g.id },
      });
      return g;
    });
  }
}
