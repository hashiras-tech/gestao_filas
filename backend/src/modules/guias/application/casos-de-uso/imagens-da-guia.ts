import { Injectable } from '@nestjs/common';
import { ArmazenamentoDeAnexos, ArquivoEnviado } from '../../../../shared/application/portas/anexos';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado, ErroValidacao } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ehUuid, textoOuNulo } from '../../../../shared/domain/valores/texto';
import { RepositorioDeGuias } from '../portas/repositorios';

/** Anexa mais uma imagem (ou PDF) enviada do computador a uma guia existente. Arquivo original, sem recompressão. */
@Injectable()
export class AdicionarImagemDaGuia {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly guias: RepositorioDeGuias,
    private readonly anexos: ArmazenamentoDeAnexos,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, guiaId: string, e: { arquivo: ArquivoEnviado | null; descricao?: unknown }) {
    u.exigir('guia.anexar', 'guia.cadastrar');
    if (!ehUuid(guiaId)) throw new ErroNaoEncontrado('Guia não encontrada');
    const arquivo = e.arquivo;
    if (!arquivo) throw new ErroValidacao('Envie a foto no campo "arquivo"');
    const descricao = textoOuNulo(e.descricao)?.slice(0, 300) ?? null;

    return this.uow.executar(async () => {
      const numero = await this.guias.numeroDaGuia(guiaId);
      if (!numero) throw new ErroNaoEncontrado('Guia não encontrada');
      const anexoId = await this.anexos.salvar(arquivo);
      const id = await this.guias.adicionarImagem(guiaId, { anexoId, descricao, origem: 'UPLOAD', usuario: u.nome });
      const tamanho = arquivo.bytes.byteLength;
      await this.auditoria.registrar({
        ator: u,
        acao: 'CRIAR',
        entidade: 'guia_anexo',
        entidadeId: guiaId,
        resumo: `Anexou imagem à guia ${numero} (${Math.round(tamanho / 1024)} KB)`,
        depois: { anexoId, mime: arquivo.mime, tamanho, descricao },
      });
      return { id, anexoId };
    });
  }
}

/** Tira uma imagem da guia. O id é o da linha em `guia_anexo`; o arquivo fica guardado (auditoria). */
@Injectable()
export class RemoverImagemDaGuia {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly guias: RepositorioDeGuias,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, guiaId: string, id: string) {
    u.exigir('guia.anexar');
    if (!ehUuid(guiaId)) throw new ErroNaoEncontrado('Guia não encontrada');
    if (!ehUuid(id)) throw new ErroNaoEncontrado('Anexo não encontrado');
    return this.uow.executar(async () => {
      const antes = await this.guias.removerImagem(guiaId, id);
      if (!antes) throw new ErroNaoEncontrado('Anexo não encontrado');
      await this.auditoria.registrar({ ator: u, acao: 'EXCLUIR', entidade: 'guia_anexo', entidadeId: guiaId, resumo: 'Removeu imagem da guia', antes });
      return { ok: true };
    });
  }
}
