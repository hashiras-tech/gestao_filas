import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { usuario } from '../../../../shared/infrastructure/database/schema';
import { CredencialDeUsuario, RepositorioDeCredenciais } from '../../application/portas/credenciais.repositorio';

@Injectable()
export class CredenciaisDrizzle extends RepositorioDeCredenciais {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async porLogin(login: string): Promise<CredencialDeUsuario | null> {
    const [u] = await this.ctx.db
      .select({ id: usuario.id, nome: usuario.nome, senhaHash: usuario.senhaHash, ativo: usuario.ativo })
      .from(usuario)
      .where(eq(usuario.login, login));
    return u ?? null;
  }

  async registrarAcesso(usuarioId: number): Promise<void> {
    await this.ctx.db.update(usuario).set({ ultimoAcesso: sql`now()` }).where(eq(usuario.id, usuarioId));
  }
}
