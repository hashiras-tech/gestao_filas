import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AcessoDoToken, EmissorDeToken } from '../../application/portas/sessao';

@Injectable()
export class TokenJwt extends EmissorDeToken {
  constructor(private readonly jwt: JwtService) {
    super();
  }
  emitir(acesso: { usuarioId: number; sessaoId: string }): Promise<string> {
    return this.jwt.signAsync({ sub: acesso.usuarioId, sid: acesso.sessaoId });
  }
  async verificar(token: string): Promise<AcessoDoToken | null> {
    try {
      const { sub, sid } = await this.jwt.verifyAsync<{ sub: unknown; sid?: unknown }>(token, { algorithms: ['HS256'] });
      if (typeof sub !== 'number' || !Number.isInteger(sub) || sub <= 0) return null;
      return { usuarioId: sub, sessaoId: typeof sid === 'string' ? sid : null };
    } catch {
      return null;
    }
  }
}
