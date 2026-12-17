import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../../../app.module';
import { limiteDaLinhaDeComando, rodarRotinaSigtap } from './rotina-sigtap';

/**
 * Ponto de entrada do CronJob do Kubernetes (substitui o `scheduled` do Worker Cloudflare):
 *   node dist/modules/catalogo/infrastructure/cli/sincronizar-sigtap.cli.js [--limite=40]
 * Sobe só o contexto da aplicação (sem HTTP), roda a sincronização como rotina do sistema e encerra.
 * Saída 0 = rodada concluída (erros por procedimento ficam no resumo/auditoria); 1 = falha da rodada.
 */
async function main() {
  const log = new Logger('SincronizarSigtap');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['log', 'warn', 'error'] });
  app.enableShutdownHooks();
  try {
    const r = await rodarRotinaSigtap(app, limiteDaLinhaDeComando(process.argv.slice(2), process.env));
    log.log(`SIGTAP: ${r.verificados} verificados, ${r.alterados.length} alterados, ${r.naoEncontrados.length} não encontrados, ${r.erros.length} erros`);
    for (const e of r.erros) log.warn(e);
  } finally {
    await app.close();
  }
}

main().catch((e: unknown) => {
  new Logger('SincronizarSigtap').error(e instanceof Error ? (e.stack ?? e.message) : String(e));
  process.exit(1);
});
