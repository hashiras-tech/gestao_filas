import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { ConsultarAuditoria } from '../../application/casos-de-uso/consultar-auditoria';
import { RegistrarUsoDeFerramentaIa } from '../../application/casos-de-uso/registrar-uso-de-ferramenta-ia';

const texto = (max: number) => z.string().max(max).optional();
const UsoDeFerramenta = z.object({
  ferramenta: z.string().max(60),
  argumentos: z.array(z.string().max(40)).max(30).default([]),
  perfil: z.string().max(10),
  dadosPessoais: z.boolean().default(false),
  sucesso: z.boolean().default(true),
  cliente: z.string().max(200).nullish(),
});

const Filtros = z.object({
  usuarioId: texto(20),
  acao: texto(30),
  entidade: texto(40),
  entidadeId: texto(100),
  de: texto(20),
  ate: texto(20),
  q: texto(200),
  page: texto(10),
  size: texto(10),
});

@Controller('auditoria')
export class AuditoriaController {
  constructor(
    private readonly consultar: ConsultarAuditoria,
    private readonly registrarUso: RegistrarUsoDeFerramentaIa,
  ) {}

  /** Chamado pelo microsserviço MCP (mcp/) a cada ferramenta usada por um agente de IA. */
  @Post('ferramentas-ia')
  @HttpCode(201)
  usoDeFerramenta(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(UsoDeFerramenta)) b: z.infer<typeof UsoDeFerramenta>) {
    return this.registrarUso.executar(u, b);
  }

  @Get()
  lista(@Usuario() u: UsuarioAutenticado, @Query(new ValidacaoZod(Filtros)) f: z.infer<typeof Filtros>) {
    return this.consultar.executar(u, f);
  }
}
