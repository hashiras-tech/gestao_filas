import {
  BadRequestException, Body, Controller, Delete, Get, Headers, Param, ParseIntPipe, Patch, Post, Put, Query, Req, Res, UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { Publico } from './auth';
import { Usuario } from './core/db';
import * as R from './core/regras';
import * as Rasc from './core/rascunhos';
import * as C from './core/captura';
import * as Ia from './core/ia';
import { Database } from './database';

/** Rotas HTTP da API NestJS. Mesmo contrato do Worker (worker/src/index.ts); regras em core/regras.ts. */

type Req = { user: Usuario };
const SEGREDO = () => process.env.JWT_SECRET ?? 'dev-only-troque-em-producao';
export const CRED_SIGTAP = () => ({ usuario: process.env.SIGTAP_USUARIO, senha: process.env.SIGTAP_SENHA });
export const CFG_IA = (): Ia.ConfigIa => ({
  url: process.env.IA_URL || undefined, token: process.env.IA_TOKEN || undefined,
  baseUrl: (process.env.PUBLIC_URL ?? `http://localhost:${process.env.PORT ?? 3000}`).replace(/\/$/, ''), segredo: SEGREDO(),
});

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

  /** Várias imagens por guia (computador). */
  @Post(':id/anexos')
  @UseInterceptors(FileInterceptor('arquivo', { storage: memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } }))
  addAnexo(@Param('id') id: string, @UploadedFile() f: Express.Multer.File | undefined, @Body('descricao') d: string, @Req() r: Req) {
    if (!f) throw new BadRequestException('Envie o arquivo no campo "arquivo"');
    return C.adicionarAnexo(this.db, r.user, id, { mime: f.mimetype, dados: new Uint8Array(f.buffer), nome: f.originalname }, d?.trim() || null);
  }
  @Delete(':id/anexos/:anexoId') delAnexo(@Param('id') id: string, @Param('anexoId') a: string, @Req() r: Req) {
    return C.removerAnexo(this.db, r.user, id, a);
  }
}

/** Captura de foto pelo celular: o computador abre (autenticado); o celular envia pelo link do QR (só o token). */
@Controller()
export class CapturaController {
  constructor(private db: Database) {}

  @Post('capturas') abrir(@Body() b, @Req() r: Req) { return C.abrirCaptura(this.db, r.user, b); }
  @Get('capturas/:id') situacao(@Param('id') id: string, @Req() r: Req) { return C.situacaoCaptura(this.db, r.user, id, SEGREDO()); }
  @Delete('capturas/:id') encerrar(@Param('id') id: string, @Req() r: Req) { return C.encerrarCaptura(this.db, r.user, id); }

  @Publico()
  @Get('captura/:token') info(@Param('token') t: string) { return C.infoCaptura(this.db, t); }

  @Publico()
  @Post('captura/:token/arquivo')
  @UseInterceptors(FileInterceptor('arquivo', { storage: memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } }))
  async receber(@Param('token') t: string, @UploadedFile() f: Express.Multer.File | undefined, @Req() req: { ip?: string; headers: Record<string, string> }) {
    if (!f) throw new BadRequestException('Envie a foto no campo "arquivo"');
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip || null;
    const r = await C.receberDoCelular(this.db, t, { mime: f.mimetype, dados: new Uint8Array(f.buffer), nome: f.originalname }, ip);
    if (r.extracaoId) void Ia.despachar(this.db, CFG_IA(), r.extracaoId).catch(() => undefined); // envia à IA sem segurar a resposta
    return { ok: r.ok, recebidos: r.recebidos, restantes: r.restantes };
  }
}

/** Leitura da guia pela IA local (contrato em docs/ia-contrato.md). */
@Controller()
export class IaController {
  constructor(private db: Database) {}

  @Post('leituras')
  async pedir(@Body() b, @Req() r: Req) {
    const x = await Ia.pedirLeitura(this.db, r.user, String(b.anexoId ?? ''));
    void Ia.despachar(this.db, CFG_IA(), x.id).catch(() => undefined);
    return x;
  }

  /** Modo pull: a IA busca a próxima guia (autenticada pelo IA_TOKEN). */
  @Publico()
  @Get('ia/extracoes/proxima')
  async proxima(@Headers('authorization') auth: string, @Res() res: Response) {
    Ia.autenticarIa(CFG_IA(), auth);
    const p = await Ia.proximaParaIa(this.db, CFG_IA());
    if (!p) { res.status(204).end(); return; }
    res.json(p);
  }

  /** Retorno da IA: autenticado pelo token de retorno do próprio pedido. */
  @Publico()
  @Post('ia/extracoes/:id/resultado')
  resultado(@Param('id') id: string, @Headers('authorization') auth: string, @Body() b) {
    return Ia.receberResultado(this.db, id, auth, b);
  }
}

/** Leitura por IA (extrator na DGX) com revisão humana. Mesmo contrato do Worker. */
@Controller()
export class RascunhosController {
  constructor(private db: Database) {}

  @Post('rascunhos')
  @UseInterceptors(FileInterceptor('arquivo', { storage: memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } }))
  enviar(@Body() b: Record<string, string>, @UploadedFile() file: Express.Multer.File | undefined, @Req() r: Req) {
    if (!file) throw new BadRequestException('Envie o arquivo da guia');
    return Rasc.enviarParaExtracao(this.db, r.user, { mime: file.mimetype, dados: new Uint8Array(file.buffer) },
      { nomeArquivo: file.originalname, loteId: b.loteId, caixa: b.caixa });
  }
  @Get('rascunhos') listar(@Query() q, @Req() r: Req) { return Rasc.listarRascunhos(this.db, r.user, q); }
  @Get('rascunhos/:id') obter(@Param('id') id: string, @Req() r: Req) { return Rasc.obterRascunho(this.db, r.user, id, SEGREDO()); }
  @Post('rascunhos/:id/confirmar') confirmar(@Param('id') id: string, @Body() b: Record<string, unknown>, @Req() r: Req) {
    const campos: Record<string, string> = {};
    for (const [k, v] of Object.entries(b ?? {})) if (v !== null && v !== undefined) campos[k] = typeof v === 'string' ? v : JSON.stringify(v);
    return Rasc.confirmarRascunho(this.db, r.user, id, campos);
  }
  @Post('rascunhos/:id/descartar') descartar(@Param('id') id: string, @Body() b, @Req() r: Req) {
    return Rasc.descartarRascunho(this.db, r.user, id, b ?? {});
  }
  @Post('rascunhos/:id/reprocessar') reprocessar(@Param('id') id: string, @Req() r: Req) { return Rasc.reprocessarRascunho(this.db, r.user, id); }
  @Get('extrator/status') status(@Req() r: Req) { return Rasc.statusExtrator(this.db, r.user); }
}
