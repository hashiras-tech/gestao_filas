import { Injectable } from '@nestjs/common';
import { LeitorDeParametros } from '../../application/portas/parametros';
import { ContextoTransacional } from '../database/contexto-transacional';
import { parametro } from '../database/schema';

@Injectable()
export class ParametrosDrizzle extends LeitorDeParametros {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }
  async todos(): Promise<Record<string, string>> {
    const rows = await this.ctx.db.select().from(parametro);
    return Object.fromEntries(rows.map((r) => [r.chave, r.valor]));
  }
}
