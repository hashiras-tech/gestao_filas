import { Injectable, Logger } from '@nestjs/common';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { enviar, falhaNoEnvio } from '../../domain/leitura';
import { PedidoDeLeitura } from '../../domain/pedido';
import { RepositorioDeLeituras } from '../portas/leituras';
import { ServidorDeIa } from '../portas/servidor-de-ia';
import { AplicarResultado } from './aplicar-resultado';
import { MontarPedido } from './montar-pedido';

/**
 * Modo PUSH: envia a leitura à IA (POST <IA_URL>). Sem IA_URL, não faz nada (a IA busca por pull).
 * Só sai de PENDENTE e gasta uma tentativa. A chamada HTTP fica FORA da transação (até 25 s).
 * 200 com resultado: aplica na hora. 202: aguarda o callback. Falha: volta a PENDENTE, ou ERRO depois da 3ª.
 */
@Injectable()
export class DespacharLeitura {
  private readonly log = new Logger('LeituraIa');

  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly leituras: RepositorioDeLeituras,
    private readonly servidor: ServidorDeIa,
    private readonly montar: MontarPedido,
    private readonly aplicar: AplicarResultado,
    private readonly relogio: Relogio,
  ) {}

  async executar(id: string): Promise<void> {
    if (!this.servidor.configurado) return;
    const pedido = await this.uow.executar(async (): Promise<PedidoDeLeitura | null> => {
      const l = await this.leituras.travar(id);
      const s = l && enviar(l);
      if (!l || !s) return null;
      await this.leituras.mudarSituacao(id, s, this.relogio.agora());
      return this.montar.executar(l);
    });
    if (!pedido) return;
    try {
      const r = await this.servidor.enviar(pedido);
      if (r.tipo === 'RESULTADO') await this.aplicar.executar(id, r.corpo);
    } catch (e) {
      const motivo = e instanceof Error ? e.message : String(e);
      await this.uow.executar(async () => {
        const l = await this.leituras.travar(id);
        const s = l && falhaNoEnvio(l, motivo);
        if (s) await this.leituras.mudarSituacao(id, s);
      });
    }
  }

  /** Sem segurar a resposta HTTP. Chame DEPOIS do commit (fora da UnidadeDeTrabalho), senão a leitura não existe ainda. */
  emSegundoPlano(id: string): void {
    // Só o id e a mensagem: nada dos campos lidos (dados pessoais) vai para o log.
    this.executar(id).catch((e: unknown) => this.log.error(`Leitura ${id}: ${e instanceof Error ? e.message : String(e)}`));
  }
}
