import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { ConsultaDoPainel, DadosDoPainel, MesDaSerie } from '../../application/portas/consultas';
import { FiltrosDaFila } from '../../domain/filtros-da-fila';
import { ContagemPorProcedimento, IndicadoresDaFila } from '../../domain/painel';
import { STATUS_DE_SAIDA } from '../../domain/situacao';
import { condicoes, emLista, FROM_BASE, FUSO, JUNCOES, onde } from './sql-da-fila';

type Linha<T> = T & Record<string, unknown>;

@Injectable()
export class PainelDrizzle extends ConsultaDoPainel {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async consolidar(filtros: FiltrosDaFila, abertas: FiltrosDaFila, hoje: string): Promise<DadosDoPainel> {
    const db = this.ctx.db;
    const ca = condicoes(abertas, hoje);
    const base = sql`${FROM_BASE} ${onde(...ca)}`;

    const [indicadores] = (
      await db.execute<Linha<IndicadoresDaFila>>(sql`
        SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE pr.tipo = 'CIRURGIA')::int AS cirurgias,
          COUNT(*) FILTER (WHERE g.prioridade IS NULL)::int AS "semClassificacao",
          COALESCE(ROUND(AVG(${hoje}::date - g.data_entrada)), 0)::int AS "esperaMedia",
          COALESCE(SUM(pr.valor), 0)::float AS custo
        ${base}`)
    ).rows;
    const porProcedimento = (
      await db.execute<Linha<ContagemPorProcedimento>>(sql`
        SELECT pr.id, pr.nome, pr.tipo, COUNT(*)::int AS qtd ${base} GROUP BY pr.id ORDER BY qtd DESC, pr.nome, pr.id`)
    ).rows;
    const porTipo = (await db.execute<{ tipo: string; qtd: number }>(sql`SELECT pr.tipo, COUNT(*)::int AS qtd ${base} GROUP BY pr.tipo`)).rows;
    const porStatus = (
      await db.execute<{ status: string; qtd: number }>(sql`SELECT g.status, COUNT(*)::int AS qtd ${base} GROUP BY g.status ORDER BY qtd DESC, g.status`)
    ).rows;
    const porRegiao = (
      await db.execute<{ regiao: string; qtd: number }>(sql`
        SELECT COALESCE(rg.nome, 'Sem região') AS regiao, COUNT(*)::int AS qtd ${base} GROUP BY 1 ORDER BY qtd DESC, 1`)
    ).rows;
    const topCid = (
      await db.execute<{ codigo: string; nome: string | null; qtd: number }>(sql`
        SELECT g.cid AS codigo, c.nome, COUNT(*)::int AS qtd
        ${FROM_BASE} LEFT JOIN cid c ON c.codigo = g.cid
        ${onde(...ca, sql`g.cid IS NOT NULL`)}
        GROUP BY g.cid, c.nome ORDER BY qtd DESC, g.cid LIMIT 10`)
    ).rows;
    const serie = await this.serie(filtros, hoje);
    return { indicadores, porProcedimento, porTipo, porStatus, porRegiao, topCid, serie };
  }

  /** 12 meses até o mês de hoje: entradas (pela data de entrada) e saídas (guias que foram agendadas/encerradas no mês). */
  private async serie(filtros: FiltrosDaFila, hoje: string): Promise<MesDaSerie[]> {
    const cf = condicoes(filtros, hoje);
    const r = await this.ctx.db.execute<Linha<MesDaSerie>>(sql`
      WITH meses AS (
        SELECT generate_series(date_trunc('month', ${hoje}::timestamp) - interval '11 months', date_trunc('month', ${hoje}::timestamp), interval '1 month')::date AS mes
      ), entradas AS (
        SELECT date_trunc('month', g.data_entrada::timestamp)::date AS mes, COUNT(*)::int AS qtd
        ${FROM_BASE} ${onde(...cf, sql`g.data_entrada >= (SELECT min(mes) FROM meses)`)}
        GROUP BY 1
      ), saidas AS (
        SELECT date_trunc('month', h.data AT TIME ZONE ${FUSO})::date AS mes, COUNT(DISTINCT h.guia_id)::int AS qtd
        FROM guia_historico h JOIN guia g ON g.id::text = h.guia_id ${JUNCOES}
        ${onde(...cf, sql`h.status IN ${emLista(STATUS_DE_SAIDA)}`, sql`h.data >= (SELECT min(mes) FROM meses)::timestamp AT TIME ZONE ${FUSO}`)}
        GROUP BY 1
      )
      SELECT to_char(m.mes, 'YYYY-MM') AS mes, COALESCE(e.qtd, 0)::int AS entradas, COALESCE(s.qtd, 0)::int AS saidas
      FROM meses m LEFT JOIN entradas e ON e.mes = m.mes LEFT JOIN saidas s ON s.mes = m.mes
      ORDER BY m.mes`);
    return r.rows;
  }
}
