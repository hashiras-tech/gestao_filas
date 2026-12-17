import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ProvedorDeSessao, VerificadorDeTokenDeIntegracao } from '../../shared/application/portas/sessao';
import { GuardaDeAutenticacao } from '../../shared/infrastructure/http/guarda-de-autenticacao';
import { Autenticar } from './application/casos-de-uso/autenticar';
import { CriarTokenDeIntegracao, ListarTokensDeIntegracao, RevogarTokenDeIntegracao } from './application/casos-de-uso/tokens-de-integracao';
import { GeradorDeSegredo, RepositorioDeTokens } from './application/portas/tokens.repositorio';
import { TokensController } from './infrastructure/http/tokens.controller';
import { SegredoAleatorio, TokensDrizzle, VerificadorDeIntegracao } from './infrastructure/persistencia/tokens.drizzle';
import { LimitadorDeTentativas } from './application/portas/limitador-de-tentativas';
import { LimitadorEmMemoria } from './infrastructure/persistencia/limitador-em-memoria';
import { ExcluirPapel } from './application/casos-de-uso/excluir-papel';
import { ListarPapeis } from './application/casos-de-uso/listar-papeis';
import { ListarPermissoes } from './application/casos-de-uso/listar-permissoes';
import { ListarUsuarios } from './application/casos-de-uso/listar-usuarios';
import { SalvarPapel } from './application/casos-de-uso/salvar-papel';
import { SalvarUsuario } from './application/casos-de-uso/salvar-usuario';
import { RepositorioDeCredenciais } from './application/portas/credenciais.repositorio';
import { HasherDeSenha } from './application/portas/hasher-de-senha';
import { CatalogoDePermissoes, RepositorioDePapeis } from './application/portas/papeis.repositorio';
import { RepositorioDeUsuarios } from './application/portas/usuarios.repositorio';
import { AuthController } from './infrastructure/http/auth.controller';
import { PapeisController, PermissoesController } from './infrastructure/http/papeis.controller';
import { UsuariosController } from './infrastructure/http/usuarios.controller';
import { CredenciaisDrizzle } from './infrastructure/persistencia/credenciais.drizzle';
import { GestorInicial } from './infrastructure/persistencia/gestor-inicial';
import { HasherBcrypt } from './infrastructure/persistencia/hasher-bcrypt';
import { PapeisDrizzle, PermissoesDrizzle } from './infrastructure/persistencia/papeis.drizzle';
import { SessoesDrizzle, UsuarioAutenticadoDrizzle } from './infrastructure/persistencia/sessoes.drizzle';
import { Sair } from './application/casos-de-uso/sair';
import { ValidarSessao } from './application/casos-de-uso/validar-sessao';
import { LeitorDeUsuarioAutenticado, RepositorioDeSessoes } from './application/portas/sessoes.repositorio';
import { UsuariosDrizzle } from './infrastructure/persistencia/usuarios.drizzle';

/** Identidade e acesso: login, logout, sessão no servidor (inatividade) e RBAC, usuários, papéis, permissões e tokens de integração. */
@Module({
  controllers: [AuthController, UsuariosController, PermissoesController, PapeisController, TokensController],
  providers: [
    Autenticar,
    Sair,
    ValidarSessao,
    GestorInicial,
    ListarUsuarios,
    SalvarUsuario,
    ListarPermissoes,
    ListarPapeis,
    SalvarPapel,
    ExcluirPapel,
    CriarTokenDeIntegracao,
    ListarTokensDeIntegracao,
    RevogarTokenDeIntegracao,
    { provide: RepositorioDeTokens, useClass: TokensDrizzle },
    { provide: GeradorDeSegredo, useClass: SegredoAleatorio },
    { provide: VerificadorDeTokenDeIntegracao, useClass: VerificadorDeIntegracao },
    { provide: RepositorioDeCredenciais, useClass: CredenciaisDrizzle },
    { provide: RepositorioDeUsuarios, useClass: UsuariosDrizzle },
    { provide: RepositorioDePapeis, useClass: PapeisDrizzle },
    { provide: CatalogoDePermissoes, useClass: PermissoesDrizzle },
    { provide: HasherDeSenha, useClass: HasherBcrypt },
    { provide: LimitadorDeTentativas, useClass: LimitadorEmMemoria },
    { provide: RepositorioDeSessoes, useClass: SessoesDrizzle },
    { provide: LeitorDeUsuarioAutenticado, useClass: UsuarioAutenticadoDrizzle },
    { provide: ProvedorDeSessao, useExisting: ValidarSessao },
    { provide: APP_GUARD, useClass: GuardaDeAutenticacao },
  ],
  exports: [ProvedorDeSessao, HasherDeSenha],
})
export class IdentidadeModule {}
