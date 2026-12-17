import { auditar, Db, exigir, HttpErr, Row, Usuario } from './db';
import { urlAssinada } from './regras';
import { criarExtracao, extracoesDosAnexos } from './ia';

/**
 * Anexos de guia (várias imagens por guia) e captura de foto pelo celular.
 *
 * Captura: o computador abre uma captura e mostra um QR code com um link de uso único (token de 256 bits,
 * só o hash SHA-256 fica no banco, validade curta, máx. N arquivos). O celular abre o link, fotografa com a
 * câmera traseira e envia o arquivo ORIGINAL (sem recompressão) — a qualidade é a do sensor do aparelho.
 * O computador acompanha a captura e as fotos entram na guia (existente ou em cadastro).
 */

export const MIMES_IMAGEM: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf',
};
export interface ArquivoRecebido { mime: string; dados: Uint8Array; nome?: string | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (id: string, msg: string) => { if (!UUID.test(id)) throw new HttpErr(404, msg); return id; };

async function sha256(txt: string) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(txt)));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function tokenAleatorio() {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function param(db: Db, chave: string, padrao: number) {
  const [p] = await db.query<{ valor: string }>(`SELECT valor FROM parametro WHERE chave = $1`, [chave]);
  return Number(p?.valor ?? padrao) || padrao;
}

/**
 * Tamanho de cada parte gravada. No Cloudflare Workers, escritas grandes no socket do Postgres derrubam a conexão
 * (CONNECTION_CLOSED); partes de 256 KB passam com folga nas duas plataformas.
 */
const PARTE = 256 * 1024;

/**
 * Valida tipo e tamanho e grava o arquivo ORIGINAL (sem recompressão) em partes de 1 MB.
 * Chame dentro de uma transação para o arquivo entrar inteiro ou não entrar. Devolve o id do anexo.
 */
export async function gravarArquivo(db: Db, a: ArquivoRecebido, capturaId: string | null) {
  const ext = MIMES_IMAGEM[a.mime];
  if (!ext) throw new HttpErr(400, 'Formato não aceito: envie JPG, PNG, WEBP ou PDF');
  const maxMb = await param(db, 'anexo_max_mb', 15);
  if (a.dados.byteLength > maxMb * 1024 * 1024) throw new HttpErr(400, `Arquivo maior que ${maxMb} MB`);
  if (a.dados.byteLength === 0) throw new HttpErr(400, 'Arquivo vazio');
  const id = `${crypto.randomUUID()}.${ext}`;
  await db.query(`INSERT INTO anexo (id, mime, dados, tamanho, nome, captura_id) VALUES ($1, $2, NULL, $3, $4, $5)`,
    [id, a.mime, a.dados.byteLength, (a.nome ?? '').slice(0, 200) || null, capturaId]);
  for (let i = 0, ordem = 0; i < a.dados.byteLength; i += PARTE, ordem++) {
    await db.query(`INSERT INTO anexo_parte (anexo_id, ordem, dados) VALUES ($1, $2, $3)`, [id, ordem, a.dados.subarray(i, i + PARTE)]);
  }
  return id;
}

/** Lê o conteúdo de um anexo (formato antigo numa linha só, ou em partes). */
export async function lerConteudo(db: Db, anexoId: string): Promise<{ mime: string; dados: Uint8Array } | null> {
  const [a] = await db.query<{ mime: string; dados: Uint8Array | null; tamanho: number | null }>(
    `SELECT mime, dados, tamanho FROM anexo WHERE id = $1`, [anexoId]);
  if (!a) return null;
  if (a.dados) return { mime: a.mime, dados: a.dados };
  const partes = await db.query<{ dados: Uint8Array }>(`SELECT dados FROM anexo_parte WHERE anexo_id = $1 ORDER BY ordem`, [anexoId]);
  const total = partes.reduce((s, p) => s + p.dados.byteLength, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of partes) { out.set(p.dados, pos); pos += p.dados.byteLength; }
  return { mime: a.mime, dados: out };
}

/** Lista os anexos de uma guia com URL assinada (1h) para exibir no navegador. */
export async function anexosDaGuia(db: Db, guiaId: string, segredo: string) {
  const rows = await db.query(
    `SELECT ga.id, ga.anexo_id AS "anexoId", ga.descricao, ga.origem, ga.usuario, ga.criado_em AS "criadoEm",
       a.mime, a.tamanho, a.nome
     FROM guia_anexo ga JOIN anexo a ON a.id = ga.anexo_id WHERE ga.guia_id = $1 ORDER BY ga.criado_em`, [guiaId]);
  for (const r of rows) r.url = await urlAssinada(segredo, r.anexoId);
  return rows;
}

/** Anexa arquivo enviado do computador a uma guia existente. */
export async function adicionarAnexo(db: Db, u: Usuario, guiaId: string, a: ArquivoRecebido, descricao: string | null) {
  exigir(u, 'guia.anexar', 'guia.cadastrar');
  uuid(guiaId, 'Guia não encontrada');
  return db.tx(async (tx) => {
    const [g] = await tx.query(`SELECT numero FROM guia WHERE id = $1`, [guiaId]);
    if (!g) throw new HttpErr(404, 'Guia não encontrada');
    const anexoId = await gravarArquivo(tx, a, null);
    const [r] = await tx.query(`INSERT INTO guia_anexo (guia_id, anexo_id, descricao, origem, usuario) VALUES ($1, $2, $3, 'UPLOAD', $4)
      RETURNING id`, [guiaId, anexoId, descricao, u.nome]);
    await auditar(tx, u, 'CRIAR', 'guia_anexo', guiaId, `Anexou imagem à guia ${g.numero} (${Math.round(a.dados.byteLength / 1024)} KB)`,
      undefined, { anexoId, mime: a.mime, tamanho: a.dados.byteLength, descricao });
    return { id: r.id, anexoId };
  });
}

export async function removerAnexo(db: Db, u: Usuario, guiaId: string, id: string) {
  exigir(u, 'guia.anexar');
  uuid(guiaId, 'Guia não encontrada'); uuid(id, 'Anexo não encontrado');
  const [antes] = await db.query(`DELETE FROM guia_anexo WHERE id = $1 AND guia_id = $2 RETURNING id, anexo_id, descricao, origem`, [id, guiaId]);
  if (!antes) throw new HttpErr(404, 'Anexo não encontrado');
  await auditar(db, u, 'EXCLUIR', 'guia_anexo', guiaId, `Removeu imagem da guia`, antes);
  return { ok: true };
}

// ---------- Captura pelo celular ----------
export async function abrirCaptura(db: Db, u: Usuario, b: Row) {
  exigir(u, 'guia.cadastrar', 'guia.anexar');
  const guiaId = b.guiaId ? uuid(String(b.guiaId), 'Guia não encontrada') : null;
  if (guiaId && !(await db.query(`SELECT 1 FROM guia WHERE id = $1`, [guiaId])).length) throw new HttpErr(404, 'Guia não encontrada');
  const validade = await param(db, 'captura_validade_min', 15);
  const token = tokenAleatorio();
  // Uma captura aberta por usuário: as anteriores sem uso são encerradas.
  await db.query(`UPDATE captura SET encerrada_em = now() WHERE usuario_id = $1 AND encerrada_em IS NULL`, [u.sub]);
  const [c] = await db.query(
    `INSERT INTO captura (token_hash, usuario_id, guia_id, expira_em) VALUES ($1, $2, $3, now() + make_interval(mins => $4))
     RETURNING id, expira_em AS "expiraEm", max_arquivos AS "maxArquivos"`, [await sha256(token), u.sub, guiaId, validade]);
  await auditar(db, u, 'CRIAR', 'captura', c.id, `Abriu captura de foto pelo celular${guiaId ? ' para guia existente' : ''}`);
  return { ...c, token, caminho: `/captura/${token}` };
}

/** Situação da captura para o computador (dono), com as fotos já recebidas. */
export async function situacaoCaptura(db: Db, u: Usuario, id: string, segredo: string) {
  uuid(id, 'Captura não encontrada');
  const [c] = await db.query(
    `SELECT id, guia_id AS "guiaId", expira_em AS "expiraEm", encerrada_em AS "encerradaEm", max_arquivos AS "maxArquivos",
       (expira_em > now() AND encerrada_em IS NULL) AS ativa
     FROM captura WHERE id = $1 AND usuario_id = $2`, [id, u.sub]);
  if (!c) throw new HttpErr(404, 'Captura não encontrada');
  const arquivos = await db.query(
    `SELECT id AS "anexoId", mime, tamanho, nome, criado_em AS "criadoEm" FROM anexo WHERE captura_id = $1 ORDER BY criado_em`, [id]);
  const leituras = await extracoesDosAnexos(db, arquivos.map((a) => a.anexoId as string));
  for (const a of arquivos) {
    a.url = await urlAssinada(segredo, a.anexoId);
    const e = leituras.get(a.anexoId);
    // Leitura pela IA: status PENDENTE/ENVIADA/CONCLUIDA/ERRO e, quando concluída, os campos sugeridos.
    a.leituraIa = e ? { id: e.id, status: e.status, sugestao: e.sugestao ?? null, erro: e.erro ?? null, modelo: e.modelo ?? null } : null;
  }
  return { ...c, arquivos };
}

export async function encerrarCaptura(db: Db, u: Usuario, id: string) {
  uuid(id, 'Captura não encontrada');
  await db.query(`UPDATE captura SET encerrada_em = now() WHERE id = $1 AND usuario_id = $2 AND encerrada_em IS NULL`, [id, u.sub]);
  return { ok: true };
}

async function capturaPorToken(db: Db, token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) throw new HttpErr(404, 'Link inválido');
  const [c] = await db.query(
    `SELECT c.id, c.usuario_id, c.guia_id, c.max_arquivos, c.expira_em, (c.expira_em > now() AND c.encerrada_em IS NULL) AS ativa,
       u.nome AS usuario_nome, g.numero AS guia_numero,
       (SELECT COUNT(*)::int FROM anexo a WHERE a.captura_id = c.id) AS recebidos
     FROM captura c JOIN usuario u ON u.id = c.usuario_id LEFT JOIN guia g ON g.id = c.guia_id
     WHERE c.token_hash = $1`, [await sha256(token)]);
  if (!c) throw new HttpErr(404, 'Link inválido');
  return c;
}

/** Página do celular (pública, só com o token): para mostrar validade e quantas fotos ainda cabem. */
export async function infoCaptura(db: Db, token: string) {
  const c = await capturaPorToken(db, token);
  return {
    ativa: c.ativa, expiraEm: c.expira_em, enviadoPor: c.usuario_nome, guiaNumero: c.guia_numero,
    recebidos: c.recebidos, restantes: Math.max(0, c.max_arquivos - c.recebidos), maxMb: await param(db, 'anexo_max_mb', 15),
  };
}

/** Recebe uma foto do celular. Público, autenticado só pelo token do QR. */
export async function receberDoCelular(db: Db, token: string, a: ArquivoRecebido, ip: string | null) {
  return db.tx(async (tx) => {
    const c = await capturaPorToken(tx, token);
    if (!c.ativa) throw new HttpErr(409, 'Este link expirou ou foi encerrado. Gere um novo QR code no computador.');
    await tx.query(`SELECT id FROM captura WHERE id = $1 FOR UPDATE`, [c.id]); // serializa envios simultâneos
    const [{ n }] = await tx.query(`SELECT COUNT(*)::int AS n FROM anexo WHERE captura_id = $1`, [c.id]);
    if (n >= c.max_arquivos) throw new HttpErr(409, `Limite de ${c.max_arquivos} arquivos por captura atingido`);
    const anexoId = await gravarArquivo(tx, a, c.id);
    await tx.query(`UPDATE captura SET ip_celular = COALESCE(ip_celular, $2) WHERE id = $1`, [c.id, ip]);
    if (c.guia_id) {
      await tx.query(`INSERT INTO guia_anexo (guia_id, anexo_id, descricao, origem, usuario) VALUES ($1, $2, $3, 'CELULAR', $4)`,
        [c.guia_id, anexoId, 'Foto pelo celular', c.usuario_nome]);
    }
    await auditar(tx, { sub: c.usuario_id, nome: c.usuario_nome, ip }, 'CRIAR', 'captura', c.id,
      `Foto recebida pelo celular (${Math.round(a.dados.byteLength / 1024)} KB${c.guia_numero ? `, guia ${c.guia_numero}` : ''})`,
      undefined, { anexoId, mime: a.mime, tamanho: a.dados.byteLength });
    // Foto de guia em cadastro: a IA local lê e sugere os campos do formulário (imagens, não PDF).
    const extracaoId = !c.guia_id && a.mime.startsWith('image/') ? await criarExtracao(tx, anexoId, c.id, c.usuario_id) : null;
    return { ok: true, recebidos: n + 1, restantes: Math.max(0, c.max_arquivos - n - 1), extracaoId };
  });
}

/** Na criação da guia: liga as fotos de uma captura do próprio usuário à guia nova. */
export async function vincularCaptura(tx: Db, u: Usuario, capturaId: string, guiaId: string) {
  uuid(capturaId, 'Captura não encontrada');
  const [c] = await tx.query(`SELECT id FROM captura WHERE id = $1 AND usuario_id = $2 AND guia_id IS NULL`, [capturaId, u.sub]);
  if (!c) throw new HttpErr(404, 'Captura não encontrada');
  const r = await tx.query(
    `INSERT INTO guia_anexo (guia_id, anexo_id, descricao, origem, usuario)
     SELECT $1, a.id, 'Foto pelo celular', 'CELULAR', $3 FROM anexo a WHERE a.captura_id = $2
       AND NOT EXISTS (SELECT 1 FROM guia_anexo x WHERE x.anexo_id = a.id) RETURNING id`, [guiaId, capturaId, u.nome]);
  await tx.query(`UPDATE captura SET guia_id = $2, encerrada_em = COALESCE(encerrada_em, now()) WHERE id = $1`, [capturaId, guiaId]);
  return r.length;
}
