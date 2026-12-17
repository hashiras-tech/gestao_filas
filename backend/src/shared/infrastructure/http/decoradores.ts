import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import { UsuarioAutenticado } from '../../domain/usuario-autenticado';

export const ROTA_PUBLICA = 'rota-publica';
/** Rota sem token (login, saúde, anexo com URL assinada). */
export const Publica = () => SetMetadata(ROTA_PUBLICA, true);

/** Usuário autenticado da requisição (preenchido pelo GuardaDeAutenticacao). */
export const Usuario = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): UsuarioAutenticado => ctx.switchToHttp().getRequest<{ usuario: UsuarioAutenticado }>().usuario,
);

/** IP do cliente (atrás do ALB/ingress do EKS vem em X-Forwarded-For; `trust proxy` configurado em main.ts). */
export const ipDe = (req: Request): string | null => req.ip ?? null;
