import { Injectable } from '@nestjs/common';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { papel, papelPermissao, permissao, usuario } from '../../../../shared/infrastructure/database/schema';
import {
  CatalogoDePermissoes, PapelDetalhado, PermissaoDoCatalogo, RepositorioDePapeis,
} from '../../application/portas/papeis.repositorio';

/**
 * Mesmo formato do legado (PAPEL_SQL): permissões ordenadas e contagem de usuários.
 * Subconsultas correlacionadas em SQL literal e qualificado: num select de uma tabela só o Drizzle escreve as colunas
 * sem o nome da tabela, e `"id"` dentro de `FROM usuario` seria o id do usuário.
 */
const COLUNAS = {
  id: papel.id,
  codigo: papel.codigo,
  nome: papel.nome,
  descricao: papel.descricao,
  sistema: papel.sistema,
  permissoes: sql<string[]>`COALESCE((SELECT json_agg(pp.permissao ORDER BY pp.permissao) FROM papel_permissao pp
    WHERE pp.papel_id = papel.id), '[]'::json)`,
  usuarios: sql<number>`(SELECT count(*)::int FROM usuario x WHERE x.papel_id = papel.id)`,
};

@Injectable()
export class PapeisDrizzle extends RepositorioDePapeis {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  listar(): Promise<PapelDetalhado[]> {
    return this.ctx.db.select(COLUNAS).from(papel).orderBy(desc(papel.sistema), asc(papel.nome));
  }

  async obter(id: number): Promise<PapelDetalhado | null> {
    const [p] = await this.ctx.db.select(COLUNAS).from(papel).where(eq(papel.id, id));
    return p ?? null;
  }

  async travar(id: number): Promise<PapelDetalhado | null> {
    const [p] = await this.ctx.db.select(COLUNAS).from(papel).where(eq(papel.id, id)).for('update', { of: papel });
    return p ?? null;
  }

  async papelIdDoUsuario(usuarioId: number): Promise<number | null> {
    const [u] = await this.ctx.db.select({ papelId: usuario.papelId }).from(usuario).where(eq(usuario.id, usuarioId));
    return u?.papelId ?? null;
  }

  async inserir(d: { codigo: string; nome: string; descricao: string | null }): Promise<number | null> {
    const [r] = await this.ctx.db.insert(papel).values(d).onConflictDoNothing({ target: papel.codigo }).returning({ id: papel.id });
    return r?.id ?? null;
  }

  async atualizar(id: number, d: { nome: string; descricao: string | null }): Promise<void> {
    await this.ctx.db.update(papel).set(d).where(eq(papel.id, id));
  }

  async definirPermissoes(id: number, permissoes: readonly string[]): Promise<void> {
    await this.ctx.db.delete(papelPermissao).where(eq(papelPermissao.papelId, id));
    if (permissoes.length) await this.ctx.db.insert(papelPermissao).values(permissoes.map((p) => ({ papelId: id, permissao: p })));
  }

  async excluir(id: number): Promise<void> {
    await this.ctx.db.delete(papel).where(eq(papel.id, id));
  }
}

@Injectable()
export class PermissoesDrizzle extends CatalogoDePermissoes {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  listar(): Promise<PermissaoDoCatalogo[]> {
    return this.ctx.db
      .select({ codigo: permissao.codigo, nome: permissao.nome, grupo: permissao.grupo, descricao: permissao.descricao })
      .from(permissao)
      .orderBy(asc(permissao.grupo), asc(permissao.nome));
  }

  async codigos(): Promise<string[]> {
    return (await this.ctx.db.select({ codigo: permissao.codigo }).from(permissao)).map((r) => r.codigo);
  }
}
