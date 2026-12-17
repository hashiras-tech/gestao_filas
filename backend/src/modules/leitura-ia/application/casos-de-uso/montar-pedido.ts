import { Injectable } from '@nestjs/common';
import { AssinadorDeAnexos } from '../../../../shared/application/portas/anexos';
import { montarPedido, PedidoDeLeitura } from '../../domain/pedido';
import { RepositorioDeLeituras } from '../portas/leituras';
import { CredenciaisDaIa } from '../portas/servidor-de-ia';

/**
 * Monta o pedido (push ou pull) de uma leitura que acabou de virar ENVIADA, na transação corrente.
 * Gera um token de retorno novo: o de um pedido anterior da mesma leitura deixa de valer. Só o hash fica no banco.
 */
@Injectable()
export class MontarPedido {
  constructor(
    private readonly leituras: RepositorioDeLeituras,
    private readonly credenciais: CredenciaisDaIa,
    private readonly assinador: AssinadorDeAnexos,
  ) {}

  async executar(l: { id: string; anexoId: string }): Promise<PedidoDeLeitura> {
    const { token, hash } = this.credenciais.novoTokenDeRetorno();
    await this.leituras.gravarHashDoRetorno(l.id, hash);
    const a = await this.leituras.dadosDoAnexo(l.anexoId);
    return montarPedido({
      extracaoId: l.id,
      urlPublica: this.credenciais.urlPublica,
      caminhoDaImagem: this.assinador.assinar(l.anexoId),
      mime: a?.mime ?? null,
      tamanho: a?.tamanho ?? null,
      tokenDeRetorno: token,
    });
  }
}
