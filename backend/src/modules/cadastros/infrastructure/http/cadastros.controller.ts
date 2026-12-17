import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { ExcluirCadastro } from '../../application/casos-de-uso/excluir-cadastro';
import { LerMeta } from '../../application/casos-de-uso/ler-meta';
import { SalvarEspecialidade } from '../../application/casos-de-uso/salvar-especialidade';
import { SalvarPrestador } from '../../application/casos-de-uso/salvar-prestador';
import { SalvarRegiao } from '../../application/casos-de-uso/salvar-regiao';
import { SalvarUnidade } from '../../application/casos-de-uso/salvar-unidade';
import { RecursoDeCadastro } from '../../domain/cadastros';
import { IdNumerico } from '../../../../shared/infrastructure/http/id-numerico';

const nome = z.string().max(300).nullish();
const Unidade = z.object({ nome, tipo: z.string().max(20).nullish(), regiaoId: z.union([z.number(), z.string().max(20), z.null()]).optional() });
const Regiao = z.object({ nome });
const Prestador = z.object({
  nome,
  razaoSocial: z.string().max(300).nullish(),
  cnpj: z.string().max(30).nullish(),
  servicos: z.string().max(2000).nullish(),
});
const Especialidade = z.object({ nome });

/** Cadastros básicos. Mesmas rotas, verbos e códigos do Worker (POST 201, PUT/DELETE 200). */
@Controller()
export class CadastrosController {
  constructor(
    private readonly lerMeta: LerMeta,
    private readonly salvarUnidade: SalvarUnidade,
    private readonly salvarRegiao: SalvarRegiao,
    private readonly salvarPrestador: SalvarPrestador,
    private readonly salvarEspecialidade: SalvarEspecialidade,
    private readonly excluirCadastro: ExcluirCadastro,
  ) {}

  @Get('meta')
  meta(@Usuario() u: UsuarioAutenticado) {
    return this.lerMeta.executar(u);
  }

  @Post('unidades')
  criarUnidade(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(Unidade)) b: z.infer<typeof Unidade>) {
    return this.salvarUnidade.executar(u, { dados: b });
  }
  @Put('unidades/:id')
  alterarUnidade(@Usuario() u: UsuarioAutenticado, @Param('id', IdNumerico) id: number, @Body(new ValidacaoZod(Unidade)) b: z.infer<typeof Unidade>) {
    return this.salvarUnidade.executar(u, { id, dados: b });
  }

  @Post('regioes')
  criarRegiao(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(Regiao)) b: z.infer<typeof Regiao>) {
    return this.salvarRegiao.executar(u, { dados: b });
  }
  @Put('regioes/:id')
  alterarRegiao(@Usuario() u: UsuarioAutenticado, @Param('id', IdNumerico) id: number, @Body(new ValidacaoZod(Regiao)) b: z.infer<typeof Regiao>) {
    return this.salvarRegiao.executar(u, { id, dados: b });
  }

  @Post('prestadores')
  criarPrestador(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(Prestador)) b: z.infer<typeof Prestador>) {
    return this.salvarPrestador.executar(u, { dados: b });
  }
  @Put('prestadores/:id')
  alterarPrestador(
    @Usuario() u: UsuarioAutenticado,
    @Param('id', IdNumerico) id: number,
    @Body(new ValidacaoZod(Prestador)) b: z.infer<typeof Prestador>,
  ) {
    return this.salvarPrestador.executar(u, { id, dados: b });
  }

  @Post('especialidades')
  criarEspecialidade(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(Especialidade)) b: z.infer<typeof Especialidade>) {
    return this.salvarEspecialidade.executar(u, { dados: b });
  }
  @Put('especialidades/:id')
  alterarEspecialidade(
    @Usuario() u: UsuarioAutenticado,
    @Param('id', IdNumerico) id: number,
    @Body(new ValidacaoZod(Especialidade)) b: z.infer<typeof Especialidade>,
  ) {
    return this.salvarEspecialidade.executar(u, { id, dados: b });
  }

  @Delete('unidades/:id')
  excluirUnidade(@Usuario() u: UsuarioAutenticado, @Param('id', IdNumerico) id: number) {
    return this.excluir(u, 'unidades', id);
  }
  @Delete('regioes/:id')
  excluirRegiao(@Usuario() u: UsuarioAutenticado, @Param('id', IdNumerico) id: number) {
    return this.excluir(u, 'regioes', id);
  }
  @Delete('prestadores/:id')
  excluirPrestador(@Usuario() u: UsuarioAutenticado, @Param('id', IdNumerico) id: number) {
    return this.excluir(u, 'prestadores', id);
  }
  @Delete('especialidades/:id')
  excluirEspecialidade(@Usuario() u: UsuarioAutenticado, @Param('id', IdNumerico) id: number) {
    return this.excluir(u, 'especialidades', id);
  }

  private excluir(u: UsuarioAutenticado, recurso: RecursoDeCadastro, id: number) {
    return this.excluirCadastro.executar(u, { recurso, id });
  }
}
