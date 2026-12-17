import { STATUS_ABERTOS } from '../../../../shared/domain/situacao-da-guia';
import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { guia, orcamento, papelPermissao, parametro, procedimento, usuario } from '../../../../shared/infrastructure/database/schema';
import {
  ConsultaDeAlertas, ContagensDeAlerta, GravadorDeParametros, LinhaFinanceira, Orcamento, ReguladorInativo, RepositorioFinanceiro,
} from '../../application/portas/repositorios';
import { ValoresDoOrcamento } from '../../domain/orcamento';

/** Situações em que a guia ainda disputa lugar na fila (DEVOLVIDO não perde o lugar). */
const ABERTOS = sql`(${sql.join(STATUS_ABERTOS.map((s) => sql`${s}`), sql`, `)})`;

@Injectable()
export class ParametrosGestaoDrizzle extends GravadorDeParametros {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async atualizar(chave: string, valor: string): Promise<void> {
    await this.ctx.db.update(parametro).set({ valor }).where(eq(parametro.chave, chave));
  }
}

@Injectable()
export class AlertasDrizzle extends ConsultaDeAlertas {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async contagens(agora: Date, diasAnalise: number, diasPendencia: number): Promise<ContagensDeAlerta> {
    const [r] = await this.ctx.db
      .select({
        analise: sql<number>`COUNT(*) FILTER (WHERE ${guia.status} = 'AGUARDANDO_ANALISE'
          AND ${guia.statusEm} < ${agora.toISOString()}::timestamptz - make_interval(days => ${diasAnalise}::int))::int`,
        pendencias: sql<number>`COUNT(*) FILTER (WHERE ${guia.status} = 'DEVOLVIDO'
          AND ${guia.statusEm} < ${agora.toISOString()}::timestamptz - make_interval(days => ${diasPendencia}::int))::int`,
        emAnalise: sql<number>`COUNT(*) FILTER (WHERE ${guia.status} = 'AGUARDANDO_ANALISE')::int`,
        devolvidas: sql<number>`COUNT(*) FILTER (WHERE ${guia.status} = 'DEVOLVIDO')::int`,
      })
      .from(guia);
    return r;
  }

  reguladoresInativos(agora: Date, dias: number): Promise<ReguladorInativo[]> {
    // "Regulador" = qualquer usuário ativo cujo papel tenha a permissão de regular.
    return this.ctx.db
      .select({ id: usuario.id, nome: usuario.nome, ultimoAcesso: usuario.ultimoAcesso })
      .from(usuario)
      .innerJoin(papelPermissao, and(eq(papelPermissao.papelId, usuario.papelId), eq(papelPermissao.permissao, 'guia.regular')))
      .where(
        and(
          eq(usuario.ativo, true),
          sql`(${usuario.ultimoAcesso} IS NULL
            OR ${usuario.ultimoAcesso} < ${agora.toISOString()}::timestamptz - make_interval(days => ${dias}::int))`,
        ),
      )
      .orderBy(sql`${usuario.ultimoAcesso} ASC NULLS FIRST`, asc(usuario.id));
  }
}

const ORCAMENTO = {
  id: orcamento.id,
  tetoMac: orcamento.tetoMac,
  atencaoEspecializada: orcamento.atencaoEspecializada,
  faec: orcamento.faec,
  comprometido: orcamento.comprometido,
};

@Injectable()
export class FinanceiroDrizzle extends RepositorioFinanceiro {
  private static readonly ID = 1;
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async orcamento(opcoes: { travar?: boolean } = {}): Promise<Orcamento | null> {
    const q = this.ctx.db.select(ORCAMENTO).from(orcamento).where(eq(orcamento.id, FinanceiroDrizzle.ID));
    const [r] = opcoes.travar ? await q.for('update') : await q;
    return r ?? null;
  }

  async salvarOrcamento(v: ValoresDoOrcamento): Promise<Orcamento> {
    const [r] = await this.ctx.db
      .insert(orcamento)
      .values({ id: FinanceiroDrizzle.ID, ...v })
      .onConflictDoUpdate({ target: orcamento.id, set: v })
      .returning(ORCAMENTO);
    return r;
  }

  demandaPorProcedimento(): Promise<LinhaFinanceira[]> {
    const pacientes = sql<number>`COUNT(${guia.id})::int`;
    return this.ctx.db
      .select({
        procedimentoId: procedimento.id,
        procedimento: procedimento.nome,
        sigtapCodigo: procedimento.sigtapCodigo,
        pacientes,
        valor: sql<number>`${procedimento.valor}::float`,
        demanda: sql<number>`(COUNT(${guia.id}) * ${procedimento.valor})::float`,
      })
      .from(procedimento)
      .leftJoin(guia, and(eq(guia.procedimentoId, procedimento.id), sql`${guia.status} IN ${ABERTOS}`))
      .groupBy(procedimento.id)
      .orderBy(desc(pacientes), asc(procedimento.id));
  }
}
