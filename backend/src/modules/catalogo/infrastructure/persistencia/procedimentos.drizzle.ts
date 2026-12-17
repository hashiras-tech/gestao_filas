import { Injectable } from '@nestjs/common';
import { and, eq, ne, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { especialidade, procedimento, sigtap } from '../../../../shared/infrastructure/database/schema';
import {
  AlteracaoDoProcedimento, NovoProcedimento, ProcedimentoDoCatalogo, RepositorioDeProcedimentos,
} from '../../application/portas/repositorios';
import { SUBGRUPO_LABORATORIO } from '../../domain/procedimento';

@Injectable()
export class ProcedimentosDrizzle extends RepositorioDeProcedimentos {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async sigtapParaCatalogo(codigo: string) {
    const [r] = await this.ctx.db
      .select({ codigo: sigtap.codigo, nome: sigtap.nome, valor: sigtap.valor })
      .from(sigtap)
      .where(and(eq(sigtap.codigo, codigo), ne(sigtap.subgrupo, SUBGRUPO_LABORATORIO)));
    return r ?? null;
  }

  async valorOficial(codigo: string) {
    const [r] = await this.ctx.db.select({ valor: sigtap.valor }).from(sigtap).where(eq(sigtap.codigo, codigo));
    return r?.valor ?? null;
  }

  async especialidadeExiste(id: number) {
    const [r] = await this.ctx.db.select({ um: sql<number>`1` }).from(especialidade).where(eq(especialidade.id, id)).limit(1);
    return !!r;
  }

  async inserir(p: NovoProcedimento): Promise<ProcedimentoDoCatalogo> {
    const [r] = await this.ctx.db.insert(procedimento).values(p).returning();
    return r;
  }

  async obterParaAlterar(id: number): Promise<ProcedimentoDoCatalogo | null> {
    const [r] = await this.ctx.db.select().from(procedimento).where(eq(procedimento.id, id)).for('update');
    return r ?? null;
  }

  async alterar(id: number, a: AlteracaoDoProcedimento): Promise<ProcedimentoDoCatalogo> {
    const [r] = await this.ctx.db.update(procedimento).set(a).where(eq(procedimento.id, id)).returning();
    return r;
  }

  async total() {
    return this.ctx.db.$count(procedimento);
  }
}
