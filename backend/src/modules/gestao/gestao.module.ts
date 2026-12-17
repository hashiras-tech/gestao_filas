import { Module } from '@nestjs/common';
import { ConsultarAlertas } from './application/casos-de-uso/consultar-alertas';
import { ConsultarFinanceiro } from './application/casos-de-uso/consultar-financeiro';
import { LerParametros } from './application/casos-de-uso/ler-parametros';
import { SalvarOrcamento } from './application/casos-de-uso/salvar-orcamento';
import { SalvarParametros } from './application/casos-de-uso/salvar-parametros';
import { ConsultaDeAlertas, GravadorDeParametros, RepositorioFinanceiro } from './application/portas/repositorios';
import { GestaoController } from './infrastructure/http/gestao.controller';
import { AlertasDrizzle, FinanceiroDrizzle, ParametrosGestaoDrizzle } from './infrastructure/persistencia/gestao.drizzle';

/** Gestão: parâmetros do sistema, alertas da gerência e financeiro (orçamento). */
@Module({
  controllers: [GestaoController],
  providers: [
    LerParametros,
    SalvarParametros,
    ConsultarAlertas,
    ConsultarFinanceiro,
    SalvarOrcamento,
    { provide: GravadorDeParametros, useClass: ParametrosGestaoDrizzle },
    { provide: ConsultaDeAlertas, useClass: AlertasDrizzle },
    { provide: RepositorioFinanceiro, useClass: FinanceiroDrizzle },
  ],
})
export class GestaoModule {}
