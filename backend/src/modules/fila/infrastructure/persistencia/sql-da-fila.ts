import { SQL, sql } from 'drizzle-orm';
import { CriteriosDaFila, FiltrosDaFila } from '../../domain/filtros-da-fila';
import { OrdemDaFila } from '../../domain/paginacao';
import { STATUS_ABERTOS } from '../../domain/situacao';

/**
 * Fragmentos SQL do lado de leitura da fila. Toda entrada do usuário entra como parâmetro ($n);
 * os fragmentos fixos (junções, ordens) são constantes deste arquivo.
 */

/** Fuso das datas civis (status_em e histórico são timestamptz). */
export const FUSO = sql`'America/Sao_Paulo'`;

/** Lista de valores como parâmetros: ($1, $2, ...). */
export const emLista = (valores: readonly (string | number)[]): SQL => sql`(${sql.join(valores.map((v) => sql`${v}`), sql`, `)})`;

export const ABERTOS = emLista(STATUS_ABERTOS);

/** Junções a partir de `guia g` (aliases usados pelos filtros). */
export const JUNCOES = sql`
  JOIN paciente p ON p.id = g.paciente_id
  JOIN procedimento pr ON pr.id = g.procedimento_id
  JOIN unidade_saude u ON u.id = g.unidade_id
  LEFT JOIN regiao_sanitaria rg ON rg.id = u.regiao_id
  LEFT JOIN prestador pt ON pt.id = g.prestador_id
  LEFT JOIN sigtap s ON s.codigo = pr.sigtap_codigo`;

export const FROM_BASE = sql`FROM guia g ${JUNCOES}`;

/**
 * Posição de cada guia aberta na fila do seu procedimento: risco primeiro (sem classificação por último),
 * depois a 1ª data de entrada, o cadastro e o número. `restricao` limita os procedimentos calculados (desempenho):
 * a posição é por procedimento, então restringir procedimentos não muda o resultado.
 */
export const cteFila = (restricao?: SQL) => sql`fila AS (
  SELECT id,
    ROW_NUMBER() OVER (PARTITION BY procedimento_id ORDER BY prioridade NULLS LAST, data_entrada, criado_em, numero) AS posicao,
    COUNT(*) OVER (PARTITION BY procedimento_id) AS total_fila
  FROM guia WHERE status IN ${ABERTOS}${restricao ? sql` AND procedimento_id ${restricao}` : sql``})`;

/** Campos do resumo (aliases = contrato JSON). Exige `fila f` e FROM_BASE. */
export const selectResumo = (hoje: string) => sql`
  g.id, g.numero, p.id AS "pacienteId", p.nome AS "pacienteNome", p.cpf, to_char(p.nascimento, 'YYYY-MM-DD') AS nascimento,
  pr.nome AS procedimento, pr.tipo, pr.sigtap_codigo AS "sigtapCodigo", u.nome AS unidade, rg.nome AS regiao,
  pt.nome AS prestador, g.prioridade, g.status, g.cid, g.origem, g.regulador, (g.duplicada_de IS NOT NULL) AS duplicada,
  to_char(g.data_entrada, 'YYYY-MM-DD') AS "dataEntrada", (${hoje}::date - g.data_entrada) AS dias,
  (${hoje}::date - (g.status_em AT TIME ZONE ${FUSO})::date) AS "diasSituacao",
  f.posicao::int AS posicao, f.total_fila::int AS "totalFila", g.caixa`;

/** Condições dos filtros (mesma semântica do `where()` do sistema antigo). */
export function condicoes(f: FiltrosDaFila, hoje: string): SQL[] {
  const c: Readonly<CriteriosDaFila> = f.criterios;
  const w: SQL[] = [];
  if (c.q !== undefined) {
    const partes = [sql`unaccent(lower(p.nome)) LIKE '%' || unaccent(lower(${c.q})) || '%'`, sql`g.numero ILIKE '%' || ${c.q} || '%'`];
    if (c.digitos) partes.push(sql`p.cpf LIKE ${c.digitos} || '%'`, sql`p.cns LIKE ${c.digitos} || '%'`);
    w.push(sql`(${sql.join(partes, sql` OR `)})`);
  }
  if (c.procedimentoId !== undefined) w.push(sql`g.procedimento_id = ${c.procedimentoId}`);
  if (c.especialidadeId !== undefined) w.push(sql`pr.especialidade_id = ${c.especialidadeId}`);
  if (c.tipo !== undefined) w.push(sql`pr.tipo = ${c.tipo}`);
  if (c.unidadeId !== undefined) w.push(sql`g.unidade_id = ${c.unidadeId}`);
  if (c.regiaoId !== undefined) w.push(sql`u.regiao_id = ${c.regiaoId}`);
  if (c.prestadorId !== undefined) w.push(sql`g.prestador_id = ${c.prestadorId}`);
  if (c.prioridade === 'sem') w.push(sql`g.prioridade IS NULL`);
  else if (c.prioridade !== undefined) w.push(sql`g.prioridade = ${c.prioridade}`);
  if (c.cid !== undefined) w.push(sql`g.cid LIKE ${c.cid} || '%'`);
  if (c.instrumento !== undefined) w.push(sql`${c.instrumento}::text = ANY(s.instrumentos)`);
  if (c.origem !== undefined) w.push(sql`g.origem = ${c.origem}`);
  if (c.status !== undefined) w.push(sql`g.status IN ${emLista(c.status)}`);
  if (c.dias !== undefined) w.push(sql`g.data_entrada >= ${hoje}::date - ${c.dias}::int`);
  if (c.de !== undefined) w.push(sql`g.data_entrada >= ${c.de}::date`);
  if (c.ate !== undefined) w.push(sql`g.data_entrada <= ${c.ate}::date`);
  if (c.caixa !== undefined) w.push(sql`g.caixa ILIKE '%' || ${c.caixa} || '%'`);
  if (c.idadeMin !== undefined) w.push(sql`date_part('year', age(${hoje}::date, p.nascimento)) >= ${c.idadeMin}`);
  if (c.idadeMax !== undefined) w.push(sql`date_part('year', age(${hoje}::date, p.nascimento)) <= ${c.idadeMax}`);
  if (c.esperaMin !== undefined) w.push(sql`(${hoje}::date - g.data_entrada) >= ${c.esperaMin}::int`);
  return w;
}

/** WHERE com as condições (e extras); vazio se não houver nenhuma. */
export const onde = (...conds: SQL[]): SQL => (conds.length ? sql`WHERE ${sql.join(conds, sql` AND `)}` : sql``);

/** ORDER BY por lista fechada: a ordem pedida pelo usuário só escolhe uma destas constantes. */
export const ORDENS: Readonly<Record<OrdemDaFila, SQL>> = {
  recentes: sql`g.criado_em DESC, g.id`,
  situacao: sql`g.status_em, g.data_entrada, g.id`,
  fila: sql`pr.nome, pr.id, (g.status NOT IN ${ABERTOS}), f.posicao NULLS LAST, g.data_entrada, g.id`,
};
