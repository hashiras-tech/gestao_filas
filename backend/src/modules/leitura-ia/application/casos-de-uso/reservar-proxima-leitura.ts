import { Injectable } from '@nestjs/common';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoAutenticado } from '../../../../shared/domain/erros';
import { enviar, tokenBearer } from '../../domain/leitura';
import { PedidoDeLeitura } from '../../domain/pedido';
import { RepositorioDeLeituras } from '../portas/leituras';
import { CredenciaisDaIa } from '../portas/servidor-de-ia';
import { MontarPedido } from './montar-pedido';

/**
 * Modo PULL: a IA pega a próxima leitura PENDENTE (a mais antiga), que fica ENVIADA e reservada para ela.
 * Autenticada só pelo IA_TOKEN (nem JWT de sessão nem token de integração servem). null = nada pendente (204).
 */
@Injectable()
export class ReservarProximaLeitura {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly leituras: RepositorioDeLeituras,
    private readonly credenciais: CredenciaisDaIa,
    private readonly montar: MontarPedido,
    private readonly relogio: Relogio,
  ) {}

  async executar(authorization: string | undefined): Promise<PedidoDeLeitura | null> {
    if (!this.credenciais.tokenDaIaConfere(tokenBearer(authorization))) throw new ErroNaoAutenticado('Token da IA inválido');
    return this.uow.executar(async () => {
      const l = await this.leituras.travarProximaPendente();
      const s = l && enviar(l);
      if (!l || !s) return null;
      await this.leituras.mudarSituacao(l.id, s, this.relogio.agora());
      return this.montar.executar(l);
    });
  }
}
