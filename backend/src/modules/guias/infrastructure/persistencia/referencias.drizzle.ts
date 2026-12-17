import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { cid, prestador, procedimento, unidadeSaude } from '../../../../shared/infrastructure/database/schema';
import { ReferenciasDaGuia } from '../../application/portas/repositorios';

@Injectable()
export class ReferenciasDrizzle extends ReferenciasDaGuia {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  private async existe(tabela: PgTable, coluna: PgColumn, valor: string | number) {
    const [r] = await this.ctx.db.select({ um: sql<number>`1` }).from(tabela).where(eq(coluna, valor)).limit(1);
    return !!r;
  }

  unidadeExiste(id: number) {
    return this.existe(unidadeSaude, unidadeSaude.id, id);
  }
  procedimentoExiste(id: number) {
    return this.existe(procedimento, procedimento.id, id);
  }
  prestadorExiste(id: number) {
    return this.existe(prestador, prestador.id, id);
  }
  cidExiste(codigo: string) {
    return this.existe(cid, cid.codigo, codigo);
  }
}
