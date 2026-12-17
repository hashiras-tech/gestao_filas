import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { EmissorDeToken, ProvedorDeSessao, VerificadorDeTokenDeIntegracao } from '../../application/portas/sessao';
import { ErroNaoAutenticado, ErroSemPermissao } from '../../domain/erros';
import { ipDe, ROTA_PUBLICA } from './decoradores';

/**
 * Guarda global: toda rota exige Bearer válido, salvo as marcadas com @Publica(). A permissão é checada no caso de uso.
 * Aceita o JWT de sessão (login), conferido contra a sessão no servidor, ou um token de integração (`gf_...`),
 * que só vale para consultas.
 */
@Injectable()
export class GuardaDeAutenticacao implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: EmissorDeToken,
    private readonly sessoes: ProvedorDeSessao,
    private readonly integracoes: VerificadorDeTokenDeIntegracao,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(ROTA_PUBLICA, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<Request & { usuario?: unknown }>();
    const [tipo, token] = (req.headers.authorization ?? '').split(' ');
    if (tipo !== 'Bearer' || !token) throw new ErroNaoAutenticado('Não autenticado');

    if (this.integracoes.reconhece(token)) {
      // Token de integração: sem sessão no servidor (não cai por inatividade; é revogável e tem validade própria).
      const id = await this.integracoes.verificar(token);
      if (!id) throw new ErroNaoAutenticado('Token de integração inválido, expirado ou revogado');
      if (!this.integracoes.permite(req.method, req.originalUrl)) throw new ErroSemPermissao('Token de integração só permite consultas');
      req.usuario = await this.sessoes.carregar(id, ipDe(req));
    } else {
      const acesso = await this.tokens.verificar(token);
      if (!acesso) throw new ErroNaoAutenticado('Sessão expirada ou inválida');
      // Sessão no servidor: inatividade, logout e limite de 8 h valem na hora.
      req.usuario = await this.sessoes.validar(acesso, ipDe(req));
    }
    return true;
  }
}
