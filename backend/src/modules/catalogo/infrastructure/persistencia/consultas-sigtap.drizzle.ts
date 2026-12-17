import { termoDaBuscaSigtap } from '../../domain/busca-sigtap';
import { Injectable } from '@nestjs/common';
import { eq, notInArray, SQL, sql } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { sigtap, sigtapGrupo } from '../../../../shared/infrastructure/database/schema';
import {
  CidEncontrado, ConsultasDoSigtap, FiltroSigtap, GrupoSigtap, ItemSigtap,
} from '../../application/portas/repositorios';
import { SigtapLocal } from '../../domain/conferencia';
import { SUBGRUPO_LABORATORIO } from '../../domain/procedimento';

/** Curingas do LIKE digitados pelo usuário viram literais. */
const literalLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Grupos fora do escopo da regulação (01 promoção/prevenção, 08 ações complementares). */
const GRUPOS_OCULTOS = ['01', '08'];

@Injectable()
export class ConsultasDoSigtapDrizzle extends ConsultasDoSigtap {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  private async linhas<T>(q: SQL): Promise<T[]> {
    return (await this.ctx.db.execute(q)).rows as T[];
  }

  buscar(f: FiltroSigtap): Promise<ItemSigtap[]> {
    const cond: SQL[] = [sql`s.subgrupo <> ${SUBGRUPO_LABORATORIO}`];
    const termo = termoDaBuscaSigtap(f.texto);
    if (termo) {
      cond.push(
        'codigo' in termo
          ? sql`s.codigo LIKE ${termo.codigo}::text || '%'`
          : sql`unaccent(s.nome) ILIKE '%' || unaccent(${literalLike(termo.nome)}::text) || '%'`,
      );
    }
    if (f.grupo) cond.push(sql`s.grupo = ${f.grupo}`);
    if (f.instrumento) cond.push(sql`${f.instrumento}::text = ANY(s.instrumentos)`);
    return this.linhas<ItemSigtap>(sql`
      SELECT s.codigo, s.nome, s.valor::float AS valor, s.valor_ambulatorial::float AS "valorAmbulatorial",
        s.valor_hospitalar::float AS "valorHospitalar", s.instrumentos, s.competencia,
        g.nome AS grupo, sg.nome AS subgrupo,
        EXISTS (SELECT 1 FROM procedimento pr WHERE pr.sigtap_codigo = s.codigo) AS "noCatalogo"
      FROM sigtap s
      LEFT JOIN sigtap_grupo g ON g.codigo = s.grupo
      LEFT JOIN sigtap_subgrupo sg ON sg.codigo = s.subgrupo
      WHERE ${sql.join(cond, sql` AND `)}
      ORDER BY s.nome
      LIMIT 100`);
  }

  grupos(): Promise<GrupoSigtap[]> {
    return this.ctx.db
      .select({ codigo: sigtapGrupo.codigo, nome: sigtapGrupo.nome })
      .from(sigtapGrupo)
      .where(notInArray(sigtapGrupo.codigo, GRUPOS_OCULTOS))
      .orderBy(sigtapGrupo.codigo);
  }

  cids(texto: string, procedimentoId: number | null): Promise<CidEncontrado[]> {
    return this.linhas<CidEncontrado>(sql`
      SELECT c.codigo, c.nome, (sc.cid IS NOT NULL) AS compativel
      FROM cid c
      LEFT JOIN procedimento pr ON pr.id = ${procedimentoId}::int
      LEFT JOIN sigtap_cid sc ON sc.procedimento = pr.sigtap_codigo AND sc.cid = c.codigo
      WHERE ${texto}::text = ''
         OR c.codigo LIKE upper(regexp_replace(${texto}::text, '[^A-Za-z0-9]', '', 'g')) || '%'
         OR unaccent(c.nome) ILIKE '%' || unaccent(${literalLike(texto)}::text) || '%'
      ORDER BY (sc.cid IS NULL), c.codigo
      LIMIT 30`);
  }

  async local(codigo: string): Promise<SigtapLocal | null> {
    const [r] = await this.ctx.db
      .select({
        codigo: sigtap.codigo,
        nome: sigtap.nome,
        valor: sigtap.valor,
        valorAmbulatorial: sigtap.valorAmbulatorial,
        valorHospitalar: sigtap.valorHospitalar,
        instrumentos: sigtap.instrumentos,
        competencia: sigtap.competencia,
      })
      .from(sigtap)
      .where(eq(sigtap.codigo, codigo));
    return r ?? null;
  }
}
