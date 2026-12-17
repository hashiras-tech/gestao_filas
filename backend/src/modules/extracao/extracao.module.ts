import { Module } from '@nestjs/common';
import { GuiasModule } from '../guias/guias.module';
import { ConfirmarRascunho } from './application/casos-de-uso/confirmar-rascunho';
import { ListarRascunhos, ObterRascunho } from './application/casos-de-uso/consultar-rascunhos';
import { EnviarParaExtracao } from './application/casos-de-uso/enviar-para-extracao';
import { DescartarRascunho, ReprocessarRascunho } from './application/casos-de-uso/revisar-rascunho';
import { StatusDoExtrator } from './application/casos-de-uso/status-do-extrator';
import { ConsultaDeRascunhos, RepositorioDeRascunhos } from './application/portas/rascunhos';
import { ExtratorController, RascunhosController } from './infrastructure/http/rascunhos.controller';
import { ConsultaDeRascunhosDrizzle, RascunhosDrizzle } from './infrastructure/persistencia/rascunhos.drizzle';

/**
 * Guias lidas pela IA (extrator na DGX) com revisão humana obrigatória.
 * O extrator só lê/grava via funções SQL `extrator_*`; aqui ficam o envio, a revisão e a confirmação,
 * que cadastra a guia pelo caso de uso exportado pelo GuiasModule.
 */
@Module({
  imports: [GuiasModule],
  controllers: [RascunhosController, ExtratorController],
  providers: [
    EnviarParaExtracao,
    ListarRascunhos,
    ObterRascunho,
    ConfirmarRascunho,
    DescartarRascunho,
    ReprocessarRascunho,
    StatusDoExtrator,
    { provide: RepositorioDeRascunhos, useClass: RascunhosDrizzle },
    { provide: ConsultaDeRascunhos, useClass: ConsultaDeRascunhosDrizzle },
  ],
})
export class ExtracaoModule {}
