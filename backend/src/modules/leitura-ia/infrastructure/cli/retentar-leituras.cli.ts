import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../../../app.module';
import { RetentarLeituras } from '../../application/casos-de-uso/retentar-leituras';

/**
 * Ponto de entrada do CronJob do Kubernetes, a cada 5 minutos (substitui o `scheduled` "*\/5" do Worker
 * e o setInterval da API antiga):
 *   node dist/modules/leitura-ia/infrastructure/cli/retentar-leituras.cli.js
 * Recupera leituras sem retorno da IA e, com IA_URL, reenvia as pendentes. Saída 1 = falha da rodada.
 */
async function main() {
  const log = new Logger('RetentarLeituras');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['log', 'warn', 'error'] });
  app.enableShutdownHooks();
  try {
    const r = await app.get(RetentarLeituras).executar();
    if (r.semRetorno || r.redespachadas) log.log(`IA: ${r.semRetorno} sem retorno, ${r.redespachadas} reenviadas`);
  } finally {
    await app.close();
  }
}

main().catch((e: unknown) => {
  new Logger('RetentarLeituras').error(e instanceof Error ? (e.stack ?? e.message) : String(e));
  process.exit(1);
});
