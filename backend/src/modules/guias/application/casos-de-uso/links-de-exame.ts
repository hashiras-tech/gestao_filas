import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ehUuid } from '../../../../shared/domain/valores/texto';
import { validarLinks } from '../../domain/nova-guia';
import { RepositorioDeGuias } from '../portas/repositorios';

/** Anexa link de exame (https) a uma guia. */
@Injectable()
export class AdicionarLinkDeExame {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly guias: RepositorioDeGuias,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, guiaId: string, entrada: { url?: unknown; descricao?: unknown }) {
    u.exigir('guia.anexar');
    if (!ehUuid(guiaId)) throw new ErroNaoEncontrado('Guia não encontrada');
    const [link] = validarLinks([entrada]);
    return this.uow.executar(async () => {
      const r = await this.guias.adicionarLink(guiaId, link);
      if (!r) throw new ErroNaoEncontrado('Guia não encontrada');
      await this.auditoria.registrar({
        ator: u, acao: 'CRIAR', entidade: 'guia_link', entidadeId: guiaId,
        resumo: `Adicionou link de exame: ${link.descricao ?? link.url}`, depois: r,
      });
      return r;
    });
  }
}

/** Remove link de exame. Idempotente: remover o que não existe responde ok. */
@Injectable()
export class RemoverLinkDeExame {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly guias: RepositorioDeGuias,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, guiaId: string, linkId: string) {
    u.exigir('guia.anexar');
    if (!ehUuid(guiaId)) throw new ErroNaoEncontrado('Guia não encontrada');
    if (!ehUuid(linkId)) throw new ErroNaoEncontrado('Link não encontrado');
    return this.uow.executar(async () => {
      const antes = await this.guias.removerLink(guiaId, linkId);
      if (antes) {
        await this.auditoria.registrar({
          ator: u, acao: 'EXCLUIR', entidade: 'guia_link', entidadeId: guiaId,
          resumo: `Removeu link de exame: ${antes.descricao ?? antes.url}`, antes,
        });
      }
      return { ok: true };
    });
  }
}
