import { Injectable } from '@nestjs/common';
import { asc, desc, eq, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { anexo, guiaAnexo, guiaHistorico, guiaLink, paciente } from '../../../../shared/infrastructure/database/schema';
import {
  ConsultaDaFila, ConsultaDePacientes, DadosDoPaciente, DetalheDaGuia, ResumoDaGuia,
} from '../../application/portas/consultas';
import { FiltrosDaFila } from '../../domain/filtros-da-fila';
import { PaginacaoDaFila } from '../../domain/paginacao';
import { ABERTOS, condicoes, cteFila, FROM_BASE, onde, ORDENS, selectResumo } from './sql-da-fila';

type Linha<T> = T & Record<string, unknown>;

@Injectable()
export class FilaDrizzle extends ConsultaDaFila {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async listar(f: FiltrosDaFila, p: PaginacaoDaFila, hoje: string) {
    const conds = condicoes(f, hoje);
    const proc = f.criterios.procedimentoId;
    const r = await this.ctx.db.execute<Linha<ResumoDaGuia & { _total: number }>>(sql`
      WITH ${cteFila(proc !== undefined ? sql`= ${proc}` : undefined)}
      SELECT ${selectResumo(hoje)}, COUNT(*) OVER()::int AS _total
      ${FROM_BASE} LEFT JOIN fila f ON f.id = g.id
      ${onde(...conds)}
      ORDER BY ${ORDENS[p.ordem]}
      LIMIT ${p.tamanho} OFFSET ${p.deslocamento}`);
    let total = r.rows[0]?._total ?? 0;
    if (!r.rows.length && p.deslocamento > 0) {
      // Página além do fim: o COUNT(*) OVER() não tem linha onde aparecer.
      const c = await this.ctx.db.execute<{ total: number }>(sql`SELECT COUNT(*)::int AS total ${FROM_BASE} ${onde(...conds)}`);
      total = c.rows[0].total;
    }
    const itens = r.rows.map(({ _total, ...g }) => g as ResumoDaGuia);
    return { itens, total };
  }

  async doPaciente(pacienteId: string, f: FiltrosDaFila, hoje: string) {
    const r = await this.ctx.db.execute<Linha<ResumoDaGuia>>(sql`
      WITH ${cteFila(sql`IN (SELECT procedimento_id FROM guia WHERE paciente_id = ${pacienteId})`)}
      SELECT ${selectResumo(hoje)}
      ${FROM_BASE} LEFT JOIN fila f ON f.id = g.id
      ${onde(...condicoes(f, hoje), sql`p.id = ${pacienteId}`)}
      ORDER BY (g.status NOT IN ${ABERTOS}), g.data_entrada DESC, g.id`);
    return r.rows;
  }

  async detalhe(guiaId: string, f: FiltrosDaFila, hoje: string): Promise<DetalheDaGuia | null> {
    const r = await this.ctx.db.execute<Linha<Omit<DetalheDaGuia, 'historico' | 'links' | 'anexos' | 'reguladoEm'> & { reguladoEm: string | null }>>(sql`
      WITH ${cteFila(sql`= (SELECT procedimento_id FROM guia WHERE id = ${guiaId})`)}
      SELECT ${selectResumo(hoje)}, g.medico, g.anexo_url AS "anexoUrl", g.duplicada_de AS "duplicadaDe",
        to_char(g.data_solicitacao, 'YYYY-MM-DD') AS "dataSolicitacao", e.nome AS especialidade, c.nome AS "cidNome",
        to_char(g.regulado_em AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "reguladoEm", g.prestador_id AS "prestadorId"
      ${FROM_BASE} LEFT JOIN fila f ON f.id = g.id
        JOIN especialidade e ON e.id = pr.especialidade_id
        LEFT JOIN cid c ON c.codigo = g.cid
      ${onde(...condicoes(f, hoje), sql`g.id = ${guiaId}`)}`);
    const g = r.rows[0];
    if (!g) return null;
    const historico = await this.ctx.db
      .select({
        tipo: guiaHistorico.tipo,
        status: guiaHistorico.status,
        prioridade: guiaHistorico.prioridade,
        data: guiaHistorico.data,
        usuario: guiaHistorico.usuario,
        observacao: guiaHistorico.observacao,
        justificativa: guiaHistorico.justificativa,
      })
      .from(guiaHistorico)
      .where(eq(guiaHistorico.guiaId, guiaId))
      .orderBy(desc(guiaHistorico.data));
    const links = await this.ctx.db
      .select({ id: guiaLink.id, url: guiaLink.url, descricao: guiaLink.descricao, criadoEm: guiaLink.criadoEm })
      .from(guiaLink)
      .where(eq(guiaLink.guiaId, guiaId))
      .orderBy(asc(guiaLink.criadoEm), asc(guiaLink.id));
    const anexos = await this.ctx.db
      .select({
        id: guiaAnexo.id,
        anexoId: guiaAnexo.anexoId,
        descricao: guiaAnexo.descricao,
        origem: guiaAnexo.origem,
        usuario: guiaAnexo.usuario,
        criadoEm: guiaAnexo.criadoEm,
        mime: anexo.mime,
        tamanho: anexo.tamanho,
        nome: anexo.nome,
      })
      .from(guiaAnexo)
      .innerJoin(anexo, eq(anexo.id, guiaAnexo.anexoId))
      .where(eq(guiaAnexo.guiaId, guiaId))
      .orderBy(asc(guiaAnexo.criadoEm), asc(guiaAnexo.id));
    // SQL cru devolve timestamp como texto: converte para Date (sai em ISO no JSON, como antes).
    return { ...g, reguladoEm: g.reguladoEm ? new Date(g.reguladoEm) : null, historico, links, anexos };
  }
}

@Injectable()
export class PacientesDaFilaDrizzle extends ConsultaDePacientes {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  private readonly colunas = {
    id: paciente.id,
    nome: paciente.nome,
    cpf: paciente.cpf,
    cns: paciente.cns,
    nascimento: paciente.nascimento,
    telefone: paciente.telefone,
    nomeMae: paciente.nomeMae,
  };

  async porId(id: string): Promise<DadosDoPaciente | null> {
    const [p] = await this.ctx.db.select(this.colunas).from(paciente).where(eq(paciente.id, id));
    return p ?? null;
  }

  async porDocumento(campo: 'cpf' | 'cns', valor: string): Promise<DadosDoPaciente | null> {
    const [p] = await this.ctx.db
      .select(this.colunas)
      .from(paciente)
      .where(eq(campo === 'cns' ? paciente.cns : paciente.cpf, valor))
      .limit(1);
    return p ?? null;
  }
}
