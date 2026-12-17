import { Injectable } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { Permissao } from '../../../../shared/domain/permissoes';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { papel, papelPermissao, sessao, usuario } from '../../../../shared/infrastructure/database/schema';
import { MotivoDeEncerramento } from '../../domain/sessao';
import { LeitorDeUsuarioAutenticado, NovaSessao, RepositorioDeSessoes, SessaoGravada } from '../../application/portas/sessoes.repositorio';

@Injectable()
export class SessoesDrizzle extends RepositorioDeSessoes {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async abrir(s: NovaSessao): Promise<string> {
    const [r] = await this.ctx.db
      .insert(sessao)
      .values({ usuarioId: s.usuarioId, criadaEm: s.agora, ultimoUso: s.agora, expiraEm: s.expiraEm, ip: s.ip, agente: s.agente })
      .returning({ id: sessao.id });
    return r.id;
  }

  async buscar(sessaoId: string, usuarioId: number): Promise<SessaoGravada | null> {
    const [r] = await this.ctx.db
      .select({
        id: sessao.id,
        usuarioId: sessao.usuarioId,
        usuarioNome: usuario.nome,
        ultimoUso: sessao.ultimoUso,
        expiraEm: sessao.expiraEm,
        encerradaEm: sessao.encerradaEm,
      })
      .from(sessao)
      .innerJoin(usuario, eq(usuario.id, sessao.usuarioId))
      .where(and(eq(sessao.id, sessaoId), eq(sessao.usuarioId, usuarioId)));
    return r ?? null;
  }

  async renovar(sessaoId: string, agora: Date): Promise<void> {
    await this.ctx.db.update(sessao).set({ ultimoUso: agora }).where(and(eq(sessao.id, sessaoId), isNull(sessao.encerradaEm)));
  }

  async encerrar(sessaoId: string, motivo: MotivoDeEncerramento, agora: Date): Promise<boolean> {
    const r = await this.ctx.db
      .update(sessao)
      .set({ encerradaEm: agora, motivo })
      .where(and(eq(sessao.id, sessaoId), isNull(sessao.encerradaEm)))
      .returning({ id: sessao.id });
    return r.length > 0;
  }

  async encerrarDoUsuario(usuarioId: number, motivo: MotivoDeEncerramento, agora: Date): Promise<number> {
    const r = await this.ctx.db
      .update(sessao)
      .set({ encerradaEm: agora, motivo })
      .where(and(eq(sessao.usuarioId, usuarioId), isNull(sessao.encerradaEm)))
      .returning({ id: sessao.id });
    return r.length;
  }
}

@Injectable()
export class UsuarioAutenticadoDrizzle extends LeitorDeUsuarioAutenticado {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async ativo(usuarioId: number) {
    const [u] = await this.ctx.db
      .select({
        id: usuario.id,
        nome: usuario.nome,
        unidadeId: usuario.unidadeId,
        papel: papel.codigo,
        papelNome: papel.nome,
        permissoes: sql<Permissao[]>`COALESCE((SELECT json_agg(${papelPermissao.permissao}) FROM ${papelPermissao}
          WHERE ${papelPermissao.papelId} = ${papel.id}), '[]'::json)`,
      })
      .from(usuario)
      .innerJoin(papel, eq(papel.id, usuario.papelId))
      .where(and(eq(usuario.id, usuarioId), eq(usuario.ativo, true)));
    return u ?? null;
  }
}
