import { Injectable } from '@nestjs/common';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoAutenticado, ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { ehUuid } from '../../../../shared/domain/valores/texto';
import { tokenBearer } from '../../domain/leitura';
import { RepositorioDeLeituras } from '../portas/leituras';
import { CredenciaisDaIa } from '../portas/servidor-de-ia';
import { AplicarResultado } from './aplicar-resultado';

export type RespostaDoRetorno = { ok: true; jaConcluida?: true };

/**
 * Retorno da IA (push assíncrono ou pull): autenticado pelo token de retorno do próprio pedido (hash, tempo constante).
 * Repetir o retorno de uma leitura já CONCLUIDA não muda nada (`jaConcluida`).
 */
@Injectable()
export class ReceberResultado {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly leituras: RepositorioDeLeituras,
    private readonly credenciais: CredenciaisDaIa,
    private readonly aplicar: AplicarResultado,
  ) {}

  async executar(id: string, authorization: string | undefined, corpo: unknown): Promise<RespostaDoRetorno> {
    if (!ehUuid(id)) throw new ErroNaoEncontrado('Extração não encontrada');
    return this.uow.executar(async () => {
      const l = await this.leituras.travar(id);
      if (!l) throw new ErroNaoEncontrado('Extração não encontrada');
      if (!this.credenciais.tokenDeRetornoConfere(tokenBearer(authorization), l.callbackHash)) {
        throw new ErroNaoAutenticado('Token de retorno inválido');
      }
      if (l.status === 'CONCLUIDA') return { ok: true, jaConcluida: true };
      await this.aplicar.executar(id, corpo);
      return { ok: true };
    });
  }
}
