import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { CFG_IA, CRED_SIGTAP } from './controllers';
import * as Ia from './core/ia';
import * as R from './core/regras';
import { Database } from './database';

/** Rotina diária às 06:00 (hora do servidor): sincroniza o catálogo com o SIGTAP oficial (SOAP). SIGTAP_SYNC=off desliga. */
@Injectable()
export class SigtapAgenda implements OnApplicationBootstrap, OnModuleDestroy {
  private log = new Logger('SIGTAP');
  private timer?: NodeJS.Timeout;
  constructor(private db: Database) {}

  private iaTimer?: NodeJS.Timeout;

  onApplicationBootstrap() {
    if (process.env.SIGTAP_SYNC !== 'off') this.agendar();
    // A cada 5 min: reenvia à IA local as leituras de guia pendentes ou sem retorno.
    this.iaTimer = setInterval(() => {
      Ia.retentar(this.db, CFG_IA()).catch((e) => this.log.error(`IA: ${(e as Error).message}`));
    }, 5 * 60 * 1000);
  }

  private agendar() {
    const prox = new Date();
    prox.setHours(6, 0, 0, 0);
    if (prox <= new Date()) prox.setDate(prox.getDate() + 1);
    this.timer = setTimeout(() => this.rodar().finally(() => this.agendar()), prox.getTime() - Date.now());
  }

  private async rodar() {
    try {
      const r = await R.sincronizarCatalogo(this.db, null, CRED_SIGTAP(), 1000);
      this.log.log(`${r.verificados} verificados, ${r.alterados.length} alterados, ${r.erros.length} erros`);
    } catch (e) {
      this.log.error((e as Error).message);
    }
  }

  onModuleDestroy() { clearTimeout(this.timer); clearInterval(this.iaTimer); }
}
