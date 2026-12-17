import { Injectable } from '@nestjs/common';
import { and, desc, eq, gte, ilike, lt, or, SQL, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { auditoria } from '../../../../shared/infrastructure/database/schema';
import { ConsultaDeAuditoria, RegistroConsultado } from '../../application/portas/consulta-de-auditoria';
import { FiltroDeAuditoria } from '../../domain/filtro-de-auditoria';

/** As datas do filtro são do calendário local (o banco/servidor roda em UTC). */
const FUSO = 'America/Sao_Paulo';

@Injectable()
export class ConsultaDeAuditoriaDrizzle extends ConsultaDeAuditoria {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async consultar(f: FiltroDeAuditoria): Promise<{ items: RegistroConsultado[]; total: number }> {
    const c: SQL[] = [];
    if (f.usuarioId) c.push(eq(auditoria.usuarioId, f.usuarioId));
    if (f.acao) c.push(eq(auditoria.acao, f.acao));
    if (f.entidade) c.push(eq(auditoria.entidade, f.entidade));
    if (f.entidadeId) c.push(eq(auditoria.entidadeId, f.entidadeId));
    // Limites como instantes (sem função na coluna): o índice por `em` continua valendo. `ate` inclusivo = antes do dia seguinte.
    if (f.de) c.push(gte(auditoria.em, sql`(${f.de}::date)::timestamp AT TIME ZONE ${FUSO}`));
    if (f.ate) c.push(lt(auditoria.em, sql`(${f.ate}::date + 1)::timestamp AT TIME ZONE ${FUSO}`));
    if (f.q) c.push(or(ilike(auditoria.resumo, `%${f.q}%`), ilike(auditoria.usuarioNome, `%${f.q}%`))!);
    const onde = c.length ? and(...c) : undefined;

    const [{ total }] = await this.ctx.db.select({ total: sql<number>`count(*)::int` }).from(auditoria).where(onde);
    const items = await this.ctx.db
      .select({
        id: auditoria.id,
        em: auditoria.em,
        usuarioId: auditoria.usuarioId,
        usuarioNome: auditoria.usuarioNome,
        acao: auditoria.acao,
        entidade: auditoria.entidade,
        entidadeId: auditoria.entidadeId,
        resumo: auditoria.resumo,
        antes: auditoria.antes,
        depois: auditoria.depois,
        ip: auditoria.ip,
      })
      .from(auditoria)
      .where(onde)
      .orderBy(desc(auditoria.em), desc(auditoria.id))
      .limit(f.size)
      .offset(f.deslocamento);
    return { items, total };
  }
}
