import {
  Body, Controller, Get, HttpCode, Param, Post,
  Query, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import { z } from 'zod';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { textoOuNulo } from '../../../../shared/domain/valores/texto';
import { Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ArquivoGrandeVira400, LIMITES_MULTIPART, arquivoDe } from '../../../../shared/infrastructure/http/upload';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { ConfirmarRascunho } from '../../application/casos-de-uso/confirmar-rascunho';
import { ListarRascunhos, ObterRascunho } from '../../application/casos-de-uso/consultar-rascunhos';
import { EnviarParaExtracao } from '../../application/casos-de-uso/enviar-para-extracao';
import { DescartarRascunho, ReprocessarRascunho } from '../../application/casos-de-uso/revisar-rascunho';
import { StatusDoExtrator } from '../../application/casos-de-uso/status-do-extrator';

const campoTexto = z.union([z.string(), z.null()]).optional();
const Envio = z.object({ loteId: campoTexto, caixa: campoTexto });
const Filtro = z.object({ loteId: z.string().max(100).optional(), status: z.string().max(200).optional() });
const Descarte = z.object({ motivo: z.union([z.string().max(5000), z.null()]).optional() });

@Controller('rascunhos')
export class RascunhosController {
  constructor(
    private readonly enviar: EnviarParaExtracao,
    private readonly listar: ListarRascunhos,
    private readonly obter: ObterRascunho,
    private readonly confirmar: ConfirmarRascunho,
    private readonly descartar: DescartarRascunho,
    private readonly reprocessar: ReprocessarRascunho,
  ) {}

  /** multipart/form-data: `arquivo` (PNG/JPG/WEBP/PDF, até o parâmetro anexo_max_mb, padrão 15 MB) + `loteId` e `caixa` opcionais. */
  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['arquivo'],
      properties: {
        arquivo: { type: 'string', format: 'binary', description: 'Foto/PDF da guia (até o parâmetro anexo_max_mb, padrão 15 MB)' },
        loteId: { type: 'string', format: 'uuid', description: 'agrupa envios do mesmo lote' },
        caixa: { type: 'string', maxLength: 30 },
      },
    },
  })
  @UseInterceptors(ArquivoGrandeVira400, FileInterceptor('arquivo', { limits: LIMITES_MULTIPART }))
  envio(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(Envio)) b: z.infer<typeof Envio>, @UploadedFile() arquivo?: Express.Multer.File) {
    return this.enviar.executar(u, { arquivo: arquivoDe(arquivo), loteId: b.loteId, caixa: b.caixa });
  }

  @Get()
  lista(@Usuario() u: UsuarioAutenticado, @Query(new ValidacaoZod(Filtro)) q: z.infer<typeof Filtro>) {
    return this.listar.executar(u, q);
  }

  @Get(':id')
  um(@Usuario() u: UsuarioAutenticado, @Param('id') id: string) {
    return this.obter.executar(u, id);
  }

  /** Corpo JSON com os campos da guia conferidos/corrigidos (os mesmos do cadastro). Responde 201. */
  @Post(':id/confirmar')
  confirmacao(@Usuario() u: UsuarioAutenticado, @Param('id') id: string, @Body() campos: Record<string, unknown>) {
    const { capturaId, ...revisados } = campos && typeof campos === 'object' && !Array.isArray(campos) ? campos : {};
    return this.confirmar.executar(u, id, revisados, textoOuNulo(capturaId));
  }

  @Post(':id/descartar')
  @HttpCode(200)
  descarte(@Usuario() u: UsuarioAutenticado, @Param('id') id: string, @Body(new ValidacaoZod(Descarte)) b: z.infer<typeof Descarte>) {
    return this.descartar.executar(u, id, b);
  }

  @Post(':id/reprocessar')
  @HttpCode(200)
  releitura(@Usuario() u: UsuarioAutenticado, @Param('id') id: string) {
    return this.reprocessar.executar(u, id);
  }
}

@Controller('extrator')
export class ExtratorController {
  constructor(private readonly statusDoExtrator: StatusDoExtrator) {}

  /** Saúde do leitor de IA (online pelo batimento) e tamanho das filas de leitura e revisão. */
  @Get('status')
  status(@Usuario() u: UsuarioAutenticado) {
    return this.statusDoExtrator.executar(u);
  }
}
