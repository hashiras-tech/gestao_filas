import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { ErroNaoEncontrado } from '../../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { inteiro } from '../../../../shared/domain/valores/texto';
import { Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { AdicionarProcedimento } from '../../application/casos-de-uso/adicionar-procedimento';
import { AtualizarProcedimento } from '../../application/casos-de-uso/atualizar-procedimento';
import { BuscarCids } from '../../application/casos-de-uso/buscar-cids';
import { BuscarSigtap } from '../../application/casos-de-uso/buscar-sigtap';
import { ConferirSigtap } from '../../application/casos-de-uso/conferir-sigtap';
import { ListarGruposSigtap } from '../../application/casos-de-uso/listar-grupos-sigtap';
import { SincronizarCatalogo } from '../../application/casos-de-uso/sincronizar-catalogo';
import { UltimaSincronizacao } from '../../application/casos-de-uso/ultima-sincronizacao';

const numeroOuTexto = z.union([z.number(), z.string().max(30)]);

const FiltroSigtap = z.object({
  q: z.string().max(200).optional(),
  grupo: z.string().max(10).optional(),
  instrumento: z.string().max(10).optional(),
});
const FiltroCid = z.object({ q: z.string().max(200).optional(), procedimentoId: z.string().max(20).optional() });
const Sincronizar = z.object({ limite: numeroOuTexto.optional() });
const NovoProcedimento = z.object({
  sigtapCodigo: numeroOuTexto.nullish(),
  especialidadeId: numeroOuTexto.nullish(),
  tipo: z.string().max(20).nullish(),
  nome: z.string().max(300).nullish(),
});
const AlteracaoProcedimento = z.object({
  nome: z.string().max(300).nullish(),
  especialidadeId: numeroOuTexto.nullish(),
  tipo: z.string().max(20).nullish(),
  valor: z.union([numeroOuTexto, z.null()]).optional(),
  valorManual: z.boolean().optional(),
});

const INT_MAX = 2_147_483_647;
/** `:id` numérico (como o `idNum` do Worker): inválido vira 404. */
const idNumerico = (v: string): number => {
  const n = inteiro(v);
  if (!n || n < 1 || n > INT_MAX) throw new ErroNaoEncontrado('Não encontrado');
  return n;
};

/** SIGTAP, CID e catálogo de procedimentos. Busca/grupos/CID só exigem autenticação (como no Worker). */
@Controller()
export class CatalogoController {
  constructor(
    private readonly buscarSigtap: BuscarSigtap,
    private readonly gruposSigtap: ListarGruposSigtap,
    private readonly buscarCids: BuscarCids,
    private readonly conferir: ConferirSigtap,
    private readonly sincronizar: SincronizarCatalogo,
    private readonly ultimaSincronizacao: UltimaSincronizacao,
    private readonly adicionar: AdicionarProcedimento,
    private readonly atualizar: AtualizarProcedimento,
  ) {}

  @Get('sigtap')
  sigtap(@Usuario() u: UsuarioAutenticado, @Query(new ValidacaoZod(FiltroSigtap)) f: z.infer<typeof FiltroSigtap>) {
    return this.buscarSigtap.executar(u, f);
  }

  @Get('sigtap/grupos')
  grupos(@Usuario() u: UsuarioAutenticado) {
    return this.gruposSigtap.executar(u);
  }

  @Get('sigtap/sincronizacao')
  sincronizacao(@Usuario() u: UsuarioAutenticado) {
    return this.ultimaSincronizacao.executar(u);
  }

  @Post('sigtap/sincronizar')
  @HttpCode(200)
  sincronizarCatalogo(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(Sincronizar)) b: z.infer<typeof Sincronizar>) {
    return this.sincronizar.executar(u, b);
  }

  @Get('sigtap/:codigo/oficial')
  oficial(@Usuario() u: UsuarioAutenticado, @Param('codigo') codigo: string) {
    return this.conferir.executar(u, codigo);
  }

  @Get('cid')
  cid(@Usuario() u: UsuarioAutenticado, @Query(new ValidacaoZod(FiltroCid)) f: z.infer<typeof FiltroCid>) {
    return this.buscarCids.executar(u, f);
  }

  @Post('procedimentos')
  criar(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(NovoProcedimento)) b: z.infer<typeof NovoProcedimento>) {
    return this.adicionar.executar(u, b);
  }

  @Patch('procedimentos/:id')
  alterar(
    @Usuario() u: UsuarioAutenticado,
    @Param('id') id: string,
    @Body(new ValidacaoZod(AlteracaoProcedimento)) b: z.infer<typeof AlteracaoProcedimento>,
  ) {
    return this.atualizar.executar(u, idNumerico(id), b);
  }
}
