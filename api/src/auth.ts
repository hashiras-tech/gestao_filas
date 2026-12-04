import {
  ArgumentsHost, Body, CanActivate, Catch, Controller, ExceptionFilter, ExecutionContext, Get, HttpException, Injectable, Post, Req,
  SetMetadata, UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request, Response } from 'express';
import { carregarUsuario, HttpErr, Usuario } from './core/db';
import * as R from './core/regras';
import { Database } from './database';

export const Publico = () => SetMetadata('publico', true);
const ip = (req: Request) => (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || null;

/**
 * Valida o token e recarrega papel/permissões do banco a cada requisição (RBAC com revogação imediata).
 * As permissões de cada funcionalidade são conferidas no núcleo (core/regras.ts).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private jwt: JwtService, private reflector: Reflector, private db: Database) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>('publico', [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest();
    const [tipo, token] = (req.headers.authorization ?? '').split(' ');
    if (tipo !== 'Bearer' || !token) throw new UnauthorizedException();
    let sub: number;
    try {
      sub = (await this.jwt.verifyAsync<{ sub: number }>(token)).sub;
    } catch {
      throw new UnauthorizedException();
    }
    req.user = await carregarUsuario(this.db, sub, ip(req));
    return true;
  }
}

/** Erros do núcleo viram a mesma resposta JSON do Worker. */
@Catch(HttpErr)
export class HttpErrFilter implements ExceptionFilter {
  catch(e: HttpErr, host: ArgumentsHost) {
    host.switchToHttp().getResponse<Response>().status(e.status).json({ statusCode: e.status, message: e.message });
  }
}

@Controller('auth')
export class AuthController {
  constructor(private db: Database, private jwt: JwtService) {}

  @Publico()
  @Post('login')
  async login(@Body() b: { login?: string; senha?: string }, @Req() req: Request) {
    try {
      const sub = await R.login(this.db, b.login, b.senha, ip(req));
      const u = await carregarUsuario(this.db, sub, ip(req));
      return { token: await this.jwt.signAsync({ sub }), user: R.sessao(u) };
    } catch (e) {
      if (e instanceof HttpErr) throw new HttpException(e.message, e.status);
      throw e;
    }
  }

  /** Sessão atual (o front chama ao abrir para pegar permissões atualizadas). */
  @Get('eu')
  eu(@Req() req: { user: Usuario }) { return R.sessao(req.user); }
}
