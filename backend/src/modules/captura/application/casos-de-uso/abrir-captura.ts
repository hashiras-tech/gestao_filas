import { Injectable } from '@nestjs/common';
import { Auditoria } from '../../../../shared/application/portas/auditoria';
import { LeitorDeParametros } from '../../../../shared/application/portas/parametros';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ehUuid, textoOuNulo } from '../../../../shared/domain/valores/texto';
import { caminhoDoCelular, expiraEm, validadeEmMinutos } from '../../domain/captura';
import { GeradorDeTokenDeCaptura, RepositorioDeCapturas } from '../portas/capturas';

export interface CapturaCriada {
  id: string;
  token: string;
  caminho: string;
  expiraEm: Date;
  maxArquivos: number;
}

/**
 * Abre a captura de foto pelo celular (o computador mostra o QR code). Com `guiaId`, as fotos entram direto na guia;
 * sem, ficam aguardando a guia em cadastro. Uma captura aberta por usuário: as anteriores são encerradas.
 */
@Injectable()
export class AbrirCaptura {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly capturas: RepositorioDeCapturas,
    private readonly tokens: GeradorDeTokenDeCaptura,
    private readonly parametros: LeitorDeParametros,
    private readonly relogio: Relogio,
    private readonly auditoria: Auditoria,
  ) {}

  async executar(u: UsuarioAutenticado, entrada: { guiaId?: unknown }): Promise<CapturaCriada> {
    u.exigir('guia.cadastrar', 'guia.anexar');
    const informado = textoOuNulo(entrada.guiaId);
    if (informado !== null && !ehUuid(informado)) throw new ErroNaoEncontrado('Guia não encontrada');
    const guiaId = informado;
    if (guiaId && !(await this.capturas.guiaExiste(guiaId))) throw new ErroNaoEncontrado('Guia não encontrada');
    const minutos = validadeEmMinutos((await this.parametros.todos()).captura_validade_min);
    const { token, hash } = this.tokens.novo();

    return this.uow.executar(async () => {
      const agora = this.relogio.agora();
      await this.capturas.encerrarAbertasDoUsuario(u.id, agora);
      const c = await this.capturas.inserir({ tokenHash: hash, usuarioId: u.id, guiaId, expiraEm: expiraEm(agora, minutos) });
      await this.auditoria.registrar({
        ator: u,
        acao: 'CRIAR',
        entidade: 'captura',
        entidadeId: c.id,
        resumo: `Abriu captura de foto pelo celular${guiaId ? ' para guia existente' : ''}`,
      });
      return { id: c.id, token, caminho: caminhoDoCelular(token), expiraEm: c.expiraEm, maxArquivos: c.maxArquivos };
    });
  }
}
