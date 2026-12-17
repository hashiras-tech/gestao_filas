import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { parametro, procedimento, sigtap } from '../../../../shared/infrastructure/database/schema';
import { RepositorioDeSincronizacao } from '../../application/portas/repositorios';
import { ProcedimentoOficial } from '../../domain/procedimento-oficial';
import { ResumoDaSincronizacao } from '../../domain/sincronizacao';

const CHAVE = 'sigtap_ultima_sync';

@Injectable()
export class SincronizacaoDrizzle extends RepositorioDeSincronizacao {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  proximos(limite: number) {
    return this.ctx.db
      .select({ id: procedimento.id, nome: procedimento.nome, sigtapCodigo: procedimento.sigtapCodigo })
      .from(procedimento)
      .orderBy(sql`${procedimento.sigtapSyncEm} ASC NULLS FIRST`, procedimento.id)
      .limit(limite);
  }

  async gravarOficial(of: ProcedimentoOficial) {
    await this.ctx.db
      .update(sigtap)
      .set({
        nome: of.nome,
        valor: of.valor,
        valorAmbulatorial: of.valorAmbulatorial,
        valorHospitalar: of.valorHospitalar,
        instrumentos: of.instrumentos,
      })
      .where(eq(sigtap.codigo, of.codigo));
  }

  async marcarConferido(id: number, valor: number, em: Date) {
    await this.ctx.db.update(procedimento).set({ valor, sigtapSyncEm: em, sigtapStatus: 'OK' }).where(eq(procedimento.id, id));
  }

  async marcarNaoEncontrado(id: number, em: Date) {
    await this.ctx.db.update(procedimento).set({ sigtapSyncEm: em, sigtapStatus: 'NAO_ENCONTRADO' }).where(eq(procedimento.id, id));
  }

  async gravarResumo(r: ResumoDaSincronizacao) {
    const valor = JSON.stringify(r);
    await this.ctx.db.insert(parametro).values({ chave: CHAVE, valor }).onConflictDoUpdate({ target: parametro.chave, set: { valor } });
  }

  async ultimoResumo() {
    const [r] = await this.ctx.db.select({ valor: parametro.valor }).from(parametro).where(eq(parametro.chave, CHAVE));
    if (!r) return {};
    try {
      const v: unknown = JSON.parse(r.valor);
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as ResumoDaSincronizacao) : {};
    } catch {
      return {};
    }
  }
}
