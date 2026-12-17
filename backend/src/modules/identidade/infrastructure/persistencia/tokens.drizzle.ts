import { Injectable } from '@nestjs/common';
import { and, desc, eq, gt, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { VerificadorDeTokenDeIntegracao } from '../../../../shared/application/portas/sessao';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { tokenIntegracao, usuario } from '../../../../shared/infrastructure/database/schema';
import { GeradorDeSegredo, RepositorioDeTokens, TokenGravado } from '../../application/portas/tokens.repositorio';
import { ehTokenDeIntegracao, integracaoPode, PREFIXO_TOKEN_INTEGRACAO } from '../../domain/token-de-integracao';

const COLUNAS = {
  id: tokenIntegracao.id, usuarioId: tokenIntegracao.usuarioId, nome: tokenIntegracao.nome, prefixo: tokenIntegracao.prefixo,
  criadoEm: tokenIntegracao.criadoEm, expiraEm: tokenIntegracao.expiraEm, ultimoUsoEm: tokenIntegracao.ultimoUsoEm, revogadoEm: tokenIntegracao.revogadoEm,
};

@Injectable()
export class TokensDrizzle extends RepositorioDeTokens {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async inserir(t: { usuarioId: number; nome: string; prefixo: string; hash: string; expiraEm: Date; criadoPor: number }): Promise<TokenGravado> {
    const [r] = await this.ctx.db.insert(tokenIntegracao).values(t).returning(COLUNAS);
    return r;
  }

  listar(usuarioId: number): Promise<TokenGravado[]> {
    return this.ctx.db.select(COLUNAS).from(tokenIntegracao).where(eq(tokenIntegracao.usuarioId, usuarioId)).orderBy(desc(tokenIntegracao.criadoEm));
  }

  async obter(id: string): Promise<TokenGravado | null> {
    const [r] = await this.ctx.db.select(COLUNAS).from(tokenIntegracao).where(eq(tokenIntegracao.id, id)).for('update');
    return r ?? null;
  }

  async revogar(id: string): Promise<void> {
    await this.ctx.db.update(tokenIntegracao).set({ revogadoEm: sql`now()` }).where(eq(tokenIntegracao.id, id));
  }

  async donoValido(hash: string, agora: Date): Promise<number | null> {
    const [r] = await this.ctx.db
      .update(tokenIntegracao)
      .set({ ultimoUsoEm: agora })
      .where(
        and(
          eq(tokenIntegracao.hash, hash),
          isNull(tokenIntegracao.revogadoEm),
          gt(tokenIntegracao.expiraEm, agora),
          sql`EXISTS (SELECT 1 FROM usuario u WHERE u.id = token_integracao.usuario_id AND u.ativo)`,
        ),
      )
      .returning({ usuarioId: tokenIntegracao.usuarioId });
    return r?.usuarioId ?? null;
  }

  async usuarioAtivo(id: number) {
    const [u] = await this.ctx.db.select({ id: usuario.id, nome: usuario.nome }).from(usuario).where(and(eq(usuario.id, id), eq(usuario.ativo, true)));
    return u ?? null;
  }
}

/** Segredo de 256 bits (base64url) com prefixo; no banco só o SHA-256 (token aleatório longo dispensa bcrypt). */
@Injectable()
export class SegredoAleatorio extends GeradorDeSegredo {
  novo() {
    const token = PREFIXO_TOKEN_INTEGRACAO + randomBytes(32).toString('base64url');
    return { token, prefixo: token.slice(0, 10), hash: this.hash(token) };
  }
  hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}

@Injectable()
export class VerificadorDeIntegracao extends VerificadorDeTokenDeIntegracao {
  constructor(
    private readonly tokens: RepositorioDeTokens,
    private readonly segredos: GeradorDeSegredo,
    private readonly relogio: Relogio,
  ) {
    super();
  }
  reconhece(token: string): boolean {
    return ehTokenDeIntegracao(token);
  }
  async verificar(token: string): Promise<number | null> {
    if (!/^gf_[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
    return this.tokens.donoValido(this.segredos.hash(token), this.relogio.agora());
  }
  permite(metodo: string, caminho: string): boolean {
    return integracaoPode(metodo, caminho);
  }
}
