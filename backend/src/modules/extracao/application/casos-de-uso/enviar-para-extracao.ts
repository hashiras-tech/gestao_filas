import { Injectable } from '@nestjs/common';
import { ArmazenamentoDeAnexos, ArquivoEnviado, MIMES_ACEITOS } from '../../../../shared/application/portas/anexos';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroValidacao } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { DadosDoEnvio, StatusRascunho } from '../../domain/rascunho';
import { RepositorioDeRascunhos } from '../portas/rascunhos';

export interface EntradaEnviarParaExtracao {
  arquivo: ArquivoEnviado | null;
  loteId?: unknown;
  caixa?: unknown;
  /** Por padrão, o nome original do arquivo. */
  nomeArquivo?: unknown;
}

/** Recebe uma foto/PDF de guia e põe na fila de leitura da IA (rascunho PENDENTE). */
@Injectable()
export class EnviarParaExtracao {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly rascunhos: RepositorioDeRascunhos,
    private readonly anexos: ArmazenamentoDeAnexos,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, e: EntradaEnviarParaExtracao): Promise<{ id: string; loteId: string | null; status: StatusRascunho }> {
    u.exigir('guia.cadastrar');
    const arquivo = e.arquivo;
    if (!arquivo) throw new ErroValidacao('Envie o arquivo da guia');
    if (!MIMES_ACEITOS[arquivo.mime]) throw new ErroValidacao('Arquivo deve ser PNG, JPG, WEBP ou PDF');
    if (!arquivo.bytes.length) throw new ErroValidacao('Arquivo vazio');
    const d = DadosDoEnvio.criar({ loteId: e.loteId, caixa: e.caixa, nomeArquivo: e.nomeArquivo ?? arquivo.nome });

    return this.uow.executar(async () => {
      const anexoId = await this.anexos.salvar(arquivo);
      const r = await this.rascunhos.inserir({ ...d, anexoId, criadoPor: u.id });
      await this.auditoria.registrar({
        ator: u,
        acao: 'CRIAR',
        entidade: 'guia_rascunho',
        entidadeId: r.id,
        resumo: `Enviou guia para leitura por IA${d.nomeArquivo ? ` (${d.nomeArquivo})` : ''}`,
        depois: { loteId: d.loteId, caixa: d.caixa, mime: arquivo.mime, bytes: arquivo.bytes.length },
      });
      return r;
    });
  }
}
