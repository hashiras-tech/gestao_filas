import { Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, SQL, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { anexo, extratorEstado, guia, guiaRascunho, usuario } from '../../../../shared/infrastructure/database/schema';
import {
  ConsultaDeRascunhos, DetalheDoRascunho, EstadoDoExtrator, FiltroDeRascunhos, RascunhoParaInserir, RepositorioDeRascunhos,
  ResumoDoRascunho,
} from '../../application/portas/rascunhos';
import { Rascunho, StatusRascunho } from '../../domain/rascunho';

const LIMITE_LISTA = 500;

@Injectable()
export class RascunhosDrizzle extends RepositorioDeRascunhos {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async inserir(r: RascunhoParaInserir) {
    const [x] = await this.ctx.db
      .insert(guiaRascunho)
      .values(r)
      .returning({ id: guiaRascunho.id, loteId: guiaRascunho.loteId, status: guiaRascunho.status });
    return { ...x, status: x.status as StatusRascunho };
  }

  async travar(id: string): Promise<Rascunho | null> {
    const [r] = await this.ctx.db
      .select({
        id: guiaRascunho.id,
        status: guiaRascunho.status,
        anexoId: guiaRascunho.anexoId,
        caixa: guiaRascunho.caixa,
        nomeArquivo: guiaRascunho.nomeArquivo,
      })
      .from(guiaRascunho)
      .where(eq(guiaRascunho.id, id))
      .for('update');
    return r ? new Rascunho(r.id, r.status as StatusRascunho, r.anexoId, r.caixa, r.nomeArquivo) : null;
  }

  async salvar(r: Rascunho): Promise<void> {
    const m = r.mudanca;
    if (!m) return;
    const onde = eq(guiaRascunho.id, r.id);
    switch (m.tipo) {
      case 'CONFIRMAR':
        await this.ctx.db
          .update(guiaRascunho)
          .set({ status: r.status, guiaId: m.guiaId, confirmadoPor: m.confirmadoPor, confirmadoEm: sql`now()`, dadosConfirmados: m.dadosConfirmados })
          .where(onde);
        return;
      case 'DESCARTAR':
        await this.ctx.db
          .update(guiaRascunho)
          .set({ status: r.status, erro: sql`COALESCE(${m.motivo}::text, ${guiaRascunho.erro})` })
          .where(onde);
        return;
      case 'RELER':
        await this.ctx.db
          .update(guiaRascunho)
          .set({ status: r.status, tentativas: 0, erro: null, iniciadoEm: null, processadoEm: null })
          .where(onde);
        return;
    }
  }
}

/** Colunas da lista (mesmos aliases do Worker). */
const resumo = {
  id: guiaRascunho.id,
  loteId: guiaRascunho.loteId,
  nomeArquivo: guiaRascunho.nomeArquivo,
  caixa: guiaRascunho.caixa,
  status: guiaRascunho.status,
  tentativas: guiaRascunho.tentativas,
  erro: guiaRascunho.erro,
  modelo: guiaRascunho.modelo,
  criadoEm: guiaRascunho.criadoEm,
  processadoEm: guiaRascunho.processadoEm,
  guiaId: guiaRascunho.guiaId,
  guiaNumero: guia.numero,
  criadoPor: usuario.nome,
  pacienteNome: sql<string | null>`${guiaRascunho.dados}->'campos'->'nome'->>'valor'`,
};

@Injectable()
export class ConsultaDeRascunhosDrizzle extends ConsultaDeRascunhos {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async listar(f: FiltroDeRascunhos): Promise<ResumoDoRascunho[]> {
    const onde: SQL[] = [];
    if (f.loteId) onde.push(eq(guiaRascunho.loteId, f.loteId));
    if (f.status.length) onde.push(inArray(guiaRascunho.status, f.status));
    return this.ctx.db
      .select(resumo)
      .from(guiaRascunho)
      .leftJoin(usuario, eq(usuario.id, guiaRascunho.criadoPor))
      .leftJoin(guia, eq(guia.id, guiaRascunho.guiaId))
      .where(onde.length ? and(...onde) : undefined)
      .orderBy(asc(guiaRascunho.criadoEm))
      .limit(LIMITE_LISTA);
  }

  async obter(id: string): Promise<DetalheDoRascunho | null> {
    const [r] = await this.ctx.db
      .select({
        ...resumo,
        dados: guiaRascunho.dados,
        anexoId: guiaRascunho.anexoId,
        mime: anexo.mime,
        naFrente: sql<number>`(SELECT count(*)::int FROM guia_rascunho p
          WHERE p.status = 'PENDENTE' AND p.criado_em < ${guiaRascunho.criadoEm})`.mapWith(Number),
      })
      .from(guiaRascunho)
      .leftJoin(usuario, eq(usuario.id, guiaRascunho.criadoPor))
      .leftJoin(guia, eq(guia.id, guiaRascunho.guiaId))
      .innerJoin(anexo, eq(anexo.id, guiaRascunho.anexoId))
      .where(eq(guiaRascunho.id, id));
    return r ?? null;
  }

  async estadoDoExtrator(onlineSeg: number): Promise<EstadoDoExtrator | null> {
    // Compara com now() do banco: o batimento é gravado pelo extrator com o relógio do banco.
    const [e] = await this.ctx.db
      .select({
        vistoEm: extratorEstado.vistoEm,
        modelo: extratorEstado.modelo,
        online: sql<boolean>`COALESCE(${extratorEstado.vistoEm} > now() - make_interval(secs => ${onlineSeg}), false)`,
        pendentes: sql<number>`(SELECT count(*)::int FROM guia_rascunho WHERE status = 'PENDENTE')`.mapWith(Number),
        lendo: sql<number>`(SELECT count(*)::int FROM guia_rascunho WHERE status = 'PROCESSANDO')`.mapWith(Number),
        aRevisar: sql<number>`(SELECT count(*)::int FROM guia_rascunho WHERE status IN ('EXTRAIDO','FALHA'))`.mapWith(Number),
      })
      .from(extratorEstado)
      .where(eq(extratorEstado.id, 1));
    return e ?? null;
  }
}
