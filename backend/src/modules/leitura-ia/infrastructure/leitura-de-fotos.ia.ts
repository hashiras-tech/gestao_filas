import { Injectable } from '@nestjs/common';
import { LeituraDeFotos, LeituraIaResumo } from '../../../shared/application/portas/captura-e-leitura';
import { DespacharLeitura } from '../application/casos-de-uso/despachar-leitura';
import { SituacaoDasLeituras } from '../application/casos-de-uso/situacao-das-leituras';
import { SolicitarLeitura } from '../application/casos-de-uso/solicitar-leitura';

/** Porta LeituraDeFotos (usada pelo módulo captura) ligada aos casos de uso da leitura por IA. */
@Injectable()
export class LeituraDeFotosIa extends LeituraDeFotos {
  constructor(
    private readonly solicitarLeitura: SolicitarLeitura,
    private readonly despachar: DespacharLeitura,
    private readonly situacao: SituacaoDasLeituras,
  ) {
    super();
  }

  solicitar(anexoId: string, capturaId: string | null, usuarioId: number | null): Promise<string | null> {
    return this.solicitarLeitura.executar(anexoId, capturaId, usuarioId);
  }

  despacharEmSegundoPlano(extracaoId: string): void {
    this.despachar.emSegundoPlano(extracaoId);
  }

  situacaoPorAnexo(anexoIds: string[]): Promise<Map<string, LeituraIaResumo>> {
    return this.situacao.executar(anexoIds);
  }
}
