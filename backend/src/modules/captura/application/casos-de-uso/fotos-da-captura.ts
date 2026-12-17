import { Injectable } from '@nestjs/common';
import { FotosDaCaptura } from '../../../../shared/application/portas/captura-e-leitura';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ehUuid } from '../../../../shared/domain/valores/texto';
import { RepositorioDeCapturas } from '../portas/capturas';

/**
 * Implementação da porta usada por guias/extracao (cadastro com `capturaId`) e identidade (logout/inatividade).
 * Roda na transação de quem chama: se o cadastro da guia falhar, as fotos continuam na captura.
 */
@Injectable()
export class FotosDaCapturaServico extends FotosDaCaptura {
  constructor(
    private readonly capturas: RepositorioDeCapturas,
    private readonly relogio: Relogio,
  ) {
    super();
  }

  async vincularAGuia(u: UsuarioAutenticado, capturaId: string, guiaId: string): Promise<number> {
    if (!ehUuid(capturaId) || !(await this.capturas.travarSemGuiaDoUsuario(capturaId, u.id))) {
      throw new ErroNaoEncontrado('Captura não encontrada');
    }
    const n = await this.capturas.vincularFotos(capturaId, guiaId, u.nome);
    await this.capturas.marcarGuiaEEncerrar(capturaId, guiaId, this.relogio.agora());
    return n;
  }

  encerrarDoUsuario(usuarioId: number): Promise<void> {
    return this.capturas.encerrarAbertasDoUsuario(usuarioId, this.relogio.agora());
  }
}
