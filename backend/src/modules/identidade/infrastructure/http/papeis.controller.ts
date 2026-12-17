import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { ExcluirPapel } from '../../application/casos-de-uso/excluir-papel';
import { ListarPapeis } from '../../application/casos-de-uso/listar-papeis';
import { ListarPermissoes } from '../../application/casos-de-uso/listar-permissoes';
import { SalvarPapel } from '../../application/casos-de-uso/salvar-papel';
import { IdNumerico } from '../../../../shared/infrastructure/http/id-numerico';

const CorpoPapel = z.object({
  nome: z.string().max(200).nullish(),
  descricao: z.string().max(2000).nullish(),
  codigo: z.string().max(200).nullish(),
  permissoes: z.array(z.string().max(100)).max(200).nullish(),
});
type CorpoPapel = z.infer<typeof CorpoPapel>;

@Controller('permissoes')
export class PermissoesController {
  constructor(private readonly listar: ListarPermissoes) {}

  @Get()
  lista(@Usuario() u: UsuarioAutenticado) {
    return this.listar.executar(u);
  }
}

@Controller('papeis')
export class PapeisController {
  constructor(
    private readonly listar: ListarPapeis,
    private readonly salvar: SalvarPapel,
    private readonly excluirPapel: ExcluirPapel,
  ) {}

  @Get()
  lista(@Usuario() u: UsuarioAutenticado) {
    return this.listar.executar(u);
  }

  @Post()
  criar(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(CorpoPapel)) b: CorpoPapel) {
    return this.salvar.executar(u, b);
  }

  @Put(':id')
  alterar(@Usuario() u: UsuarioAutenticado, @Param('id', new IdNumerico()) id: number, @Body(new ValidacaoZod(CorpoPapel)) b: CorpoPapel) {
    return this.salvar.executar(u, { ...b, id });
  }

  @Delete(':id')
  excluir(@Usuario() u: UsuarioAutenticado, @Param('id', new IdNumerico()) id: number) {
    return this.excluirPapel.executar(u, id);
  }
}
