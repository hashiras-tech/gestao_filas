import { Body, Controller, Delete, Get, Param, Post, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import type { Request } from 'express';
import { z } from 'zod';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ipDe, Publica, Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ArquivoGrandeVira400, LIMITES_MULTIPART, arquivoDe } from '../../../../shared/infrastructure/http/upload';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { AbrirCaptura } from '../../application/casos-de-uso/abrir-captura';
import { ConsultarCaptura, EncerrarCaptura } from '../../application/casos-de-uso/acompanhar-captura';
import { InformarCapturaAoCelular, ReceberFotoDoCelular } from '../../application/casos-de-uso/celular';

const NovaCaptura = z.object({ guiaId: z.union([z.string().max(100), z.number(), z.null()]).optional() });

/**
 * Foto pelo celular via QR code. O computador abre e acompanha a captura (autenticado);
 * o celular abre a página e envia pelo link do QR (público, só o token).
 */
@Controller()
export class CapturaController {
  constructor(
    private readonly abrir: AbrirCaptura,
    private readonly consultar: ConsultarCaptura,
    private readonly encerrar: EncerrarCaptura,
    private readonly informar: InformarCapturaAoCelular,
    private readonly receber: ReceberFotoDoCelular,
  ) {}

  @Post('capturas')
  abertura(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(NovaCaptura)) b: z.infer<typeof NovaCaptura>) {
    return this.abrir.executar(u, b);
  }

  @Get('capturas/:id')
  situacao(@Usuario() u: UsuarioAutenticado, @Param('id') id: string) {
    return this.consultar.executar(u, id);
  }

  @Delete('capturas/:id')
  encerramento(@Usuario() u: UsuarioAutenticado, @Param('id') id: string) {
    return this.encerrar.executar(u, id);
  }

  /** Página do celular: o token do QR é a autorização. */
  @Publica()
  @Get('captura/:token')
  info(@Param('token') token: string) {
    return this.informar.executar(token);
  }

  /** multipart/form-data: `arquivo` (JPG/PNG/WEBP/PDF original, até o parâmetro anexo_max_mb). */
  @Publica()
  @Post('captura/:token/arquivo')
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['arquivo'], properties: { arquivo: { type: 'string', format: 'binary' } } } })
  @UseInterceptors(ArquivoGrandeVira400, FileInterceptor('arquivo', { limits: LIMITES_MULTIPART }))
  envio(@Param('token') token: string, @Req() req: Request, @UploadedFile() arquivo?: Express.Multer.File) {
    // IP real atrás do ALB: req.ip com `trust proxy` (último salto do X-Forwarded-For, não o valor que o cliente escreveu).
    return this.receber.executar(token, arquivoDe(arquivo), ipDe(req));
  }
}
