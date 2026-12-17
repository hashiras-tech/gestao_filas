import { DocFiltrosDaFila } from './doc-filtros';
import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { AbrirFichaDoPaciente } from '../../application/casos-de-uso/abrir-ficha-do-paciente';
import { AbrirGuia } from '../../application/casos-de-uso/abrir-guia';
import { BuscarPacientes } from '../../application/casos-de-uso/buscar-pacientes';
import { ConsultarPainel } from '../../application/casos-de-uso/consultar-painel';
import { ExportarFila } from '../../application/casos-de-uso/exportar-fila';
import { ListarFila } from '../../application/casos-de-uso/listar-fila';
import { PacientePorDocumento } from '../../application/casos-de-uso/paciente-por-documento';

/**
 * Leitura da fila. As escritas em /guias ficam no GuiasController (módulo de guias); aqui só GETs.
 * Os filtros chegam como query string e são validados no domínio (FiltrosDaFila).
 */
@Controller('guias')
export class FilaController {
  constructor(
    private readonly listar: ListarFila,
    private readonly exportar: ExportarFila,
    private readonly abrir: AbrirGuia,
  ) {}

  @Get()
  @DocFiltrosDaFila()
  lista(@Usuario() u: UsuarioAutenticado, @Query() q: Record<string, unknown>) {
    return this.listar.executar(u, q);
  }

  /** Declarada antes de ':id' para "export" não ser lido como id. */
  @Get('export')
  @DocFiltrosDaFila()
  async csv(@Usuario() u: UsuarioAutenticado, @Query() q: Record<string, unknown>, @Res() res: Response) {
    const csv = await this.exportar.executar(u, q);
    res
      .set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="relatorio-fila.csv"' })
      .send(csv);
  }

  @Get(':id')
  detalhe(@Usuario() u: UsuarioAutenticado, @Param('id') id: string) {
    return this.abrir.executar(u, id);
  }
}

@Controller('pacientes')
export class PacientesController {
  constructor(
    private readonly buscar: BuscarPacientes,
    private readonly porDocumento: PacientePorDocumento,
    private readonly ficha: AbrirFichaDoPaciente,
  ) {}

  @Get('search')
  busca(@Usuario() u: UsuarioAutenticado, @Query('q') q: unknown) {
    return this.buscar.executar(u, q);
  }

  /** Responde `null` (JSON) quando não encontra, como o Worker. */
  @Get('by-doc')
  async documento(@Usuario() u: UsuarioAutenticado, @Query('doc') doc: unknown, @Res() res: Response) {
    res.json(await this.porDocumento.executar(u, doc));
  }

  @Get(':id')
  paciente(@Usuario() u: UsuarioAutenticado, @Param('id') id: string) {
    return this.ficha.executar(u, id);
  }
}

@Controller('dashboard')
export class PainelController {
  constructor(private readonly painel: ConsultarPainel) {}

  @Get()
  dashboard(@Usuario() u: UsuarioAutenticado, @Query() q: Record<string, unknown>) {
    return this.painel.executar(u, q);
  }
}
