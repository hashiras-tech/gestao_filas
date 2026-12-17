import { Module } from '@nestjs/common';
import { AdicionarProcedimento } from './application/casos-de-uso/adicionar-procedimento';
import { AtualizarProcedimento } from './application/casos-de-uso/atualizar-procedimento';
import { BuscarCids } from './application/casos-de-uso/buscar-cids';
import { BuscarSigtap } from './application/casos-de-uso/buscar-sigtap';
import { ConferirSigtap } from './application/casos-de-uso/conferir-sigtap';
import { ListarGruposSigtap } from './application/casos-de-uso/listar-grupos-sigtap';
import { SincronizarCatalogo } from './application/casos-de-uso/sincronizar-catalogo';
import { UltimaSincronizacao } from './application/casos-de-uso/ultima-sincronizacao';
import { ConsultasDoSigtap, RepositorioDeProcedimentos, RepositorioDeSincronizacao } from './application/portas/repositorios';
import { SigtapOficial } from './application/portas/sigtap-oficial';
import { CatalogoController } from './infrastructure/http/catalogo.controller';
import { ConsultasDoSigtapDrizzle } from './infrastructure/persistencia/consultas-sigtap.drizzle';
import { ProcedimentosDrizzle } from './infrastructure/persistencia/procedimentos.drizzle';
import { SincronizacaoDrizzle } from './infrastructure/persistencia/sincronizacao.drizzle';
import { SigtapSoap } from './infrastructure/sigtap/sigtap-soap';

/** Catálogo: SIGTAP, CID, procedimentos do município e sincronização com o SIGTAP oficial. */
@Module({
  controllers: [CatalogoController],
  providers: [
    BuscarSigtap,
    ListarGruposSigtap,
    BuscarCids,
    AdicionarProcedimento,
    AtualizarProcedimento,
    ConferirSigtap,
    SincronizarCatalogo,
    UltimaSincronizacao,
    { provide: ConsultasDoSigtap, useClass: ConsultasDoSigtapDrizzle },
    { provide: RepositorioDeProcedimentos, useClass: ProcedimentosDrizzle },
    { provide: RepositorioDeSincronizacao, useClass: SincronizacaoDrizzle },
    { provide: SigtapOficial, useClass: SigtapSoap },
  ],
  // O CronJob (infrastructure/cli/sincronizar-sigtap.cli.ts) roda a sincronização como rotina do sistema.
  exports: [SincronizarCatalogo],
})
export class CatalogoModule {}
