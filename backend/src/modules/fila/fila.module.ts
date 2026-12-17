import { Module } from '@nestjs/common';
import { AbrirFichaDoPaciente } from './application/casos-de-uso/abrir-ficha-do-paciente';
import { AbrirGuia } from './application/casos-de-uso/abrir-guia';
import { BuscarPacientes } from './application/casos-de-uso/buscar-pacientes';
import { ConsultarPainel } from './application/casos-de-uso/consultar-painel';
import { ExportarFila } from './application/casos-de-uso/exportar-fila';
import { ListarFila } from './application/casos-de-uso/listar-fila';
import { PacientePorDocumento } from './application/casos-de-uso/paciente-por-documento';
import { ConsultaDaFila, ConsultaDePacientes, ConsultaDoPainel } from './application/portas/consultas';
import { FilaController, PacientesController, PainelController } from './infrastructure/http/fila.controller';
import { FilaDrizzle, PacientesDaFilaDrizzle } from './infrastructure/persistencia/fila.drizzle';
import { PainelDrizzle } from './infrastructure/persistencia/painel.drizzle';

/** Consultas da fila (lado de leitura): listagem, busca, ficha do paciente, detalhe da guia, CSV e painel. */
@Module({
  controllers: [FilaController, PacientesController, PainelController],
  providers: [
    ListarFila,
    ExportarFila,
    BuscarPacientes,
    PacientePorDocumento,
    AbrirFichaDoPaciente,
    AbrirGuia,
    ConsultarPainel,
    { provide: ConsultaDaFila, useClass: FilaDrizzle },
    { provide: ConsultaDePacientes, useClass: PacientesDaFilaDrizzle },
    { provide: ConsultaDoPainel, useClass: PainelDrizzle },
  ],
})
export class FilaModule {}
