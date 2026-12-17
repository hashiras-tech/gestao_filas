import { Global, Module } from '@nestjs/common';
import { LeituraDeFotos } from '../../shared/application/portas/captura-e-leitura';
import { AplicarResultado } from './application/casos-de-uso/aplicar-resultado';
import { DespacharLeitura } from './application/casos-de-uso/despachar-leitura';
import { MontarPedido } from './application/casos-de-uso/montar-pedido';
import { NormalizarLeitura } from './application/casos-de-uso/normalizar-leitura';
import { PedirLeitura } from './application/casos-de-uso/pedir-leitura';
import { ReceberResultado } from './application/casos-de-uso/receber-resultado';
import { ReservarProximaLeitura } from './application/casos-de-uso/reservar-proxima-leitura';
import { RetentarLeituras } from './application/casos-de-uso/retentar-leituras';
import { SituacaoDasLeituras } from './application/casos-de-uso/situacao-das-leituras';
import { SolicitarLeitura } from './application/casos-de-uso/solicitar-leitura';
import { CadastrosParaConferencia, RepositorioDeLeituras } from './application/portas/leituras';
import { CredenciaisDaIa, ServidorDeIa } from './application/portas/servidor-de-ia';
import { LeituraIaController } from './infrastructure/http/leitura-ia.controller';
import { CredenciaisDaIaConfig } from './infrastructure/ia/credenciais-da-ia';
import { ServidorDeIaHttp } from './infrastructure/ia/servidor-de-ia.http';
import { LeituraDeFotosIa } from './infrastructure/leitura-de-fotos.ia';
import { CadastrosParaConferenciaDrizzle } from './infrastructure/persistencia/cadastros-para-conferencia.drizzle';
import { LeiturasDrizzle } from './infrastructure/persistencia/leituras.drizzle';

/**
 * Leitura da foto da guia pelo servidor de IA local via contrato HTTP push/pull (docs/ia-contrato.md).
 * Não confundir com o módulo `extracao` (lote lido pelo extrator na DGX direto no banco): as duas convivem.
 * Global porque exporta a porta LeituraDeFotos, usada pelo módulo captura.
 * A rotina de 5 em 5 minutos roda como CronJob (infrastructure/cli/retentar-leituras.cli.ts).
 */
@Global()
@Module({
  controllers: [LeituraIaController],
  providers: [
    SolicitarLeitura,
    MontarPedido,
    NormalizarLeitura,
    AplicarResultado,
    DespacharLeitura,
    RetentarLeituras,
    ReservarProximaLeitura,
    ReceberResultado,
    PedirLeitura,
    SituacaoDasLeituras,
    { provide: RepositorioDeLeituras, useClass: LeiturasDrizzle },
    { provide: CadastrosParaConferencia, useClass: CadastrosParaConferenciaDrizzle },
    { provide: ServidorDeIa, useClass: ServidorDeIaHttp },
    { provide: CredenciaisDaIa, useClass: CredenciaisDaIaConfig },
    { provide: LeituraDeFotos, useClass: LeituraDeFotosIa },
  ],
  exports: [LeituraDeFotos],
})
export class LeituraIaModule {}
