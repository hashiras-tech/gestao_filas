import {
  Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Res, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { textoOuNulo } from '../../../../shared/domain/valores/texto';
import { Publica, Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ArquivoGrandeVira400, LIMITES_MULTIPART, arquivoDe } from '../../../../shared/infrastructure/http/upload';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { CadastrarGuia } from '../../application/casos-de-uso/cadastrar-guia';
import { AdicionarImagemDaGuia, RemoverImagemDaGuia } from '../../application/casos-de-uso/imagens-da-guia';
import { LerAnexo } from '../../application/casos-de-uso/ler-anexo';
import { AdicionarLinkDeExame, RemoverLinkDeExame } from '../../application/casos-de-uso/links-de-exame';
import { MudarStatusGuia } from '../../application/casos-de-uso/mudar-status-guia';
import { RegularGuia } from '../../application/casos-de-uso/regular-guia';

const Regulacao = z.object({
  acao: z.string().max(20).optional(),
  prioridade: z.union([z.number(), z.string(), z.null()]).optional(),
  justificativa: z.string().max(2000).nullish(),
});
const Status = z.object({ status: z.string().max(30).optional(), observacao: z.string().max(2000).nullish() });
const Link = z.object({ url: z.string().max(2000).optional(), descricao: z.string().max(300).nullish() });

@Controller('guias')
export class GuiasController {
  constructor(
    private readonly cadastrar: CadastrarGuia,
    private readonly regular: RegularGuia,
    private readonly mudarStatus: MudarStatusGuia,
    private readonly adicionarLink: AdicionarLinkDeExame,
    private readonly removerLink: RemoverLinkDeExame,
    private readonly adicionarImagem: AdicionarImagemDaGuia,
    private readonly removerImagem: RemoverImagemDaGuia,
  ) {}

  /** multipart/form-data: campos da guia + `anexo` (opcional, até o parâmetro anexo_max_mb, padrão 15 MB). */
  @Post()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      description: 'Paciente identificado pelo CPF OU pelo CNS: informe pelo menos um dos dois.',
      required: ['nome', 'nascimento', 'unidadeId', 'procedimentoId', 'dataSolicitacao'],
      properties: {
        nome: { type: 'string', example: 'Maria de Teste' },
        cpf: { type: 'string', description: 'obrigatório se não houver CNS', example: '529.982.247-25' },
        cns: { type: 'string', description: '15 dígitos; obrigatório se não houver CPF', example: '702648139057318' },
        nascimento: { type: 'string', format: 'date', example: '1960-05-10' },
        telefone: { type: 'string' },
        nomeMae: { type: 'string' },
        unidadeId: { type: 'integer', example: 1 },
        procedimentoId: { type: 'integer', example: 1 },
        prestadorId: { type: 'integer' },
        cid: { type: 'string', example: 'H33' },
        dataSolicitacao: { type: 'string', format: 'date', example: '2026-12-10' },
        dataEntrada: { type: 'string', format: 'date', description: 'padrão: hoje (Brasília); não pode ser futura' },
        medico: { type: 'string' },
        caixa: { type: 'string', maxLength: 30 },
        links: { type: 'string', description: 'JSON: [{"url":"https://...","descricao":"..."}]' },
        anexo: { type: 'string', format: 'binary', description: 'PNG/JPG/WEBP/PDF até anexo_max_mb (padrão 15 MB; tipo conferido pelo conteúdo)' },
        capturaId: { type: 'string', format: 'uuid', description: 'captura pelo celular aberta no cadastro: as fotos entram na guia' },
      },
    },
  })
  @UseInterceptors(ArquivoGrandeVira400, FileInterceptor('anexo', { limits: LIMITES_MULTIPART }))
  criar(@Usuario() u: UsuarioAutenticado, @Body() campos: Record<string, unknown>, @UploadedFile() arquivo?: Express.Multer.File) {
    const { capturaId, ...resto } = campos ?? {};
    return this.cadastrar.executar(u, { campos: resto, anexo: arquivoDe(arquivo), capturaId: textoOuNulo(capturaId) });
  }

  @Post(':id/regulacao')
  @HttpCode(200)
  regulacao(@Usuario() u: UsuarioAutenticado, @Param('id') id: string, @Body(new ValidacaoZod(Regulacao)) b: z.infer<typeof Regulacao>) {
    return this.regular.executar(u, id, b);
  }

  @Patch(':id/status')
  status(@Usuario() u: UsuarioAutenticado, @Param('id') id: string, @Body(new ValidacaoZod(Status)) b: z.infer<typeof Status>) {
    return this.mudarStatus.executar(u, id, b);
  }

  @Post(':id/links')
  link(@Usuario() u: UsuarioAutenticado, @Param('id') id: string, @Body(new ValidacaoZod(Link)) b: z.infer<typeof Link>) {
    return this.adicionarLink.executar(u, id, b);
  }

  @Delete(':id/links/:linkId')
  semLink(@Usuario() u: UsuarioAutenticado, @Param('id') id: string, @Param('linkId') linkId: string) {
    return this.removerLink.executar(u, id, linkId);
  }

  /** Mais uma imagem na guia (computador). multipart/form-data: `arquivo` + `descricao` opcional. */
  @Post(':id/anexos')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['arquivo'],
      properties: { arquivo: { type: 'string', format: 'binary' }, descricao: { type: 'string', maxLength: 300 } },
    },
  })
  @UseInterceptors(ArquivoGrandeVira400, FileInterceptor('arquivo', { limits: LIMITES_MULTIPART }))
  imagem(
    @Usuario() u: UsuarioAutenticado,
    @Param('id') id: string,
    @Body() campos: Record<string, unknown>,
    @UploadedFile() arquivo?: Express.Multer.File,
  ) {
    return this.adicionarImagem.executar(u, id, { arquivo: arquivoDe(arquivo), descricao: campos?.descricao });
  }

  /** `anexoId` é o id da linha da imagem na guia (`anexos[].id` do detalhe), como no Worker. */
  @Delete(':id/anexos/:anexoId')
  semImagem(@Usuario() u: UsuarioAutenticado, @Param('id') id: string, @Param('anexoId') anexoId: string) {
    return this.removerImagem.executar(u, id, anexoId);
  }
}

/** Arquivo da guia por URL assinada: <img>/<a> não mandam Bearer, a assinatura (1 h) é a autorização. */
@Controller('anexos')
export class AnexosController {
  constructor(private readonly lerAnexo: LerAnexo) {}

  @Publica()
  @Get(':assinatura/:anexoId')
  async ler(@Param('assinatura') assinatura: string, @Param('anexoId') anexoId: string, @Res() res: Response) {
    const a = await this.lerAnexo.executar(assinatura, anexoId);
    res
      .set({
        'Content-Type': a.mime,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline',
        // Mesmo que um PDF malicioso passe, ele abre isolado (sem scripts nem acesso à origem da API).
        'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
      })
      .send(Buffer.from(a.bytes));
  }
}
