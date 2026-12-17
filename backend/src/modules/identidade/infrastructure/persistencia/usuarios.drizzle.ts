import { Injectable } from '@nestjs/common';
import { asc, eq, or, SQL, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { papel, unidadeSaude, usuario } from '../../../../shared/infrastructure/database/schema';
import {
  DadosGravaveisDoUsuario, PapelEscolhido, RepositorioDeUsuarios, UsuarioListado,
} from '../../application/portas/usuarios.repositorio';

/** Colunas devolvidas pela API (mesmos nomes do legado). Senha/hash ficam de fora. */
const COLUNAS = {
  id: usuario.id,
  login: usuario.login,
  nome: usuario.nome,
  papel: papel.codigo,
  papelId: usuario.papelId,
  papelNome: papel.nome,
  unidadeId: usuario.unidadeId,
  ativo: usuario.ativo,
  ultimoAcesso: usuario.ultimoAcesso,
};

@Injectable()
export class UsuariosDrizzle extends RepositorioDeUsuarios {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  private consulta() {
    return this.ctx.db.select(COLUNAS).from(usuario).leftJoin(papel, eq(papel.id, usuario.papelId));
  }

  listar(): Promise<UsuarioListado[]> {
    return this.consulta().orderBy(asc(usuario.nome));
  }

  async obter(id: number): Promise<UsuarioListado | null> {
    const [u] = await this.consulta().where(eq(usuario.id, id));
    return u ?? null;
  }

  async travar(id: number): Promise<UsuarioListado | null> {
    const [u] = await this.consulta().where(eq(usuario.id, id)).for('update', { of: usuario });
    return u ?? null;
  }

  async papelPorIdOuCodigo(id: number | null, codigo: string | null): Promise<PapelEscolhido | null> {
    const cond: SQL[] = [];
    if (id !== null) cond.push(eq(papel.id, id));
    if (codigo !== null) cond.push(eq(papel.codigo, codigo));
    if (!cond.length) return null;
    const [p] = await this.ctx.db
      .select({
        id: papel.id,
        codigo: papel.codigo,
        restritoAUnidade: sql<boolean>`EXISTS (SELECT 1 FROM papel_permissao pp WHERE pp.papel_id = papel.id AND pp.permissao = 'escopo.unidade')`,
      })
      .from(papel)
      .where(or(...cond))
      // O id manda; o código só vale quando o id não achar nada.
      .orderBy(sql`${papel.id} = ${id ?? 0} DESC`)
      .limit(1);
    return p ?? null;
  }

  async unidadeExiste(id: number): Promise<boolean> {
    const [r] = await this.ctx.db.select({ id: unidadeSaude.id }).from(unidadeSaude).where(eq(unidadeSaude.id, id));
    return !!r;
  }

  async inserir(d: DadosGravaveisDoUsuario & { login: string; senhaHash: string }): Promise<number | null> {
    const [r] = await this.ctx.db
      .insert(usuario)
      .values(d)
      .onConflictDoNothing({ target: usuario.login })
      .returning({ id: usuario.id });
    return r?.id ?? null;
  }

  async atualizar(id: number, d: DadosGravaveisDoUsuario & { senhaHash: string | null }): Promise<void> {
    const { senhaHash, ...resto } = d;
    await this.ctx.db
      .update(usuario)
      .set(senhaHash ? { ...resto, senhaHash } : resto)
      .where(eq(usuario.id, id));
  }
}
