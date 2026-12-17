import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { ListarUsuarios } from '../../application/casos-de-uso/listar-usuarios';
import { SalvarUsuario } from '../../application/casos-de-uso/salvar-usuario';
import { IdNumerico } from '../../../../shared/infrastructure/http/id-numerico';

const idOuNulo = z.union([z.number(), z.string().max(20), z.null()]).optional();
const CorpoUsuario = z.object({
  login: z.string().max(80).nullish(),
  nome: z.string().max(200).nullish(),
  papelId: idOuNulo,
  perfil: z.string().max(30).nullish(),
  papel: z.string().max(30).nullish(),
  unidadeId: idOuNulo,
  senha: z.string().max(200).nullish(),
  ativo: z.boolean().nullish(),
});
type CorpoUsuario = z.infer<typeof CorpoUsuario>;

@Controller('usuarios')
export class UsuariosController {
  constructor(
    private readonly listar: ListarUsuarios,
    private readonly salvar: SalvarUsuario,
  ) {}

  @Get()
  lista(@Usuario() u: UsuarioAutenticado) {
    return this.listar.executar(u);
  }

  @Post()
  criar(@Usuario() u: UsuarioAutenticado, @Body(new ValidacaoZod(CorpoUsuario)) b: CorpoUsuario) {
    return this.salvar.executar(u, b);
  }

  @Put(':id')
  alterar(@Usuario() u: UsuarioAutenticado, @Param('id', new IdNumerico()) id: number, @Body(new ValidacaoZod(CorpoUsuario)) b: CorpoUsuario) {
    return this.salvar.executar(u, { ...b, id });
  }
}
