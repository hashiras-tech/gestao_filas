import bcrypt from 'bcryptjs';
import { eq, sql } from 'drizzle-orm';
import { Permissao, PERMISSOES } from '../../src/shared/domain/permissoes';
import { UsuarioAutenticado } from '../../src/shared/domain/usuario-autenticado';
import { ContextoTransacional } from '../../src/shared/infrastructure/database/contexto-transacional';
import * as t from '../../src/shared/infrastructure/database/schema';
import { cpf } from './documentos';

let n = 0;
const unico = (p: string) => `${p} ${++n}-${Math.random().toString(36).slice(2, 7)}`;

/** Construtores de dados de teste. Gravam na transação corrente (dentro de `isolado`, somem no fim). */
export class Fixtures {
  constructor(private readonly ctx: ContextoTransacional) {}

  private get db() {
    return this.ctx.db;
  }

  /** Usuário em memória com as permissões dadas (sem linha no banco: serve para casos de uso). */
  usuario(permissoes: Permissao[] = [...PERMISSOES].filter((p) => p !== 'escopo.unidade'), extra: Partial<{ id: number; nome: string; unidadeId: number | null }> = {}) {
    return new UsuarioAutenticado({
      id: extra.id ?? 999_000 + ++n,
      nome: extra.nome ?? 'Usuário de Teste',
      papel: 'TESTE',
      papelNome: 'Teste',
      permissoes,
      unidadeId: extra.unidadeId ?? null,
      ip: '127.0.0.1',
    });
  }

  /** Usuário gravado no banco com um papel do sistema (para fluxos que precisam de FK ou login). */
  async usuarioNoBanco(o: { papel?: string; login?: string; senha?: string; ativo?: boolean; unidadeId?: number | null } = {}) {
    const [p] = await this.db.select().from(t.papel).where(eq(t.papel.codigo, o.papel ?? 'GESTOR'));
    const [u] = await this.db
      .insert(t.usuario)
      .values({
        login: o.login ?? unico('user').replace(/\W/g, '').toLowerCase(),
        nome: unico('Usuário'),
        perfil: p.codigo,
        papelId: p.id,
        senhaHash: bcrypt.hashSync(o.senha ?? 'senha-forte-123', 4), // custo 4: rápido nos testes
        ativo: o.ativo ?? true,
        unidadeId: o.unidadeId ?? null,
      })
      .returning();
    return u;
  }

  async regiao(nome = unico('Região')) {
    const [r] = await this.db.insert(t.regiaoSanitaria).values({ nome }).returning();
    return r;
  }

  async unidade(o: Partial<{ nome: string; tipo: string; regiaoId: number | null }> = {}) {
    const [r] = await this.db
      .insert(t.unidadeSaude)
      .values({ nome: o.nome ?? unico('UBS'), tipo: o.tipo ?? 'UBS', regiaoId: o.regiaoId ?? null })
      .returning();
    return r;
  }

  async especialidade(nome = unico('Especialidade')) {
    const [r] = await this.db.insert(t.especialidade).values({ nome }).returning();
    return r;
  }

  async sigtap(o: Partial<typeof t.sigtap.$inferInsert> = {}) {
    const codigo = o.codigo ?? String(404000000 + Math.floor(Math.random() * 999999)).padStart(10, '0');
    const [r] = await this.db
      .insert(t.sigtap)
      .values({ codigo, nome: o.nome ?? unico('PROCEDIMENTO SIGTAP'), valor: o.valor ?? 100, grupo: o.grupo ?? codigo.slice(0, 2), subgrupo: o.subgrupo ?? codigo.slice(0, 4), ...o })
      .onConflictDoNothing()
      .returning();
    return r;
  }

  async procedimento(o: Partial<{ nome: string; tipo: string; especialidadeId: number; sigtapCodigo: string; valor: number }> = {}) {
    const especialidadeId = o.especialidadeId ?? (await this.especialidade()).id;
    const [r] = await this.db
      .insert(t.procedimento)
      .values({
        nome: o.nome ?? unico('Procedimento'),
        tipo: o.tipo ?? 'CIRURGIA',
        especialidadeId,
        sigtapCodigo: o.sigtapCodigo ?? '0405030169',
        valor: o.valor ?? 1000,
      })
      .returning();
    return r;
  }

  async prestador(o: Partial<{ nome: string; cnpj: string | null }> = {}) {
    const [r] = await this.db.insert(t.prestador).values({ nome: o.nome ?? unico('Prestador'), cnpj: o.cnpj ?? null }).returning();
    return r;
  }

  async cid(codigo = 'H33', nome = 'Descolamento e defeitos da retina') {
    await this.db.insert(t.cid).values({ codigo, nome }).onConflictDoNothing();
    return { codigo, nome };
  }

  async parametro(chave: string, valor: string) {
    await this.db.insert(t.parametro).values({ chave, valor }).onConflictDoUpdate({ target: t.parametro.chave, set: { valor } });
  }

  /** Campos mínimos de uma guia válida (unidade e procedimento criados na hora). */
  async camposDeGuia(extra: Record<string, unknown> = {}) {
    const unidade = await this.unidade();
    const proc = await this.procedimento();
    return {
      nome: 'Maria de Teste',
      cpf: cpf(),
      nascimento: '1960-05-10',
      unidadeId: String(unidade.id),
      procedimentoId: String(proc.id),
      dataSolicitacao: '2026-12-10',
      ...extra,
    } as Record<string, unknown>;
  }

  async auditorias(entidade: string, entidadeId?: string) {
    return this.db
      .select()
      .from(t.auditoria)
      .where(entidadeId ? sql`${t.auditoria.entidade} = ${entidade} AND ${t.auditoria.entidadeId} = ${entidadeId}` : eq(t.auditoria.entidade, entidade))
      .orderBy(t.auditoria.id);
  }

  async historico(guiaId: string) {
    return this.db.select().from(t.guiaHistorico).where(eq(t.guiaHistorico.guiaId, guiaId)).orderBy(t.guiaHistorico.data);
  }

  async guia(id: string) {
    const [g] = await this.db.select().from(t.guia).where(eq(t.guia.id, id));
    return g;
  }
}
