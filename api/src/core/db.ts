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
}

export class HttpErr extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 502, message: string) { super(message); }
}

export const pode = (u: Usuario, p: Permissao) => u.permissoes.includes(p);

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
