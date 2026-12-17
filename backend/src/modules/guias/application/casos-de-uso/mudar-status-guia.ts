import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado, ErroValidacao } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ehUuid, textoOuNulo } from '../../../../shared/domain/valores/texto';
import { ehStatusGuia } from '../../domain/status';
import { RepositorioDeGuias } from '../portas/repositorios';

/** Transições fora da regulação: reenviar pendência, agendar, remarcar, encerrar (cada uma com sua permissão). */
@Injectable()
export class MudarStatusGuia {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly guias: RepositorioDeGuias,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, id: string, entrada: { status?: unknown; observacao?: unknown }) {
    if (!ehUuid(id)) throw new ErroNaoEncontrado('Guia não encontrada');
    const para = entrada.status;
    if (!ehStatusGuia(para)) throw new ErroValidacao('Status inválido');
    const observacao = textoOuNulo(entrada.observacao);

    return this.uow.executar(async () => {
      const g = await this.guias.obterParaAlterar(id);
      if (!g) throw new ErroNaoEncontrado('Guia não encontrada');
      const permissao = g.permissaoParaMudarPara(para);
      if (permissao === null) return { ok: true };
      u.exigir(permissao);
      const de = g.status;
      g.mudarStatus(para, u.nome, observacao);
      await this.guias.salvar(g);
      await this.auditoria.registrar({
        ator: u,
        acao: 'STATUS',
        entidade: 'guia',
        entidadeId: id,
        resumo: `Mudou situação para ${para}${observacao ? `: ${observacao}` : ''}`,
        antes: { status: de },
        depois: { status: para },
      });
      return { ok: true };
    });
  }
}
