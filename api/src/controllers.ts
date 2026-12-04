import {
  BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Query, Req, Res, UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { Publico } from './auth';
import { Usuario } from './core/db';
import * as R from './core/regras';
import { Database } from './database';

/** Rotas HTTP da API NestJS. Mesmo contrato do Worker (worker/src/index.ts); regras em core/regras.ts. */

type Req = { user: Usuario };
const SEGREDO = () => process.env.JWT_SECRET ?? 'dev-only-troque-em-producao';
export const CRED_SIGTAP = () => ({ usuario: process.env.SIGTAP_USUARIO, senha: process.env.SIGTAP_SENHA });

@Controller()
export class CadastrosController {
  constructor(private db: Database) {}

  @Get('meta') meta() { return R.meta(this.db); }
  @Post('unidades') criarUnidade(@Body() b, @Req() r: Req) { return R.salvarUnidade(this.db, r.user, b); }
  @Put('unidades/:id') editarUnidade(@Param('id', ParseIntPipe) id: number, @Body() b, @Req() r: Req) {
    return R.salvarUnidade(this.db, r.user, b, id);
  }
  @Post('regioes') criarRegiao(@Body() b, @Req() r: Req) { return R.salvarRegiao(this.db, r.user, b); }
  @Put('regioes/:id') editarRegiao(@Param('id', ParseIntPipe) id: number, @Body() b, @Req() r: Req) {
    return R.salvarRegiao(this.db, r.user, b, id);
  }
  @Post('prestadores') criarPrestador(@Body() b, @Req() r: Req) { return R.salvarPrestador(this.db, r.user, b); }
  @Put('prestadores/:id') editarPrestador(@Param('id', ParseIntPipe) id: number, @Body() b, @Req() r: Req) {
    return R.salvarPrestador(this.db, r.user, b, id);
  }
  @Post('especialidades') criarEspecialidade(@Body() b, @Req() r: Req) { return R.salvarEspecialidade(this.db, r.user, b); }
  @Put('especialidades/:id') editarEspecialidade(@Param('id', ParseIntPipe) id: number, @Body() b, @Req() r: Req) {
    return R.salvarEspecialidade(this.db, r.user, b, id);
  }
  @Delete(':recurso(unidades|regioes|prestadores|especialidades)/:id')
  excluir(@Param('recurso') rec: string, @Param('id', ParseIntPipe) id: number, @Req() r: Req) { return R.excluir(this.db, r.user, rec, id); }

  @Get('permissoes') permissoes(@Req() r: Req) { return R.permissoes(this.db, r.user); }
  @Get('papeis') papeis(@Req() r: Req) { return R.papeis(this.db, r.user); }
  @Post('papeis') criarPapel(@Body() b, @Req() r: Req) { return R.salvarPapel(this.db, r.user, b); }
  @Put('papeis/:id') editarPapel(@Param('id', ParseIntPipe) id: number, @Body() b, @Req() r: Req) { return R.salvarPapel(this.db, r.user, b, id); }
  @Delete('papeis/:id') excluirPapel(@Param('id', ParseIntPipe) id: number, @Req() r: Req) { return R.excluirPapel(this.db, r.user, id); }
  @Get('auditoria') auditoria(@Query() q, @Req() r: Req) { return R.consultarAuditoria(this.db, r.user, q); }

  @Get('usuarios') usuarios(@Req() r: Req) { return R.usuarios(this.db, r.user); }
  @Post('usuarios') criarUsuario(@Body() b, @Req() r: Req) { return R.salvarUsuario(this.db, r.user, b); }
  @Put('usuarios/:id') editarUsuario(@Param('id', ParseIntPipe) id: number, @Body() b, @Req() r: Req) {
    return R.salvarUsuario(this.db, r.user, b, id);
  }
  @Get('parametros') parametros(@Req() r: Req) { return R.lerParametros(this.db, r.user); }
  @Put('parametros') salvarParametros(@Body() b, @Req() r: Req) { return R.salvarParametros(this.db, r.user, b); }

  @Get('sigtap') sigtap(@Query() q) { return R.sigtap(this.db, q); }
  @Get('sigtap/grupos') grupos() { return R.sigtapGrupos(this.db); }
  @Get('sigtap/sincronizacao') ultimaSync(@Req() r: Req) { return R.ultimaSincronizacao(this.db, r.user); }
  @Post('sigtap/sincronizar') sincronizar(@Req() r: Req) { return R.sincronizarCatalogo(this.db, r.user, CRED_SIGTAP(), 1000); }
  @Get('sigtap/:codigo/oficial') oficial(@Param('codigo') c: string, @Req() r: Req) { return R.conferirSigtap(this.db, r.user, c, CRED_SIGTAP()); }
  @Get('cid') cid(@Query() q) { return R.cids(this.db, q); }
  @Post('procedimentos') addProc(@Body() b, @Req() r: Req) { return R.adicionarProcedimento(this.db, r.user, b); }
  @Patch('procedimentos/:id') editProc(@Param('id', ParseIntPipe) id: number, @Body() b, @Req() r: Req) {
    return R.atualizarProcedimento(this.db, r.user, id, b);
  }

  @Get('dashboard') dashboard(@Query() q, @Req() r: Req) { return R.dashboard(this.db, r.user, q); }
  @Get('alertas') alertas(@Req() r: Req) { return R.alertas(this.db, r.user); }
  @Get('financeiro') financeiro(@Req() r: Req) { return R.financeiro(this.db, r.user); }
  @Put('financeiro') salvarOrcamento(@Body() b, @Req() r: Req) { return R.salvarOrcamento(this.db, r.user, b); }

  @Publico()
  @Get('anexos/:assinatura/:anexoId')
  async anexo(@Param('assinatura') s: string, @Param('anexoId') id: string, @Res() res: Response) {
    const a = await R.lerAnexo(this.db, SEGREDO(), s, id);
    res.setHeader('Content-Type', a.mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.end(Buffer.from(a.dados));
  }
}

@Controller('pacientes')
export class PacientesController {
  constructor(private db: Database) {}
  @Get('search') search(@Query('q') q: string, @Req() r: Req) { return R.buscar(this.db, r.user, q); }
  @Get('by-doc') byDoc(@Query('doc') doc: string, @Req() r: Req) { return R.pacientePorDoc(this.db, r.user, doc ?? ''); }
  @Get(':id') get(@Param('id') id: string, @Req() r: Req) { return R.paciente(this.db, r.user, id); }
}

@Controller('guias')
export class GuiasController {
  constructor(private db: Database) {}

  @Get() listar(@Query() f, @Req() r: Req) { return R.listar(this.db, r.user, f); }

  @Get('export')
  async exportar(@Query() f, @Req() r: Req, @Res() res: Response) {
    const csv = await R.exportarCsv(this.db, r.user, f);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="relatorio-fila.csv"');
    res.end(csv);
  }

  @Get(':id') get(@Param('id') id: string, @Req() r: Req) { return R.detalhe(this.db, r.user, id, SEGREDO()); }

  @Post()
  @UseInterceptors(FileInterceptor('anexo', { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }))
  criar(@Body() body: Record<string, string>, @UploadedFile() file: Express.Multer.File | undefined, @Req() r: Req) {
    if (file && !R.MIMES[file.mimetype]) throw new BadRequestException('Anexo deve ser PNG, JPG, WEBP ou PDF');
    return R.criarGuia(this.db, r.user, body, file ? { mime: file.mimetype, dados: new Uint8Array(file.buffer) } : null);
  }

  @Post(':id/regulacao') regular(@Param('id') id: string, @Body() b, @Req() r: Req) { return R.regular(this.db, r.user, id, b); }
  @Patch(':id/status') status(@Param('id') id: string, @Body() b, @Req() r: Req) { return R.mudarStatus(this.db, r.user, id, b); }
  @Post(':id/links') addLink(@Param('id') id: string, @Body() b, @Req() r: Req) { return R.adicionarLink(this.db, r.user, id, b); }
  @Delete(':id/links/:linkId') delLink(@Param('id') id: string, @Param('linkId') l: string, @Req() r: Req) {
    return R.removerLink(this.db, r.user, id, l);
  }
}
