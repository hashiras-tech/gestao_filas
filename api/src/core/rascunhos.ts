import { auditar, Db, exigir, HttpErr, Row, Usuario } from './db';
import { Anexo, criarGuia, urlAssinada } from './regras';
import { gravarArquivo, MIMES_IMAGEM } from './captura';

/**
 * Guias lidas por IA (Gemma local na DGX Spark, serviço extrator/) com revisão humana obrigatória.
 * O Worker só grava o arquivo como rascunho PENDENTE; o extrator busca a fila e preenche `dados`.
 * A guia só entra na fila quando um digitador confere e confirma (criarGuia com rascunhoId).
 */

export const STATUS_RASCUNHO = ['PENDENTE', 'PROCESSANDO', 'EXTRAIDO', 'FALHA', 'CONFIRMADO', 'DESCARTADO'] as const;
const EM_ABERTO = `('PENDENTE','PROCESSANDO','EXTRAIDO','FALHA')`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown, msg = 'Rascunho não encontrado') => {
  const s = String(v ?? '');
  if (!UUID.test(s)) throw new HttpErr(404, msg);
  return s;
};
/** Extrator sem batimento há mais que isso = offline. */
const ONLINE_SEG = 90;

const COLS = `r.id, r.lote_id AS "loteId", r.nome_arquivo AS "nomeArquivo", r.caixa, r.status, r.tentativas, r.erro, r.modelo,
  r.criado_em AS "criadoEm", r.processado_em AS "processadoEm", r.guia_id AS "guiaId", g.numero AS "guiaNumero",
  uc.nome AS "criadoPor", r.dados->'campos'->'nome'->>'valor' AS "pacienteNome"`;
const FROM = `FROM guia_rascunho r LEFT JOIN usuario uc ON uc.id = r.criado_por LEFT JOIN guia g ON g.id = r.guia_id`;

/** Recebe uma foto/PDF e põe na fila de leitura. */
export async function enviarParaExtracao(db: Db, u: Usuario, anexo: Anexo, b: { nomeArquivo?: string; loteId?: string; caixa?: string }) {
  exigir(u, 'guia.cadastrar');
  if (!MIMES_IMAGEM[anexo.mime]) throw new HttpErr(400, 'Arquivo deve ser PNG, JPG, WEBP ou PDF');
  if (!anexo.dados.length) throw new HttpErr(400, 'Arquivo vazio');
  const loteId = b.loteId ? uuid(b.loteId, 'Lote inválido') : null;
  const caixa = String(b.caixa ?? '').trim().slice(0, 30) || null;
  const nome = String(b.nomeArquivo ?? '').trim().slice(0, 200) || null;
  return db.tx(async (tx) => {
    const anexoId = await gravarArquivo(tx, anexo, null); // grava em partes (anexo_parte)
    const [r] = await tx.query(
      `INSERT INTO guia_rascunho (lote_id, anexo_id, nome_arquivo, caixa, criado_por) VALUES ($1, $2, $3, $4, $5)
       RETURNING id, lote_id AS "loteId", status`, [loteId, anexoId, nome, caixa, u.sub]);
    await auditar(tx, u, 'CRIAR', 'guia_rascunho', r.id, `Enviou guia para leitura por IA${nome ? ` (${nome})` : ''}`, undefined,
      { loteId, caixa, mime: anexo.mime, bytes: anexo.dados.length });
    return r;
  });
}

/** Lista rascunhos: de um lote (todos os status) ou os que aguardam leitura/revisão. */
export async function listarRascunhos(db: Db, u: Usuario, q: Row) {
  exigir(u, 'guia.cadastrar');
  const args: unknown[] = [];
  const where: string[] = [];
  if (q.loteId) { args.push(uuid(q.loteId, 'Lote inválido')); where.push(`r.lote_id = $${args.length}`); }
  if (q.status) {
    const st = String(q.status).split(',').filter((s) => (STATUS_RASCUNHO as readonly string[]).includes(s));
    if (st.length) { args.push(st); where.push(`r.status = ANY($${args.length})`); }
  } else if (!q.loteId) where.push(`r.status IN ${EM_ABERTO}`);
  const items = await db.query(
    `SELECT ${COLS} ${FROM} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.criado_em LIMIT 500`, args);
  return items;
}

/** Um rascunho com os campos lidos e o link (assinado, 1h) da imagem original para a revisão lado a lado. */
export async function obterRascunho(db: Db, u: Usuario, id: string, segredo: string) {
  exigir(u, 'guia.cadastrar');
  uuid(id);
  const [r] = await db.query(
    `SELECT ${COLS}, r.dados, r.anexo_id AS "anexoId", a.mime,
       (SELECT count(*)::int FROM guia_rascunho p WHERE p.status = 'PENDENTE' AND p.criado_em < r.criado_em) AS "naFrente"
     ${FROM} JOIN anexo a ON a.id = r.anexo_id WHERE r.id = $1`, [id]);
  if (!r) throw new HttpErr(404, 'Rascunho não encontrado');
  r.anexoUrl = await urlAssinada(segredo, r.anexoId);
  delete r.anexoId;
  return r;
}

/** Revisão humana: confere/corrige os campos e cadastra a guia (entra na fila). */
export async function confirmarRascunho(db: Db, u: Usuario, id: string, body: Record<string, string>) {
  exigir(u, 'guia.cadastrar');
  uuid(id);
  const [r] = await db.query(`SELECT caixa FROM guia_rascunho WHERE id = $1`, [id]);
  if (!r) throw new HttpErr(404, 'Rascunho não encontrado');
  return criarGuia(db, u, { ...body, caixa: body.caixa ?? r.caixa ?? '' }, null, { rascunhoId: id });
}

/** Descarta (ex.: foto repetida, documento que não é guia). O arquivo fica guardado para auditoria. */
export async function descartarRascunho(db: Db, u: Usuario, id: string, b: Row) {
  exigir(u, 'guia.cadastrar');
  uuid(id);
  const motivo = String(b.motivo ?? '').trim().slice(0, 300) || null;
  const [r] = await db.query(
    `UPDATE guia_rascunho SET status = 'DESCARTADO', erro = COALESCE($2, erro) WHERE id = $1 AND status IN ${EM_ABERTO}
     RETURNING id, nome_arquivo`, [id, motivo]);
  if (!r) throw new HttpErr(409, 'Rascunho não está mais em aberto');
  await auditar(db, u, 'EXCLUIR', 'guia_rascunho', id, `Descartou guia lida por IA${r.nome_arquivo ? ` (${r.nome_arquivo})` : ''}`,
    undefined, { motivo });
  return { ok: true };
}

/** Manda ler de novo (ex.: depois de trocar o modelo ou quando a leitura falhou por instabilidade). */
export async function reprocessarRascunho(db: Db, u: Usuario, id: string) {
  exigir(u, 'guia.cadastrar');
  uuid(id);
  const [r] = await db.query(
    `UPDATE guia_rascunho SET status = 'PENDENTE', tentativas = 0, erro = NULL, iniciado_em = NULL, processado_em = NULL
     WHERE id = $1 AND status IN ('EXTRAIDO','FALHA') RETURNING id`, [id]);
  if (!r) throw new HttpErr(409, 'Só dá para reler guias já lidas ou com falha');
  await auditar(db, u, 'ALTERAR', 'guia_rascunho', id, 'Pediu nova leitura por IA');
  return { ok: true };
}

/** Saúde do leitor de IA na DGX + tamanho da fila. */
export async function statusExtrator(db: Db, u: Usuario) {
  exigir(u, 'guia.cadastrar');
  const [e] = await db.query(
    `SELECT visto_em AS "vistoEm", modelo, COALESCE(visto_em > now() - make_interval(secs => $1), false) AS online,
       (SELECT count(*)::int FROM guia_rascunho WHERE status = 'PENDENTE') AS pendentes,
       (SELECT count(*)::int FROM guia_rascunho WHERE status = 'PROCESSANDO') AS lendo,
       (SELECT count(*)::int FROM guia_rascunho WHERE status IN ('EXTRAIDO','FALHA')) AS "aRevisar"
     FROM extrator_estado WHERE id = 1`, [ONLINE_SEG]);
  return e ?? { vistoEm: null, modelo: null, online: false, pendentes: 0, lendo: 0, aRevisar: 0 };
}
