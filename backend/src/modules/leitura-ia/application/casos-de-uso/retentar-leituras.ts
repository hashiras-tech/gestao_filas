import { Injectable } from '@nestjs/common';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { CARENCIA_PARA_REDESPACHO_MS, LOTE_DE_REDESPACHO, PRAZO_SEM_RETORNO_MS, semRetorno } from '../../domain/leitura';
import { RepositorioDeLeituras } from '../portas/leituras';
import { ServidorDeIa } from '../portas/servidor-de-ia';
import { DespacharLeitura } from './despachar-leitura';

export interface ResumoDaRetentativa {
  /** ENVIADAS sem retorno em 10 min (voltaram a PENDENTE ou viraram ERRO). */
  semRetorno: number;
  redespachadas: number;
}

/**
 * Rotina a cada 5 min (CronJob, infrastructure/cli/retentar-leituras.cli.ts):
 *  1. ENVIADA há mais de 10 min sem retorno volta a PENDENTE (ou ERRO se esgotou as tentativas);
 *  2. com IA_URL, redespacha as PENDENTES com mais de 30 s (até 20 por rodada).
 */
@Injectable()
export class RetentarLeituras {
  constructor(
    private readonly uow: UnidadeDeTrabalho,
    private readonly leituras: RepositorioDeLeituras,
    private readonly servidor: ServidorDeIa,
    private readonly despachar: DespacharLeitura,
    private readonly relogio: Relogio,
  ) {}

  async executar(): Promise<ResumoDaRetentativa> {
    const agora = this.relogio.agora().getTime();
    const presas = await this.uow.executar(async () => {
      const ls = await this.leituras.travarEnviadasAntesDe(new Date(agora - PRAZO_SEM_RETORNO_MS));
      for (const l of ls) {
        const s = semRetorno(l);
        if (s) await this.leituras.mudarSituacao(l.id, s);
      }
      return ls.length;
    });
    if (!this.servidor.configurado) return { semRetorno: presas, redespachadas: 0 };
    const ids = await this.leituras.pendentesCriadasAntesDe(new Date(agora - CARENCIA_PARA_REDESPACHO_MS), LOTE_DE_REDESPACHO);
    for (const id of ids) await this.despachar.executar(id);
    return { semRetorno: presas, redespachadas: ids.length };
  }
}
