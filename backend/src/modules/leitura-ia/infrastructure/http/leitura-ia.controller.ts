import { Body, Controller, Get, Headers, HttpCode, Param, Post, Res } from '@nestjs/common';
import { ApiBody, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { Publica, Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { PedirLeitura } from '../../application/casos-de-uso/pedir-leitura';
import { ReceberResultado } from '../../application/casos-de-uso/receber-resultado';
import { ReservarProximaLeitura } from '../../application/casos-de-uso/reservar-proxima-leitura';

const Pedido = z.object({ anexoId: z.preprocess((v) => String(v ?? ''), z.string().max(120)) });

/** Leitura da foto da guia pela IA local (contrato em docs/ia-contrato.md). Mesmas rotas do Worker. */
@ApiTags('leitura-ia')
@Controller()
export class LeituraIaController {
  constructor(
    private readonly pedir: PedirLeitura,
    private readonly reservar: ReservarProximaLeitura,
    private readonly receber: ReceberResultado,
  ) {}

  /** Botão "Ler com IA" numa foto de captura do próprio usuário. Responde 201 `{ id }`. */
  @Post('leituras')
  @ApiBody({ schema: { type: 'object', required: ['anexoId'], properties: { anexoId: { type: 'string' } } } })
  pedido(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(Pedido)) b: z.infer<typeof Pedido>) {
    return this.pedir.executar(u, b.anexoId);
  }

  /**
   * Modo pull: a IA busca a próxima guia. Pública para a guarda (não aceita JWT nem token `gf_`):
   * a autenticação é só o IA_TOKEN, conferido no caso de uso. 200 = pedido; 204 = nada pendente.
   */
  @Publica()
  @Get('ia/extracoes/proxima')
  async proxima(@Headers('authorization') auth: string | undefined, @Res() res: Response) {
    const p = await this.reservar.executar(auth);
    res.set('Cache-Control', 'no-store');
    if (!p) {
      res.status(204).end();
      return;
    }
    res.status(200).json(p);
  }

  /** Retorno da IA: autenticado pelo token de retorno do próprio pedido. */
  @Publica()
  @Post('ia/extracoes/:id/resultado')
  @HttpCode(200)
  resultado(@Param('id') id: string, @Headers('authorization') auth: string | undefined, @Body() corpo: unknown) {
    return this.receber.executar(id, auth, corpo);
  }
}
