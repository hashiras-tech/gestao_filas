import { Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { cid, paciente, procedimento } from '../../../../shared/infrastructure/database/schema';
import { CadastrosParaConferencia } from '../../application/portas/leituras';
import { Encontrado } from '../../domain/normalizacao';

/** Mesmas consultas do legado (api/src/core/ia.ts), parametrizadas. */
@Injectable()
export class CadastrosParaConferenciaDrizzle extends CadastrosParaConferencia {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async pacientePorCpf(cpf: string): Promise<Encontrado<string> | null> {
    const [r] = await this.ctx.db.select({ id: paciente.id, nome: paciente.nome }).from(paciente).where(eq(paciente.cpf, cpf));
    return r ?? null;
  }

  async pacientePorCns(cns: string): Promise<Encontrado<string> | null> {
    const [r] = await this.ctx.db.select({ id: paciente.id, nome: paciente.nome }).from(paciente).where(eq(paciente.cns, cns));
    return r ?? null;
  }

  async cid(codigo: string): Promise<{ codigo: string; nome: string } | null> {
    const [r] = await this.ctx.db.select({ codigo: cid.codigo, nome: cid.nome }).from(cid).where(eq(cid.codigo, codigo));
    return r ?? null;
  }

  async procedimentoPorCodigo(codigo: string): Promise<Encontrado<number> | null> {
    const [r] = await this.ctx.db
      .select({ id: procedimento.id, nome: procedimento.nome })
      .from(procedimento)
      .where(eq(procedimento.sigtapCodigo, codigo))
      .orderBy(procedimento.id)
      .limit(1);
    return r ?? null;
  }

  async procedimentoPorNome(nome: string): Promise<Encontrado<number> | null> {
    // Colunas qualificadas à mão (ver "Armadilha do Drizzle" no README). Curingas de LIKE no texto lido viram literais.
    const r = await this.ctx.db.execute<{ id: number; nome: string }>(sql`
      SELECT pr.id, pr.nome FROM procedimento pr LEFT JOIN sigtap s ON s.codigo = pr.sigtap_codigo
      WHERE unaccent(pr.nome) ILIKE '%' || unaccent(${semCuringas(nome)}) || '%'
         OR unaccent(${nome}) ILIKE '%' || unaccent(pr.nome) || '%'
         OR unaccent(s.nome) ILIKE '%' || unaccent(${semCuringas(nome)}) || '%'
      ORDER BY length(pr.nome), pr.id LIMIT 1`);
    return r.rows[0] ?? null;
  }

  async unidadePorNome(nome: string): Promise<Encontrado<number> | null> {
    const r = await this.ctx.db.execute<{ id: number; nome: string }>(sql`
      SELECT u.id, u.nome FROM unidade_saude u
      WHERE unaccent(u.nome) ILIKE '%' || unaccent(${semCuringas(nome)}) || '%'
      ORDER BY length(u.nome), u.id LIMIT 1`);
    return r.rows[0] ?? null;
  }
}

/** `%` e `_` lidos da imagem não podem virar curinga (ex.: "%" casaria com qualquer procedimento). */
const semCuringas = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
