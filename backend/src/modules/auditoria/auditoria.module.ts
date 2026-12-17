import { Module } from '@nestjs/common';
import { ConsultarAuditoria } from './application/casos-de-uso/consultar-auditoria';
import { RegistrarUsoDeFerramentaIa } from './application/casos-de-uso/registrar-uso-de-ferramenta-ia';
import { ConsultaDeAuditoria } from './application/portas/consulta-de-auditoria';
import { AuditoriaController } from './infrastructure/http/auditoria.controller';
import { ConsultaDeAuditoriaDrizzle } from './infrastructure/persistencia/consulta-de-auditoria.drizzle';

/** Consulta da trilha de auditoria (LGPD). A gravação é a porta transversal `Auditoria` (SharedModule). */
@Module({
  controllers: [AuditoriaController],
  providers: [ConsultarAuditoria, RegistrarUsoDeFerramentaIa, { provide: ConsultaDeAuditoria, useClass: ConsultaDeAuditoriaDrizzle }],
})
export class AuditoriaModule {}
