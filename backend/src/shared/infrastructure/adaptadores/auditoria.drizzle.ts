import { Injectable } from '@nestjs/common';
import { Auditoria, RegistroDeAuditoria, semCamposSensiveis } from '../../application/portas/auditoria';
import { ContextoTransacional } from '../database/contexto-transacional';
import { auditoria } from '../database/schema';

/** Grava na transação corrente: se a operação for desfeita, o registro também é (nada de trilha "fantasma"). */
@Injectable()
export class AuditoriaDrizzle extends Auditoria {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async registrar(r: RegistroDeAuditoria): Promise<void> {
    await this.ctx.db.insert(auditoria).values({
      usuarioId: r.ator?.id ?? null,
      usuarioNome: r.ator?.nome ?? null,
      acao: r.acao,
      entidade: r.entidade,
      entidadeId: r.entidadeId === null ? null : String(r.entidadeId),
      resumo: r.resumo,
      antes: r.antes === undefined ? null : semCamposSensiveis(r.antes),
      depois: r.depois === undefined ? null : semCamposSensiveis(r.depois),
      ip: r.ator?.ip ?? null,
    });
  }
}
