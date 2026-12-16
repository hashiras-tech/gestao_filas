/**
 * Núcleo independente de framework: as regras do sistema ficam aqui e são usadas pela API NestJS (api/)
 * e pelo Worker Cloudflare (worker/). Nada aqui importa Nest, Hono, TypeORM ou módulos do Node.
 */

/** Executor SQL com parâmetros posicionais ($1, $2...). `tx` roda a função numa transação. */
export interface Db {
  query<T = Row>(sql: string, args?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
}
export type Row = Record<string, any>;

/** Funcionalidades controladas pelo RBAC (tabela `permissao`; migration 004). */
export type Permissao =
  | 'painel.ver' | 'alertas.ver' | 'fila.ver' | 'paciente.ver'
  | 'guia.cadastrar' | 'guia.anexar' | 'guia.reenviar' | 'guia.regular' | 'guia.agendar'
  | 'relatorio.exportar' | 'financeiro.ver' | 'financeiro.editar' | 'sigtap.ver' | 'catalogo.gerenciar'
  | 'cadastro.gerenciar' | 'parametro.gerenciar' | 'usuario.gerenciar' | 'papel.gerenciar' | 'auditoria.ver'
  | 'escopo.unidade';

/**
 * Usuário autenticado. O token só identifica (`sub`); papel e permissões são lidos do banco a cada requisição,
 * então mudar o papel ou desativar o usuário vale na hora.
 */
export interface Usuario {
  sub: number;
  nome: string;
  papel: string;          // código do papel (ex.: REGULADOR)
  papelNome: string;
  perfil: string;         // = papel (compatibilidade com o front antigo)
  permissoes: Permissao[];
  unidadeId: number | null;
  ip?: string | null;
  sid?: string;           // sessão (tabela `sessao`)
  inatividadeMin?: number;
}

export class HttpErr extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 502, message: string) { super(message); }
}

/** jsonb vem como texto no driver do Worker (postgres.js sem fetch_types) e como objeto no `pg`: normaliza. */
export const json = <T = any>(v: unknown): T | null => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') return v as T;
  try { return JSON.parse(v) as T; } catch { return v as unknown as T; }
};

export const pode =(u: Usuario, p: Permissao) => u.permissoes.includes(p);

/** Exige ao menos uma das permissões. */
export const exigir = (u: Usuario, ...perms: Permissao[]) => {
  if (!perms.some((p) => pode(u, p))) throw new HttpErr(403, 'Sem permissão para esta funcionalidade');
};

/** Carrega o usuário (papel + permissões) pelo id do token; 401 se não existir ou estiver inativo. */
export async function carregarUsuario(db: Db, sub: number, ip?: string | null): Promise<Usuario> {
  const [u] = await db.query(
    `SELECT u.id, u.nome, u.unidade_id, p.codigo AS papel, p.nome AS papel_nome,
       COALESCE((SELECT json_agg(pp.permissao) FROM papel_permissao pp WHERE pp.papel_id = p.id), '[]'::json) AS permissoes
     FROM usuario u JOIN papel p ON p.id = u.papel_id WHERE u.id = $1 AND u.ativo`, [sub]);
  if (!u) throw new HttpErr(401, 'Sessão inválida ou usuário desativado');
  return {
    sub: u.id, nome: u.nome, papel: u.papel, papelNome: u.papel_nome, perfil: u.papel,
    permissoes: u.permissoes, unidadeId: u.unidade_id, ip: ip ?? null,
  };
}

// ---------- Sessões: expiração por inatividade controlada no servidor ----------
const DURACAO_MAX_H = 8;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Abre a sessão no login; o id vai no token (`sid`). */
export async function abrirSessao(db: Db, sub: number, ip?: string | null, agente?: string | null): Promise<string> {
  const [s] = await db.query<{ id: string }>(
    `INSERT INTO sessao (usuario_id, expira_em, ip, agente) VALUES ($1, now() + make_interval(hours => $2), $3, $4) RETURNING id`,
    [sub, DURACAO_MAX_H, ip ?? null, (agente ?? '').slice(0, 300) || null]);
  return s.id;
}

/**
 * Valida a sessão a cada requisição: encerrada, vencida (8h) ou parada além do limite de inatividade → 401.
 * Renova `ultimo_uso` (no máximo 1 escrita por minuto) e devolve o usuário com papel e permissões do banco.
 */
export async function validarSessao(db: Db, sid: unknown, sub: number, ip?: string | null): Promise<Usuario> {
  if (typeof sid !== 'string' || !UUID_RE.test(sid)) throw new HttpErr(401, 'Sessão inválida: entre novamente');
  const [s] = await db.query<{ ok: boolean; motivo: string | null; inat: number }>(
    `WITH p AS (SELECT COALESCE((SELECT valor::int FROM parametro WHERE chave = 'sessao_inatividade_min'), 15) AS inat)
     UPDATE sessao s SET ultimo_uso = CASE WHEN s.ultimo_uso < now() - interval '60 seconds' THEN now() ELSE s.ultimo_uso END
     FROM p
     WHERE s.id = $1 AND s.usuario_id = $2 AND s.encerrada_em IS NULL AND s.expira_em > now()
       AND s.ultimo_uso > now() - make_interval(mins => p.inat)
     RETURNING true AS ok, NULL::text AS motivo, p.inat`, [sid, sub]);
  if (!s) {
    // Descobre o motivo para responder e auditar: inatividade encerra a sessão de vez.
    const [x] = await db.query<{ encerrada: boolean; vencida: boolean }>(
      `SELECT encerrada_em IS NOT NULL AS encerrada, expira_em <= now() AS vencida FROM sessao WHERE id = $1 AND usuario_id = $2`, [sid, sub]);
    if (x && !x.encerrada && !x.vencida) {
      const [enc] = await db.query(
        `UPDATE sessao SET encerrada_em = now(), motivo = 'INATIVIDADE' WHERE id = $1 AND encerrada_em IS NULL RETURNING id`, [sid]);
      if (enc) {
        await encerrarCapturas(db, sub);
        const [u] = await db.query<{ nome: string }>(`SELECT nome FROM usuario WHERE id = $1`, [sub]);
        await auditar(db, { sub, nome: u?.nome ?? '', ip }, 'LOGOUT', 'sessao', sid, 'Sessão encerrada por inatividade');
      }
      throw new HttpErr(401, 'Sessão expirada por inatividade');
    }
    throw new HttpErr(401, x?.vencida ? 'Sessão expirada: entre novamente' : 'Sessão encerrada: entre novamente');
  }
  const u = await carregarUsuario(db, sub, ip);
  return { ...u, sid, inatividadeMin: s.inat };
}

/** Logout: encerra a sessão no servidor (o token deixa de valer na hora). */
export async function encerrarSessao(db: Db, u: Usuario, motivo = 'LOGOUT') {
  if (!u.sid) return { ok: true };
  await db.query(`UPDATE sessao SET encerrada_em = now(), motivo = $2 WHERE id = $1 AND encerrada_em IS NULL`, [u.sid, motivo]);
  await encerrarCapturas(db, u.sub);
  await auditar(db, u, 'LOGOUT', 'sessao', u.sid, 'Saiu do sistema');
  return { ok: true };
}

/** Ao sair (ou cair por inatividade), os QR codes de foto abertos pelo usuário deixam de valer. */
async function encerrarCapturas(db: Db, sub: number) {
  await db.query(`UPDATE captura SET encerrada_em = now() WHERE usuario_id = $1 AND encerrada_em IS NULL`, [sub]);
}

/** Grava um registro de auditoria (tabela só-inserção). Nunca grava senha. */
export async function auditar(
  db: Db, u: Pick<Usuario, 'sub' | 'nome' | 'ip'> | null, acao: string, entidade: string,
  entidadeId: string | number | null, resumo: string, antes?: unknown, depois?: unknown,
) {
  const limpa = (o: unknown) => {
    if (!o || typeof o !== 'object') return o ?? null;
    const c: Row = { ...(o as Row) };
    for (const k of ['senha', 'senha_hash', 'senhaHash', 'dados']) delete c[k];
    return c;
  };
  await db.query(
    `INSERT INTO auditoria (usuario_id, usuario_nome, acao, entidade, entidade_id, resumo, antes, depois, ip)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)`,
    [u?.sub ?? null, u?.nome ?? null, acao, entidade, entidadeId === null ? null : String(entidadeId), resumo,
      antes === undefined ? null : JSON.stringify(limpa(antes)), depois === undefined ? null : JSON.stringify(limpa(depois)), u?.ip ?? null]);
}
