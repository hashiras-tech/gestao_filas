import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { UsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { ipDe, Publica, Usuario } from '../../../../shared/infrastructure/http/decoradores';
import { ValidacaoZod } from '../../../../shared/infrastructure/http/validacao-zod';
import { Autenticar } from '../../application/casos-de-uso/autenticar';
import { Sair } from '../../application/casos-de-uso/sair';

const Login = z.object({ login: z.string().max(80).default(''), senha: z.string().max(200).default('') });

@Controller('auth')
export class AuthController {
  constructor(
    private readonly autenticar: Autenticar,
    private readonly sair: Sair,
  ) {}

  @Publica()
  @Post('login')
  @HttpCode(200)
  login(@Body(new ValidacaoZod(Login)) b: z.infer<typeof Login>, @Req() req: Request) {
    return this.autenticar.executar({ ...b, ip: ipDe(req), agente: req.headers['user-agent'] ?? null });
  }

  /**
   * Sessão atual: o front chama ao abrir para pegar permissões atualizadas. Passar pela guarda já renova
   * a atividade, então também serve de keep-alive ("continuar conectado").
   */
  @Get('eu')
  eu(@Usuario() u: UsuarioAutenticado) {
    return u.sessao();
  }

  /** Logout: encerra a sessão no servidor (o token deixa de valer na hora). */
  @Post('logout')
  @HttpCode(200)
  logout(@Usuario() u: UsuarioAutenticado) {
    return this.sair.executar(u);
  }
}
