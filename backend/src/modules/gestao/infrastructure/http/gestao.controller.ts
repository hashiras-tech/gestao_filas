import { Body, Controller, Get, Put } from '@nestjs/common';
import { z } from 'zod';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { ConsultarAlertas } from '../../application/casos-de-uso/consultar-alertas';
import { ConsultarFinanceiro } from '../../application/casos-de-uso/consultar-financeiro';
import { LerParametros } from '../../application/casos-de-uso/ler-parametros';
import { SalvarOrcamento } from '../../application/casos-de-uso/salvar-orcamento';
import { SalvarParametros } from '../../application/casos-de-uso/salvar-parametros';

const valor = z.union([z.number(), z.string().max(30), z.null()]).optional();
const Parametros = z.object({
  alerta_analise_dias: valor,
  alerta_pendencia_dias: valor,
  alerta_regulador_dias: valor,
  corte_acervo: valor,
});
const Orcamento = z.object({ tetoMac: valor, atencaoEspecializada: valor, faec: valor, comprometido: valor });

/** Parâmetros, alertas da gerência e financeiro. Mesmas rotas e códigos do Worker. */
@Controller()
export class GestaoController {
  constructor(
    private readonly lerParametros: LerParametros,
    private readonly salvarParametros: SalvarParametros,
    private readonly consultarAlertas: ConsultarAlertas,
    private readonly consultarFinanceiro: ConsultarFinanceiro,
    private readonly salvarOrcamento: SalvarOrcamento,
  ) {}

  @Get('parametros')
  parametros(@Usuario() u: UsuarioAutenticado) {
    return this.lerParametros.executar(u);
  }

  @Put('parametros')
  alterarParametros(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(Parametros)) b: z.infer<typeof Parametros>) {
    return this.salvarParametros.executar(u, b);
  }

  @Get('alertas')
  alertas(@Usuario() u: UsuarioAutenticado) {
    return this.consultarAlertas.executar(u);
  }

  @Get('financeiro')
  financeiro(@Usuario() u: UsuarioAutenticado) {
    return this.consultarFinanceiro.executar(u);
  }

  @Put('financeiro')
  alterarOrcamento(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(Orcamento)) b: z.infer<typeof Orcamento>) {
    return this.salvarOrcamento.executar(u, b);
  }
}
