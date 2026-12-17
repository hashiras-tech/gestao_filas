import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { CriarTokenDeIntegracao, ListarTokensDeIntegracao, RevogarTokenDeIntegracao } from '../../application/casos-de-uso/tokens-de-integracao';

const Novo = z.object({
  usuarioId: z.union([z.number(), z.string()]).optional(),
  nome: z.string().max(200).optional(),
  validadeDias: z.union([z.number(), z.string()]).optional(),
});
const Filtro = z.object({ usuarioId: z.string().max(12).optional() });

/** Tokens de integração (ex.: Open WebUI -> MCP). O valor do token só aparece na resposta da criação. */
@Controller('tokens-integracao')
export class TokensController {
  constructor(
    private readonly criar: CriarTokenDeIntegracao,
    private readonly listar: ListarTokensDeIntegracao,
    private readonly revogar: RevogarTokenDeIntegracao,
  ) {}

  @Post()
  novo(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(Novo)) b: z.infer<typeof Novo>) {
    return this.criar.executar(u, b);
  }

  @Get()
  lista(@Usuario() u: UsuarioAutenticado, @Query(new ValidacaoZod(Filtro)) q: z.infer<typeof Filtro>) {
    return this.listar.executar(u, q);
  }

  @Delete(':id')
  remover(@Usuario() u: UsuarioAutenticado, @Param('id') id: string) {
    return this.revogar.executar(u, id);
  }
}
