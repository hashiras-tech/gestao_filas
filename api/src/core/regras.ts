import { auditar, Db, exigir, HttpErr, json, Permissao, pode, Row, Usuario } from './db';
import { cidCodigo, cnsValido, cpfValido, hojeBrasil } from './validacao';
import { CredenciaisSigtap, detalharProcedimentoOficial, ProcedimentoOficial, SigtapIndisponivel } from './sigtap-soap';
import { anexosDaGuia, gravarArquivo, lerConteudo, vincularCaptura } from './captura';

/**
 * Regras do sistema de gestão de fila e regulação (reunião de 28/11/2026).
 * Usadas pela API NestJS e pelo Worker; cada plataforma só cuida de HTTP, token e conexão.
 */

// ---------- Domínio ----------
export const STATUS = ['AGUARDANDO_ANALISE', 'AGUARDANDO_VAGA', 'AGENDADO', 'ENCERRADO', 'DEVOLVIDO', 'INDEFERIDO'] as const;
export type Status = (typeof STATUS)[number];
/** Guias que ainda disputam lugar na fila. DEVOLVIDO não perde o lugar (decisão da reunião). */
export const ABERTOS: Status[] = ['AGUARDANDO_ANALISE', 'AGUARDANDO_VAGA', 'DEVOLVIDO'];
const ABERTOS_SQL = `('AGUARDANDO_ANALISE','AGUARDANDO_VAGA','DEVOLVIDO')`;

/** Escala de prioridade (1 = maior risco). Aguarda o documento da Regulação; trocar só aqui e no front (core/api.ts). */
export const PRIORIDADE_MAX = 4;
export const PRIORIDADE_NOME = ['', 'Vermelho', 'Amarelo', 'Verde', 'Azul'];

/** Transições manuais (fora do módulo de regulação) e a permissão exigida. */
const TRANSICOES: { de: Status; para: Status; perm: Permissao }[] = [
  { de: 'DEVOLVIDO', para: 'AGUARDANDO_ANALISE', perm: 'guia.reenviar' },
  { de: 'AGUARDANDO_VAGA', para: 'AGENDADO', perm: 'guia.agendar' },
  { de: 'AGENDADO', para: 'AGUARDANDO_VAGA', perm: 'guia.agendar' },
  { de: 'AGENDADO', para: 'ENCERRADO', perm: 'guia.agendar' },
];

const SEM_LABORATORIO = `s.subgrupo <> '0202'`; // exames laboratoriais ficam fora (reunião)

export const int = (v: unknown) => (v === undefined || v === null || v === '' || isNaN(Number(v)) ? undefined : Math.trunc(Number(v)));
export const so = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const txt = (v: unknown) => { const s = String(v ?? '').trim(); return s || null; };
/** CID no SIGTAP vem sem ponto ("H259"); aceita "H25.9". */
const cidCod = cidCodigo;
export { cpfValido };

async function parametros(db: Db) {
  const rows = await db.query<{ chave: string; valor: string }>(`SELECT chave, valor FROM parametro`);
  return Object.fromEntries(rows.map((r) => [r.chave, r.valor])) as Record<string, string>;
}

// ---------- Auth ----------
/** Confere a senha e devolve o id do usuário. O papel/permissões vêm de `carregarUsuario` (db.ts). */
export async function login(db: Db, login: unknown, senha: unknown, ip?: string | null): Promise<number> {
  const l = String(login ?? '').trim().toLowerCase();
  // bcrypt conferido no Postgres (pgcrypto): barato para o Worker e igual nas duas plataformas.
  const [u] = await db.query(
    `UPDATE usuario SET ultimo_acesso = now()
     WHERE login = $1 AND ativo AND senha_hash = crypt($2, senha_hash)
     RETURNING id, nome`,
    [l, String(senha ?? '')]);
  if (!u) {
    await auditar(db, { sub: 0, nome: l.slice(0, 40), ip }, 'LOGIN_FALHA', 'sessao', null, `Tentativa de login falhou (${l.slice(0, 40)})`);
    throw new HttpErr(401, 'Credenciais inválidas');
  }
  await auditar(db, { sub: u.id, nome: u.nome, ip }, 'LOGIN', 'sessao', u.id, 'Entrou no sistema');
  return u.id;
}

/** Dados da sessão para o front montar menu e botões (o backend confere de novo em cada ação). */
export const sessao = (u: Usuario) => ({
  nome: u.nome, perfil: u.papel, papel: u.papel, papelNome: u.papelNome, permissoes: u.permissoes, unidadeId: u.unidadeId,
  inatividadeMin: u.inatividadeMin ?? 15,
});

// ---------- Cadastros ----------
const PROC_COLS = `pr.id, pr.nome, pr.tipo, pr.especialidade_id AS "especialidadeId", pr.sigtap_codigo AS "sigtapCodigo",
  pr.valor::float AS valor, pr.valor_manual AS "valorManual", pr.sigtap_sync_em AS "sigtapSyncEm", pr.sigtap_status AS "sigtapStatus"`;

export async function meta(db: Db) {
  const unidades = await db.query(`SELECT id, nome, tipo, regiao_id AS "regiaoId" FROM unidade_saude ORDER BY tipo DESC, nome`);
  const especialidades = await db.query(`SELECT id, nome FROM especialidade ORDER BY nome`);
  const procedimentos = await db.query(`SELECT ${PROC_COLS} FROM procedimento pr ORDER BY pr.nome`);
  const regioes = await db.query(`SELECT id, nome FROM regiao_sanitaria ORDER BY nome`);
  const prestadores = await db.query(`SELECT id, nome, razao_social AS "razaoSocial", cnpj, servicos FROM prestador ORDER BY nome`);
  return { unidades, especialidades, procedimentos, regioes, prestadores, prioridadeMax: PRIORIDADE_MAX };
}

/**
 * Grava um cadastro (INSERT ou UPDATE) e audita com o estado antes e depois.
 * `tabela`/`cols` vêm do código, nunca do usuário.
 */
async function gravarCadastro(db: Db, u: Usuario, entidade: string, tabela: string, cols: string, id: number | undefined,
  campos: Record<string, unknown>, rotulo: string) {
  const nomes = Object.keys(campos);
  const vals = Object.values(campos);
  return db.tx(async (tx) => {
    let antes: Row | undefined;
    let r: Row | undefined;
    if (id) {
      [antes] = await tx.query(`SELECT ${cols} FROM ${tabela} WHERE id = $1 FOR UPDATE`, [id]);
      if (!antes) throw new HttpErr(404, `${entidade} não encontrado(a)`);
      [r] = await tx.query(`UPDATE ${tabela} SET ${nomes.map((n, i) => `${n} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING ${cols}`, [id, ...vals]);
    } else {
      [r] = await tx.query(`INSERT INTO ${tabela} (${nomes.join(', ')}) VALUES (${nomes.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING ${cols}`, vals);
    }
    await auditar(tx, u, id ? 'ALTERAR' : 'CRIAR', entidade, r!.id, `${id ? 'Alterou' : 'Criou'} ${entidade}: ${rotulo}`, antes, r);
    return r!;
  });
}

/** Exclui um cadastro se nada depender dele (FK); senão 409 com mensagem amigável. */
async function excluirCadastro(db: Db, u: Usuario, entidade: string, tabela: string, cols: string, id: number) {
  return db.tx(async (tx) => {
    const [antes] = await tx.query(`SELECT ${cols} FROM ${tabela} WHERE id = $1`, [id]);
    if (!antes) throw new HttpErr(404, `${entidade} não encontrado(a)`);
    try {
      await tx.query(`SAVEPOINT exc`);
      await tx.query(`DELETE FROM ${tabela} WHERE id = $1`, [id]);
    } catch (e) {
      if ((e as { code?: string }).code === '23503') {
        await tx.query(`ROLLBACK TO SAVEPOINT exc`);
        throw new HttpErr(409, `Não é possível excluir: ${entidade} está em uso. Desative ou altere os registros ligados a ele.`);
      }
      throw e;
    }
    await auditar(tx, u, 'EXCLUIR', entidade, id, `Excluiu ${entidade}: ${antes.nome ?? antes.login ?? id}`, antes);
    return { ok: true };
  });
}

const UNI_COLS = `id, nome, tipo, regiao_id AS "regiaoId"`;
export async function salvarUnidade(db: Db, u: Usuario, b: Row, id?: number) {
  exigir(u, 'cadastro.gerenciar');
  const nome = txt(b.nome);
  if (!nome) throw new HttpErr(400, 'Nome obrigatório');
  if (!['UBS', 'UPA', 'HOSPITAL', 'PSF'].includes(String(b.tipo))) throw new HttpErr(400, 'Tipo inválido');
  return gravarCadastro(db, u, 'unidade', 'unidade_saude', UNI_COLS, id, { nome, tipo: b.tipo, regiao_id: int(b.regiaoId) ?? null }, nome);
}

export async function salvarRegiao(db: Db, u: Usuario, b: Row, id?: number) {
  exigir(u, 'cadastro.gerenciar');
  const nome = txt(b.nome);
  if (!nome) throw new HttpErr(400, 'Nome obrigatório');
  return gravarCadastro(db, u, 'região', 'regiao_sanitaria', 'id, nome', id, { nome }, nome);
}

const PRE_COLS = `id, nome, razao_social AS "razaoSocial", cnpj, servicos`;
export async function salvarPrestador(db: Db, u: Usuario, b: Row, id?: number) {
  exigir(u, 'cadastro.gerenciar');
  const nome = txt(b.nome);
  const cnpj = so(b.cnpj) || null;
  if (!nome) throw new HttpErr(400, 'Nome obrigatório');
  if (cnpj && !cnpjValido(cnpj)) throw new HttpErr(400, 'CNPJ inválido');
  return gravarCadastro(db, u, 'prestador', 'prestador', PRE_COLS, id,
    { nome, razao_social: txt(b.razaoSocial), cnpj, servicos: txt(b.servicos) }, nome);
}

export async function salvarEspecialidade(db: Db, u: Usuario, b: Row, id?: number) {
  exigir(u, 'cadastro.gerenciar', 'catalogo.gerenciar');
  const nome = txt(b.nome);
  if (!nome) throw new HttpErr(400, 'Nome obrigatório');
  const [dup] = await db.query(`SELECT id FROM especialidade WHERE lower(nome) = lower($1) AND id <> $2`, [nome, id ?? 0]);
  if (dup) {
    if (!id) return (await db.query(`SELECT id, nome FROM especialidade WHERE id = $1`, [dup.id]))[0];
    throw new HttpErr(409, 'Já existe especialidade com esse nome');
  }
  return gravarCadastro(db, u, 'especialidade', 'especialidade', 'id, nome', id, { nome }, nome);
}
/** Compatibilidade: criação rápida usada na tela SIGTAP. */
export const criarEspecialidade = (db: Db, u: Usuario, b: Row) => salvarEspecialidade(db, u, b);

const CADASTROS: Record<string, { entidade: string; tabela: string; cols: string; perm: Permissao }> = {
  unidades: { entidade: 'unidade', tabela: 'unidade_saude', cols: UNI_COLS, perm: 'cadastro.gerenciar' },
  regioes: { entidade: 'região', tabela: 'regiao_sanitaria', cols: 'id, nome', perm: 'cadastro.gerenciar' },
  prestadores: { entidade: 'prestador', tabela: 'prestador', cols: PRE_COLS, perm: 'cadastro.gerenciar' },
  especialidades: { entidade: 'especialidade', tabela: 'especialidade', cols: 'id, nome', perm: 'cadastro.gerenciar' },
};
export async function excluir(db: Db, u: Usuario, recurso: string, id: number) {
  const c = CADASTROS[recurso];
  if (!c) throw new HttpErr(404, 'Recurso não encontrado');
  exigir(u, c.perm);
  return excluirCadastro(db, u, c.entidade, c.tabela, c.cols, id);
}

export function cnpjValido(c: string): boolean {
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const dv = (n: number) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = pesos.reduce((a, p, i) => a + p * +c[i], 0) % 11;
    return s < 2 ? 0 : 11 - s;
  };
  return dv(12) === +c[12] && dv(13) === +c[13];
}

// ---------- Usuários ----------
const USU_COLS = `u.id, u.login, u.nome, p.codigo AS papel, u.papel_id AS "papelId", p.nome AS "papelNome",
  u.unidade_id AS "unidadeId", u.ativo, u.ultimo_acesso AS "ultimoAcesso"`;
const USU_FROM = `FROM usuario u LEFT JOIN papel p ON p.id = u.papel_id`;

export async function usuarios(db: Db, u: Usuario) {
  exigir(u, 'usuario.gerenciar');
  return db.query(`SELECT ${USU_COLS} ${USU_FROM} ORDER BY u.nome`);
}

export async function salvarUsuario(db: Db, u: Usuario, b: Row, id?: number) {
  exigir(u, 'usuario.gerenciar');
  // Aceita papelId (novo) ou perfil = código do papel (compatibilidade).
  const [papel] = await db.query<{ id: number; codigo: string; restrito: boolean }>(
    `SELECT p.id, p.codigo, EXISTS (SELECT 1 FROM papel_permissao pp WHERE pp.papel_id = p.id AND pp.permissao = 'escopo.unidade') AS restrito
     FROM papel p WHERE p.id = $1 OR p.codigo = $2`, [int(b.papelId) ?? 0, String(b.perfil ?? b.papel ?? '')]);
  if (!papel) throw new HttpErr(400, 'Papel inválido');
  const nome = txt(b.nome);
  if (!nome) throw new HttpErr(400, 'Nome obrigatório');
  const unidadeId = int(b.unidadeId) ?? null;
  if (papel.restrito && !unidadeId) throw new HttpErr(400, 'Esse papel é restrito à unidade: informe a unidade do usuário');
  const senha = String(b.senha ?? '');
  if ((!id || senha) && senha.length < 8) throw new HttpErr(400, 'Senha com no mínimo 8 caracteres');
  const ativo = b.ativo === undefined ? true : Boolean(b.ativo);
  if (id === u.sub && (!ativo || papel.id !== (await db.query(`SELECT papel_id FROM usuario WHERE id = $1`, [id]))[0]?.papel_id)) {
    throw new HttpErr(409, 'Você não pode desativar nem trocar o próprio papel');
  }
  return db.tx(async (tx) => {
    let antes: Row | undefined;
    let rid: number;
    if (id) {
      [antes] = await tx.query(`SELECT ${USU_COLS} ${USU_FROM} WHERE u.id = $1 FOR UPDATE OF u`, [id]);
      if (!antes) throw new HttpErr(404, 'Usuário não encontrado');
      await tx.query(
        `UPDATE usuario SET nome = $2, papel_id = $3, perfil = $4, unidade_id = $5, ativo = $6,
           senha_hash = CASE WHEN $7 = '' THEN senha_hash ELSE crypt($7, gen_salt('bf', 10)) END
         WHERE id = $1`, [id, nome, papel.id, papel.codigo, unidadeId, ativo, senha]);
      rid = id;
    } else {
      const login = String(b.login ?? '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,40}$/.test(login)) throw new HttpErr(400, 'Login inválido (3 a 40 caracteres: letras, números, ponto, hífen)');
      const [r] = await tx.query(
        `INSERT INTO usuario (login, nome, papel_id, perfil, unidade_id, ativo, senha_hash)
         VALUES ($1, $2, $3, $4, $5, $6, crypt($7, gen_salt('bf', 10))) ON CONFLICT (login) DO NOTHING RETURNING id`,
        [login, nome, papel.id, papel.codigo, unidadeId, ativo, senha]);
      if (!r) throw new HttpErr(409, 'Login já existe');
      rid = r.id;
    }
    const [depois] = await tx.query(`SELECT ${USU_COLS} ${USU_FROM} WHERE u.id = $1`, [rid]);
    const extra = senha && id ? ' (senha redefinida)' : '';
    await auditar(tx, u, id ? 'ALTERAR' : 'CRIAR', 'usuario', rid, `${id ? 'Alterou' : 'Criou'} usuário ${depois.login}${extra}`, antes, depois);
    return depois;
  });
}

// ---------- RBAC: papéis e permissões ----------
export async function permissoes(db: Db, u: Usuario) {
  exigir(u, 'papel.gerenciar', 'usuario.gerenciar');
  return db.query(`SELECT codigo, nome, grupo, descricao FROM permissao ORDER BY grupo, nome`);
}

const PAPEL_SQL = `SELECT p.id, p.codigo, p.nome, p.descricao, p.sistema,
    COALESCE((SELECT json_agg(pp.permissao ORDER BY pp.permissao) FROM papel_permissao pp WHERE pp.papel_id = p.id), '[]'::json) AS permissoes,
    (SELECT COUNT(*)::int FROM usuario x WHERE x.papel_id = p.id) AS usuarios
  FROM papel p`;

export async function papeis(db: Db, u: Usuario) {
  exigir(u, 'papel.gerenciar', 'usuario.gerenciar');
  return db.query(`${PAPEL_SQL} ORDER BY p.sistema DESC, p.nome`);
}

export async function salvarPapel(db: Db, u: Usuario, b: Row, id?: number) {
  exigir(u, 'papel.gerenciar');
  const nome = txt(b.nome);
  if (!nome) throw new HttpErr(400, 'Nome obrigatório');
  const perms: string[] = Array.isArray(b.permissoes) ? [...new Set(b.permissoes.map(String))] : [];
  const validas = new Set((await db.query<{ codigo: string }>(`SELECT codigo FROM permissao`)).map((r) => r.codigo));
  const invalida = perms.find((p) => !validas.has(p));
  if (invalida) throw new HttpErr(400, `Permissão inexistente: ${invalida}`);
  return db.tx(async (tx) => {
    let antes: Row | undefined;
    let pid: number;
    if (id) {
      [antes] = await tx.query(`${PAPEL_SQL} WHERE p.id = $1`, [id]);
      if (!antes) throw new HttpErr(404, 'Papel não encontrado');
      // Proteção contra ficar sem administrador: o papel do próprio usuário não pode perder a gestão de papéis.
      if (id === (await tx.query(`SELECT papel_id FROM usuario WHERE id = $1`, [u.sub]))[0]?.papel_id && !perms.includes('papel.gerenciar')) {
        throw new HttpErr(409, 'Seu próprio papel não pode perder a permissão de gerenciar papéis');
      }
      await tx.query(`UPDATE papel SET nome = $2, descricao = $3 WHERE id = $1`, [id, nome, txt(b.descricao)]);
      pid = id;
    } else {
      const codigo = String(b.codigo ?? nome).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 30);
      if (!codigo) throw new HttpErr(400, 'Código inválido');
      const [r] = await tx.query(`INSERT INTO papel (codigo, nome, descricao) VALUES ($1, $2, $3) ON CONFLICT (codigo) DO NOTHING RETURNING id`,
        [codigo, nome, txt(b.descricao)]);
      if (!r) throw new HttpErr(409, 'Já existe papel com esse código');
      pid = r.id;
    }
    await tx.query(`DELETE FROM papel_permissao WHERE papel_id = $1`, [pid]);
    if (perms.length) {
      await tx.query(`INSERT INTO papel_permissao (papel_id, permissao) SELECT $1, unnest(string_to_array($2, ','))`, [pid, perms.join(',')]);
    }
    const [depois] = await tx.query(`${PAPEL_SQL} WHERE p.id = $1`, [pid]);
    await auditar(tx, u, id ? 'ALTERAR' : 'CRIAR', 'papel', pid, `${id ? 'Alterou' : 'Criou'} papel ${depois.nome}`, antes, depois);
    return depois;
  });
}

export async function excluirPapel(db: Db, u: Usuario, id: number) {
  exigir(u, 'papel.gerenciar');
  const [p] = await db.query(`${PAPEL_SQL} WHERE p.id = $1`, [id]);
  if (!p) throw new HttpErr(404, 'Papel não encontrado');
  if (p.sistema) throw new HttpErr(409, 'Papéis padrão do sistema não podem ser excluídos');
  if (p.usuarios > 0) throw new HttpErr(409, `Papel em uso por ${p.usuarios} usuário(s): troque o papel deles antes`);
  return db.tx(async (tx) => {
    await tx.query(`DELETE FROM papel WHERE id = $1`, [id]);
    await auditar(tx, u, 'EXCLUIR', 'papel', id, `Excluiu papel ${p.nome}`, p);
    return { ok: true };
  });
}

// ---------- Auditoria ----------
export async function consultarAuditoria(db: Db, u: Usuario, f: Record<string, string | undefined>) {
  exigir(u, 'auditoria.ver');
  const cond: string[] = [];
  const args: unknown[] = [];
  const add = (sql: string, v: unknown) => { args.push(v); cond.push(sql.split('?').join(`$${args.length}`)); };
  if (int(f.usuarioId)) add('a.usuario_id = ?', int(f.usuarioId));
  if (f.acao) add('a.acao = ?', f.acao);
  if (f.entidade) add('a.entidade = ?', f.entidade);
  if (f.entidadeId) add('a.entidade_id = ?', f.entidadeId);
  if (f.de) add('a.em >= ?::date', f.de);
  if (f.ate) add(`a.em < ?::date + 1`, f.ate);
  if (f.q?.trim()) add(`(a.resumo ILIKE '%' || ? || '%' OR a.usuario_nome ILIKE '%' || ? || '%')`, f.q.trim());
  const page = Math.max(1, int(f.page) ?? 1);
  const size = Math.min(200, Math.max(1, int(f.size) ?? 50));
  const rows = await db.query(
    `SELECT a.id, a.em, a.usuario_id AS "usuarioId", a.usuario_nome AS "usuarioNome", a.acao, a.entidade,
       a.entidade_id AS "entidadeId", a.resumo, a.antes, a.depois, a.ip, COUNT(*) OVER()::int AS _total
     FROM auditoria a ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''}
     ORDER BY a.em DESC, a.id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`, args);
  const total = rows[0]?._total ?? 0;
  rows.forEach((r) => { delete r._total; r.antes = json(r.antes); r.depois = json(r.depois); });
  return { items: rows, total, page, size };
}

export async function lerParametros(db: Db, u: Usuario) {
  exigir(u, 'parametro.gerenciar', 'alertas.ver');
  return parametros(db);
}

export async function salvarParametros(db: Db, u: Usuario, b: Row) {
  exigir(u, 'parametro.gerenciar');
  const antes = await parametros(db);
  // [chave, mínimo, máximo]
  const LIMITES: [string, number, number][] = [
    ['alerta_analise_dias', 1, 365], ['alerta_pendencia_dias', 1, 365], ['alerta_regulador_dias', 1, 365],
    ['sessao_inatividade_min', 5, 240],   // segurança: sessão cai após N minutos sem uso
    ['captura_validade_min', 5, 60],      // validade do QR code de foto pelo celular
    ['anexo_max_mb', 1, 25],              // tamanho máximo de cada imagem
  ];
  for (const [k, min, max] of LIMITES) {
    if (b[k] === undefined) continue;
    const n = int(b[k]);
    if (!n || n < min || n > max) throw new HttpErr(400, `Valor inválido para ${k}: use de ${min} a ${max}`);
    await db.query(`UPDATE parametro SET valor = $2 WHERE chave = $1`, [k, String(n)]);
  }
  if (b.corte_acervo !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.corte_acervo))) throw new HttpErr(400, 'Data de corte inválida');
    await db.query(`UPDATE parametro SET valor = $1 WHERE chave = 'corte_acervo'`, [b.corte_acervo]);
  }
  const depois = await parametros(db);
  const so3 = (o: Record<string, string>) => { const { sigtap_ultima_sync: _, ...r } = o; return r; };
  await auditar(db, u, 'ALTERAR', 'parametro', null, 'Alterou parâmetros do sistema', so3(antes), so3(depois));
  return depois;
}

// ---------- SIGTAP / CID / catálogo ----------
export async function sigtap(db: Db, f: Row) {
  const t = String(f.q ?? '').trim();
  const args: unknown[] = [];
  const cond = [SEM_LABORATORIO];
  if (t) {
    // Código com ou sem pontuação ("0408040076", "04.08.04.007-6", "04 08 04"): busca pelo prefixo dos dígitos.
    const codigo = /^[\d.\-\s]+$/.test(t) ? t.replace(/\D/g, '') : '';
    args.push(codigo || t);
    cond.push(codigo ? `s.codigo LIKE $1 || '%'` : `unaccent(s.nome) ILIKE '%' || unaccent($1) || '%'`);
  }
  if (f.grupo) { args.push(String(f.grupo)); cond.push(`s.grupo = $${args.length}`); }
  if (f.instrumento) { args.push(String(f.instrumento)); cond.push(`$${args.length} = ANY(s.instrumentos)`); }
  return db.query(
    `SELECT s.codigo, s.nome, s.valor::float AS valor, s.valor_ambulatorial::float AS "valorAmbulatorial",
       s.valor_hospitalar::float AS "valorHospitalar", to_json(s.instrumentos) AS instrumentos, s.competencia,
       g.nome AS grupo, sg.nome AS subgrupo, (pr.id IS NOT NULL) AS "noCatalogo"
     FROM sigtap s
     LEFT JOIN sigtap_grupo g ON g.codigo = s.grupo
     LEFT JOIN sigtap_subgrupo sg ON sg.codigo = s.subgrupo
     LEFT JOIN procedimento pr ON pr.sigtap_codigo = s.codigo
     WHERE ${cond.join(' AND ')} ORDER BY s.nome LIMIT 100`, args);
}

export const sigtapGrupos = (db: Db) =>
  db.query(`SELECT codigo, nome FROM sigtap_grupo WHERE codigo NOT IN ('01','08') ORDER BY codigo`);

/** CIDs por texto/código; com `procedimentoId`, os compatíveis com o procedimento (SIGTAP) vêm primeiro. */
export async function cids(db: Db, f: Row) {
  const t = String(f.q ?? '').trim();
  const procId = int(f.procedimentoId);
  const args: unknown[] = [t, procId ?? null];
  return db.query(
    `SELECT c.codigo, c.nome, (sc.cid IS NOT NULL) AS compativel
     FROM cid c
     LEFT JOIN procedimento pr ON pr.id = $2::int
     LEFT JOIN sigtap_cid sc ON sc.procedimento = pr.sigtap_codigo AND sc.cid = c.codigo
     WHERE $1 = '' OR c.codigo LIKE upper(regexp_replace($1, '[^A-Za-z0-9]', '', 'g')) || '%'
        OR unaccent(c.nome) ILIKE '%' || unaccent($1) || '%'
     ORDER BY (sc.cid IS NULL), c.codigo LIMIT 30`, args);
}

const tipoPorGrupo = (codigo: string) =>
  codigo.startsWith('04') ? 'CIRURGIA' : codigo.startsWith('0301') ? 'CONSULTA' : codigo.startsWith('02') ? 'EXAME' : 'OUTRO';

/** Adiciona um procedimento do SIGTAP ao catálogo do município (valor de referência = SIGTAP). */
export async function adicionarProcedimento(db: Db, u: Usuario, b: Row) {
  exigir(u, 'catalogo.gerenciar');
  const codigo = so(b.sigtapCodigo);
  const [s] = await db.query(`SELECT codigo, nome, valor FROM sigtap s WHERE codigo = $1 AND ${SEM_LABORATORIO}`, [codigo]);
  if (!s) throw new HttpErr(404, 'Procedimento SIGTAP não encontrado');
  const espId = int(b.especialidadeId);
  if (!espId) throw new HttpErr(400, 'Especialidade obrigatória');
  const tipo = ['CIRURGIA', 'CONSULTA', 'EXAME', 'OUTRO'].includes(String(b.tipo)) ? String(b.tipo) : tipoPorGrupo(codigo);
  const [r] = await db.query(
    `INSERT INTO procedimento AS pr (nome, tipo, especialidade_id, sigtap_codigo, valor) VALUES ($1, $2, $3, $4, $5)
     RETURNING ${PROC_COLS}`,
    [txt(b.nome) ?? s.nome, tipo, espId, codigo, s.valor]);
  await auditar(db, u, 'CRIAR', 'procedimento', r.id, `Adicionou ao catálogo: ${codigo} ${r.nome}`, undefined, r);
  return r;
}

export async function atualizarProcedimento(db: Db, u: Usuario, id: number, b: Row) {
  exigir(u, 'catalogo.gerenciar');
  const [p] = await db.query(`SELECT ${PROC_COLS} FROM procedimento pr WHERE pr.id = $1`, [id]);
  if (!p) throw new HttpErr(404, 'Procedimento não encontrado');
  // Valor informado pelo gestor fica "manual" (a sincronização SIGTAP não sobrescreve);
  // valorManual=false volta a seguir o valor oficial do SIGTAP.
  let valor = b.valor !== undefined ? Number(b.valor) : p.valor;
  let manual: boolean = b.valor !== undefined ? true : p.valorManual;
  if (b.valorManual === false) {
    const [s] = await db.query<{ valor: number }>(`SELECT valor::float AS valor FROM sigtap WHERE codigo = $1`, [p.sigtapCodigo]);
    valor = s?.valor ?? valor;
    manual = false;
  }
  if (!isFinite(valor) || valor < 0) throw new HttpErr(400, 'Valor inválido');
  const [r] = await db.query(
    `UPDATE procedimento pr SET nome = $2, especialidade_id = $3, tipo = $4, valor = $5, valor_manual = $6 WHERE id = $1
     RETURNING ${PROC_COLS}`,
    [id, txt(b.nome) ?? p.nome, int(b.especialidadeId) ?? p.especialidadeId,
      ['CIRURGIA', 'CONSULTA', 'EXAME', 'OUTRO'].includes(String(b.tipo)) ? b.tipo : p.tipo, valor, manual]);
  await auditar(db, u, 'ALTERAR', 'procedimento', id, `Alterou procedimento do catálogo: ${r.nome}`, p, r);
  return r;
}

// ---------- SIGTAP oficial (web service SOAP) ----------
async function oficial(codigo: string, cred: CredenciaisSigtap) {
  try {
    return await detalharProcedimentoOficial(codigo, cred);
  } catch (e) {
    if (e instanceof SigtapIndisponivel) throw new HttpErr(502, e.message);
    throw e;
  }
}

/** Compara o procedimento da base local (carga mensal) com o SIGTAP oficial, ao vivo. */
export async function conferirSigtap(db: Db, u: Usuario, codigo: string, cred: CredenciaisSigtap) {
  exigir(u, 'sigtap.ver');
  const c = so(codigo);
  const [local] = await db.query(
    `SELECT codigo, nome, valor::float AS valor, valor_ambulatorial::float AS "valorAmbulatorial",
       valor_hospitalar::float AS "valorHospitalar", to_json(instrumentos) AS instrumentos, competencia
     FROM sigtap WHERE codigo = $1`, [c]); // to_json: o driver do Worker devolve text[] como texto
  const of = await oficial(c, cred);
  if (!of && !local) throw new HttpErr(404, 'Procedimento não existe no SIGTAP');
  const divergencias: string[] = [];
  if (of && local) {
    if (of.nome !== local.nome) divergencias.push('nome');
    if (Math.abs(of.valorAmbulatorial - local.valorAmbulatorial) > 0.005) divergencias.push('valor ambulatorial');
    if (Math.abs(of.valorHospitalar - local.valorHospitalar) > 0.005) divergencias.push('valor hospitalar');
    if ([...of.instrumentos].sort().join() !== [...(local.instrumentos ?? [])].sort().join()) divergencias.push('instrumentos');
  } else divergencias.push(of ? 'ausente na base local' : 'não existe mais no SIGTAP');
  return { local: local ?? null, oficial: of, divergencias, consultadoEm: new Date().toISOString() };
}

/** Grava os dados oficiais na tabela local e, se o valor não for manual, no catálogo. */
async function aplicarOficial(db: Db, procId: number, of: ProcedimentoOficial) {
  await db.query(
    `UPDATE sigtap SET nome = $2, valor = $3, valor_ambulatorial = $4, valor_hospitalar = $5,
       instrumentos = coalesce(string_to_array(nullif($6, ''), ','), '{}') WHERE codigo = $1`,
    [of.codigo, of.nome, of.valor, of.valorAmbulatorial, of.valorHospitalar, of.instrumentos.join(',')]);
  const [r] = await db.query<{ antes: number; depois: number }>(
    `WITH antes AS (SELECT valor::float AS v FROM procedimento WHERE id = $1)
     UPDATE procedimento SET valor = CASE WHEN valor_manual THEN valor ELSE $2 END, sigtap_sync_em = now(), sigtap_status = 'OK'
     WHERE id = $1 RETURNING (SELECT v FROM antes) AS antes, valor::float AS depois`, [procId, of.valor]);
  return r;
}

/**
 * Atualiza o catálogo do município pelo SIGTAP oficial (SOAP), começando pelos procedimentos conferidos há mais tempo.
 * `limite` existe por causa do Worker free (máx. 50 requisições externas por execução): a rotina diária completa o ciclo.
 */
export async function sincronizarCatalogo(db: Db, u: Usuario | null, cred: CredenciaisSigtap, limite = 40) {
  if (u) exigir(u, 'catalogo.gerenciar');
  const procs = await db.query<{ id: number; nome: string; sigtap_codigo: string }>(
    `SELECT id, nome, sigtap_codigo FROM procedimento ORDER BY sigtap_sync_em NULLS FIRST, id LIMIT $1`, [limite]);
  const alterados: { procedimento: string; codigo: string; antes: number; depois: number }[] = [];
  const naoEncontrados: string[] = [];
  const erros: string[] = [];
  for (const p of procs) {
    try {
      const of = await detalharProcedimentoOficial(p.sigtap_codigo, cred);
      if (!of) {
        naoEncontrados.push(`${p.sigtap_codigo} ${p.nome}`);
        await db.query(`UPDATE procedimento SET sigtap_sync_em = now(), sigtap_status = 'NAO_ENCONTRADO' WHERE id = $1`, [p.id]);
        continue;
      }
      const r = await aplicarOficial(db, p.id, of);
      if (r && Math.abs(r.antes - r.depois) > 0.005) alterados.push({ procedimento: p.nome, codigo: p.sigtap_codigo, ...r });
    } catch (e) {
      erros.push(`${p.sigtap_codigo}: ${(e as Error).message}`);
      if (e instanceof SigtapIndisponivel) break; // serviço fora: tenta de novo na próxima rodada
    }
  }
  const [{ total }] = await db.query<{ total: number }>(`SELECT COUNT(*)::int AS total FROM procedimento`);
  const resumo = {
    em: new Date().toISOString(), origem: u ? `manual (${u.nome})` : 'rotina diária',
    verificados: procs.length - erros.length, totalCatalogo: total, alterados, naoEncontrados, erros,
  };
  await db.query(`INSERT INTO parametro (chave, valor) VALUES ('sigtap_ultima_sync', $1)
    ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor`, [JSON.stringify(resumo)]);
  await auditar(db, u ?? { sub: 0, nome: 'Rotina SIGTAP', ip: null }, 'SINCRONIZAR', 'procedimento', null,
    `Sincronizou catálogo com SIGTAP: ${resumo.verificados} conferidos, ${alterados.length} valores alterados`, undefined,
    { alterados, naoEncontrados, erros });
  return resumo;
}

export async function ultimaSincronizacao(db: Db, u: Usuario) {
  exigir(u, 'sigtap.ver');
  const [r] = await db.query<{ valor: string }>(`SELECT valor FROM parametro WHERE chave = 'sigtap_ultima_sync'`);
  return r ? JSON.parse(r.valor) : {};
}

// ---------- Fila ----------
/** Posição de cada guia aberta na fila do seu procedimento: risco primeiro, depois a 1ª data de entrada. */
const FILA_CTE = `fila AS (
  SELECT id,
    ROW_NUMBER() OVER (PARTITION BY procedimento_id ORDER BY prioridade NULLS LAST, data_entrada, criado_em, numero) AS posicao,
    COUNT(*) OVER (PARTITION BY procedimento_id) AS total_fila
  FROM guia WHERE status IN ${ABERTOS_SQL})`;

const FROM_BASE = `
  FROM guia g
  JOIN paciente p ON p.id = g.paciente_id
  JOIN procedimento pr ON pr.id = g.procedimento_id
  JOIN unidade_saude u ON u.id = g.unidade_id
  LEFT JOIN regiao_sanitaria rg ON rg.id = u.regiao_id
  LEFT JOIN prestador pt ON pt.id = g.prestador_id
  LEFT JOIN sigtap s ON s.codigo = pr.sigtap_codigo`;

const SELECT_RESUMO = `
  g.id, g.numero, p.id AS "pacienteId", p.nome AS "pacienteNome", p.cpf, to_char(p.nascimento, 'YYYY-MM-DD') AS nascimento,
  pr.nome AS procedimento, pr.tipo, pr.sigtap_codigo AS "sigtapCodigo", u.nome AS unidade, rg.nome AS regiao,
  pt.nome AS prestador, g.prioridade, g.status, g.cid, g.origem, g.regulador, (g.duplicada_de IS NOT NULL) AS duplicada,
  to_char(g.data_entrada, 'YYYY-MM-DD') AS "dataEntrada", (CURRENT_DATE - g.data_entrada) AS dias,
  (CURRENT_DATE - g.status_em::date) AS "diasSituacao",
  f.posicao::int AS posicao, f.total_fila::int AS "totalFila", g.caixa`;

const FROM_RESUMO = `${FROM_BASE} LEFT JOIN fila f ON f.id = g.id`;

export type Filtros = Record<string, string | undefined>;

/** Papéis com `escopo.unidade` (ex.: UBS) só enxergam guias da própria unidade. */
function escopo(u: Usuario, f: Filtros): Filtros {
  return pode(u, 'escopo.unidade') ? { ...f, unidadeId: String(u.unidadeId ?? -1) } : f;
}

function where(f: Filtros) {
  const cond: string[] = [];
  const args: unknown[] = [];
  const add = (sql: string, v: unknown) => { args.push(v); cond.push(sql.split('?').join(`$${args.length}`)); };
  const q = (f.q ?? '').trim();
  if (q) {
    const dig = so(q);
    args.push(q);
    const a = args.length;
    const parts = [`unaccent(lower(p.nome)) LIKE '%' || unaccent(lower($${a})) || '%'`, `g.numero ILIKE '%' || $${a} || '%'`];
    if (dig.length >= 3) { args.push(dig); parts.push(`p.cpf LIKE $${args.length} || '%'`, `p.cns LIKE $${args.length} || '%'`); }
    cond.push(`(${parts.join(' OR ')})`);
  }
  if (int(f.procedimentoId)) add('g.procedimento_id = ?', int(f.procedimentoId));
  if (int(f.especialidadeId)) add('pr.especialidade_id = ?', int(f.especialidadeId));
  if (f.tipo) add('pr.tipo = ?', f.tipo);
  if (int(f.unidadeId) !== undefined) add('g.unidade_id = ?', int(f.unidadeId));
  if (int(f.regiaoId)) add('u.regiao_id = ?', int(f.regiaoId));
  if (int(f.prestadorId)) add('g.prestador_id = ?', int(f.prestadorId));
  if (f.prioridade === 'sem') cond.push('g.prioridade IS NULL');
  else if (int(f.prioridade)) add('g.prioridade = ?', int(f.prioridade));
  if (f.cid) add(`g.cid LIKE ? || '%'`, cidCod(f.cid));
  if (f.instrumento) add('? = ANY(s.instrumentos)', f.instrumento);
  if (f.origem) add('g.origem = ?', f.origem);
  if (f.status) {
    const lista = f.status === 'ABERTOS' ? ABERTOS : f.status.split(',');
    if (!lista.every((s) => (STATUS as readonly string[]).includes(s))) throw new HttpErr(400, 'Status inválido');
    // Lista como texto: o driver do Worker (postgres.js sem fetch_types) não serializa arrays.
    add(`g.status = ANY(string_to_array(?, ','))`, lista.join(','));
  }
  if (int(f.dias)) add(`g.data_entrada >= CURRENT_DATE - ?::int`, int(f.dias));
  if (f.de) add('g.data_entrada >= ?::date', f.de);
  if (f.ate) add('g.data_entrada <= ?::date', f.ate);
  if (f.caixa) add(`g.caixa ILIKE '%' || ? || '%'`, f.caixa.trim());
  if (int(f.idadeMin) !== undefined) add(`date_part('year', age(p.nascimento)) >= ?`, int(f.idadeMin));
  if (int(f.idadeMax) !== undefined) add(`date_part('year', age(p.nascimento)) <= ?`, int(f.idadeMax));
  if (int(f.esperaMin)) add('(CURRENT_DATE - g.data_entrada) >= ?', int(f.esperaMin));
  return { sql: cond.length ? 'WHERE ' + cond.join(' AND ') : '', args };
}

export async function listar(db: Db, u: Usuario, filtros: Filtros, exportar = false) {
  exigir(u, 'fila.ver', 'paciente.ver');
  const f = escopo(u, filtros);
  const page = Math.max(1, int(f.page) ?? 1);
  const size = exportar ? 100000 : Math.min(200, Math.max(1, int(f.size) ?? 25));
  const { sql, args } = where(f);
  const ordem = f.ordem === 'recentes'
    ? 'g.criado_em DESC'
    : f.ordem === 'situacao'
      ? 'g.status_em, g.data_entrada'
      : `pr.nome, (g.status NOT IN ${ABERTOS_SQL}), f.posicao NULLS LAST, g.data_entrada`;
  const rows = await db.query(
    `WITH ${FILA_CTE} SELECT ${SELECT_RESUMO}, COUNT(*) OVER()::int AS _total ${FROM_RESUMO} ${sql}
     ORDER BY ${ordem} LIMIT ${size} OFFSET ${(page - 1) * size}`, args);
  const total = rows[0]?._total ?? 0;
  rows.forEach((r) => delete r._total);
  return { items: rows, total, page, size };
}

export async function buscar(db: Db, u: Usuario, q: string) {
  exigir(u, 'paciente.ver');
  if ((q ?? '').trim().length < 2) return [];
  return (await listar(db, u, { q, size: '50' })).items;
}

const PAC_COLS = `id, nome, cpf, cns, to_char(nascimento, 'YYYY-MM-DD') AS nascimento, telefone, nome_mae AS "nomeMae"`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (id: string, msg: string) => { if (!UUID.test(id)) throw new HttpErr(404, msg); return id; };

export async function pacientePorDoc(db: Db, u: Usuario, doc: string) {
  exigir(u, 'guia.cadastrar');
  const d = so(doc);
  if (d.length < 11) return null;
  const [p] = await db.query(`SELECT ${PAC_COLS} FROM paciente WHERE ${d.length === 15 ? 'cns' : 'cpf'} = $1`, [d]);
  return p ?? null;
}

export async function paciente(db: Db, u: Usuario, id: string) {
  exigir(u, 'paciente.ver');
  uuid(id, 'Paciente não encontrado');
  const [p] = await db.query(`SELECT ${PAC_COLS} FROM paciente WHERE id = $1`, [id]);
  if (!p) throw new HttpErr(404, 'Paciente não encontrado');
  const { sql, args } = where(escopo(u, {}));
  const guias = await db.query(
    `WITH ${FILA_CTE} SELECT ${SELECT_RESUMO} ${FROM_RESUMO} ${sql ? sql + ' AND' : 'WHERE'} p.id = $${args.length + 1}
     ORDER BY (g.status NOT IN ${ABERTOS_SQL}), g.data_entrada DESC`, [...args, id]);
  if (pode(u, 'escopo.unidade') && !guias.length) throw new HttpErr(404, 'Paciente não encontrado');
  // LGPD: todo acesso à ficha com dados pessoais fica registrado.
  await auditar(db, u, 'VISUALIZAR', 'paciente', id, `Abriu a ficha de ${p.nome}`);
  return { paciente: p, guias };
}

export async function detalhe(db: Db, u: Usuario, id: string, segredo: string) {
  exigir(u, 'paciente.ver', 'guia.regular');
  uuid(id, 'Guia não encontrada');
  const { sql, args } = where(escopo(u, {}));
  const [g] = await db.query(
    `WITH ${FILA_CTE} SELECT ${SELECT_RESUMO}, g.medico, g.anexo_url AS "anexoUrl", g.duplicada_de AS "duplicadaDe",
       to_char(g.data_solicitacao, 'YYYY-MM-DD') AS "dataSolicitacao", e.nome AS especialidade, c.nome AS "cidNome",
       g.regulado_em AS "reguladoEm", g.prestador_id AS "prestadorId"
     ${FROM_RESUMO} JOIN especialidade e ON e.id = pr.especialidade_id LEFT JOIN cid c ON c.codigo = g.cid
     ${sql ? sql + ' AND' : 'WHERE'} g.id = $${args.length + 1}`, [...args, id]);
  if (!g) throw new HttpErr(404, 'Guia não encontrada');
  const [historico, links] = await Promise.all([
    db.query(`SELECT tipo, status, prioridade, data, usuario, observacao, justificativa FROM guia_historico
      WHERE guia_id = $1 ORDER BY data DESC`, [id]),
    db.query(`SELECT id, url, descricao, criado_em AS "criadoEm" FROM guia_link WHERE guia_id = $1 ORDER BY criado_em`, [id]),
  ]);
  g.historico = historico;
  g.links = links;
  if (g.anexoUrl?.startsWith('anexo:')) g.anexoUrl = await urlAssinada(segredo, g.anexoUrl.slice(6));
  g.anexos = await anexosDaGuia(db, id, segredo); // todas as imagens (upload + celular)
  await auditar(db, u, 'VISUALIZAR', 'guia', id, `Abriu a guia ${g.numero} (${g.pacienteNome})`);
  return g;
}

// ---------- Cadastro de guia ----------
export const MIMES: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp', 'application/pdf': 'pdf',
};
export interface Anexo { mime: string; dados: Uint8Array }

function validarLinks(v: unknown): { url: string; descricao: string | null }[] {
  let lista: unknown = v;
  if (typeof v === 'string') { try { lista = v.trim() ? JSON.parse(v) : []; } catch { throw new HttpErr(400, 'Links inválidos'); } }
  if (!Array.isArray(lista)) return [];
  return lista.map((l: any) => {
    const url = String(l?.url ?? '').trim();
    if (!/^https:\/\/\S+$/i.test(url)) throw new HttpErr(400, `Link deve começar com https://: ${url || '(vazio)'}`);
    return { url, descricao: txt(l?.descricao) };
  });
}

/**
 * Acha o paciente pelo CPF e/ou pelo CNS (o que vier) e atualiza, ou cadastra. Roda na transação da guia.
 * - CPF e CNS de pacientes diferentes: 409 (não junta cadastros às cegas).
 * - Paciente achado só pelo CNS ganha o CPF informado; o CNS informado substitui o anterior.
 */
async function resolverPaciente(tx: Db, p: { nome: string; cpf: string | null; cns: string | null; nascimento: string; telefone: string | null; nomeMae: string | null }) {
  const [porCpf] = p.cpf ? await tx.query<{ id: string; cpf: string | null }>(`SELECT id, cpf FROM paciente WHERE cpf = $1 FOR UPDATE`, [p.cpf]) : [];
  const [porCns] = p.cns ? await tx.query<{ id: string; cpf: string | null }>(`SELECT id, cpf FROM paciente WHERE cns = $1 FOR UPDATE`, [p.cns]) : [];
  if (porCpf && porCns && porCpf.id !== porCns.id) throw new HttpErr(409, 'CPF e CNS informados pertencem a pacientes diferentes');
  if (!porCpf && porCns && porCns.cpf && p.cpf && porCns.cpf !== p.cpf) throw new HttpErr(409, 'CNS já cadastrado para outro CPF');
  const atual = porCpf ?? porCns;
  try {
    if (atual) {
      const [r] = await tx.query<{ id: string }>(
        `UPDATE paciente SET nome = $2, nascimento = $3, cpf = COALESCE(cpf, $4), cns = COALESCE($5, cns),
           telefone = COALESCE($6, telefone), nome_mae = COALESCE($7, nome_mae)
         WHERE id = $1 RETURNING id`, [atual.id, p.nome, p.nascimento, p.cpf, p.cns, p.telefone, p.nomeMae]);
      return r;
    }
    const [r] = await tx.query<{ id: string }>(
      `INSERT INTO paciente (nome, cpf, cns, nascimento, telefone, nome_mae) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [p.nome, p.cpf, p.cns, p.nascimento, p.telefone, p.nomeMae]);
    return r;
  } catch (e) {
    if ((e as { code?: string }).code === '23505') throw new HttpErr(409, 'Paciente cadastrado ao mesmo tempo por outra pessoa; tente de novo');
    throw e;
  }
}

/**
 * Cadastra a guia (entra na fila como AGUARDANDO_ANALISE). Com `rascunhoId`, confirma a revisão humana de uma guia
 * lida pela IA: usa o anexo do rascunho e marca o rascunho como CONFIRMADO na mesma transação.
 */
export async function criarGuia(db: Db, u: Usuario, body: Record<string, string>, anexo: Anexo | null, opts: { rascunhoId?: string } = {}) {
  exigir(u, 'guia.cadastrar');
  // Paciente identificado pelo CPF OU pelo CNS (basta um; regra da Regulação de 16/12/2026).
  const cpf = so(body.cpf) || null;
  if (cpf && !cpfValido(cpf)) throw new HttpErr(400, 'CPF inválido');
  const cns = so(body.cns) || null;
  if (!cpf && !cns) throw new HttpErr(400, 'Informe o CPF ou o CNS do paciente');
  if (cns && cns.length !== 15) throw new HttpErr(400, 'CNS deve ter 15 dígitos');
  if (cns && !cnsValido(cns)) throw new HttpErr(400, 'CNS inválido (dígito verificador não confere)');
  for (const k of ['nome', 'nascimento', 'unidadeId', 'procedimentoId', 'dataSolicitacao']) {
    if (!String(body[k] ?? '').trim()) throw new HttpErr(400, `Campo obrigatório: ${k}`);
  }
  const procedimentoId = int(body.procedimentoId)!;
  const cid = body.cid ? cidCod(body.cid) : null;
  if (cid && !(await db.query(`SELECT 1 FROM cid WHERE codigo = $1`, [cid])).length) throw new HttpErr(400, 'CID não encontrado no SIGTAP');
  const hoje = hojeBrasil();
  const entradaInformada = String(body.dataEntrada ?? '').trim() || hoje;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entradaInformada) || entradaInformada > hoje) throw new HttpErr(400, 'Data de entrada inválida');
  const links = validarLinks(body.links);
  const { corte_acervo: corte } = await parametros(db);

  return db.tx(async (tx) => {
    const pac = await resolverPaciente(tx, {
      nome: body.nome.trim(), cpf, cns, nascimento: body.nascimento, telefone: txt(body.telefone), nomeMae: txt(body.nomeMae),
    });
    // Duplicidade: mantém a data da PRIMEIRA entrada do paciente na fila deste procedimento (decisão da reunião).
    const [orig] = await tx.query(
      `SELECT id, to_char(data_entrada, 'YYYY-MM-DD') AS entrada FROM guia
       WHERE paciente_id = $1 AND procedimento_id = $2 AND status IN ${ABERTOS_SQL}
       ORDER BY data_entrada, criado_em LIMIT 1 FOR UPDATE`, [pac.id, procedimentoId]);
    const dataEntrada = orig && orig.entrada < entradaInformada ? orig.entrada : entradaInformada;
    let anexoUrl: string | null = null;
    let anexoId: string | null = null;
    if (opts.rascunhoId) {
      const [r] = await tx.query(`SELECT anexo_id, status FROM guia_rascunho WHERE id = $1 FOR UPDATE`, [opts.rascunhoId]);
      if (!r) throw new HttpErr(404, 'Rascunho não encontrado');
      if (r.status === 'CONFIRMADO' || r.status === 'DESCARTADO') throw new HttpErr(409, `Rascunho já ${r.status.toLowerCase()}`);
      anexoId = r.anexo_id as string;
    } else if (anexo) {
      anexoId = await gravarArquivo(tx, anexo, null); // valida formato/tamanho e grava em partes
    }
    if (anexoId) {
      anexoUrl = `anexo:${anexoId}`;
    }
    const [g] = await tx.query(
      `INSERT INTO guia (numero, paciente_id, unidade_id, procedimento_id, prestador_id, cid, prioridade, data_solicitacao,
         data_entrada, status, origem, duplicada_de, medico, caixa, anexo_url)
       VALUES ('G' || extract(year FROM CURRENT_DATE)::int || '-' || lpad(nextval('guia_numero_seq')::text, 6, '0'),
         $1, $2, $3, $4, $5, NULL, $6, $7::date, 'AGUARDANDO_ANALISE',
         CASE WHEN $7::date < $8::date THEN 'ACERVO' ELSE 'DIGITAL' END, $9, $10, $11, $12)
       RETURNING id, to_char(data_entrada, 'YYYY-MM-DD') AS "dataEntrada"`,
      [pac.id, int(body.unidadeId), procedimentoId, int(body.prestadorId) ?? null, cid, body.dataSolicitacao, dataEntrada,
        corte ?? '2026-12-01', orig?.id ?? null, txt(body.medico), txt(body.caixa), anexoUrl]);
    for (const l of links) await tx.query(`INSERT INTO guia_link (guia_id, url, descricao) VALUES ($1, $2, $3)`, [g.id, l.url, l.descricao]);
    if (anexoId) {
      await tx.query(`INSERT INTO guia_anexo (guia_id, anexo_id, descricao, origem, usuario) VALUES ($1, $2, $3, 'UPLOAD', $4)`,
        [g.id, anexoId, opts.rascunhoId ? 'Guia lida por IA' : 'Guia digitalizada', u.nome]);
    }
    // Fotos tiradas pelo celular (QR code) durante o cadastro entram na guia nova.
    const fotosCelular = body.capturaId ? await vincularCaptura(tx, u, body.capturaId, g.id) : 0;
    const origemTxt = opts.rascunhoId ? 'Guia lida por IA e conferida' : 'Guia digitalizada';
    await tx.query(`INSERT INTO guia_historico (guia_id, status, usuario, observacao) VALUES ($1, 'AGUARDANDO_ANALISE', $2, $3)`,
      [g.id, u.nome, orig ? `${origemTxt} (duplicidade: mantida a entrada de ${dataEntrada})` : origemTxt]);
    if (opts.rascunhoId) {
      await tx.query(`UPDATE guia_rascunho SET status = 'CONFIRMADO', guia_id = $2, confirmado_por = $3, confirmado_em = now()
        WHERE id = $1`, [opts.rascunhoId, g.id, u.sub]);
    }
    await auditar(tx, u, 'CRIAR', 'guia', g.id, `${opts.rascunhoId ? 'Conferiu e cadastrou' : 'Digitalizou'} guia de ${body.nome.trim()}${orig ? ' (duplicidade)' : ''}`, undefined,
      { pacienteId: pac.id, procedimentoId, unidadeId: int(body.unidadeId), cid, dataEntrada, links: links.length, anexo: !!anexoId,
        rascunhoId: opts.rascunhoId ?? null, fotosCelular });
    return { id: g.id as string, duplicada: !!orig, dataEntrada: g.dataEntrada as string };
  });
}

export async function adicionarLink(db: Db, u: Usuario, id: string, b: Row) {
  exigir(u, 'guia.anexar');
  uuid(id, 'Guia não encontrada');
  const [l] = validarLinks([b]);
  const [r] = await db.query(`INSERT INTO guia_link (guia_id, url, descricao) SELECT id, $2, $3 FROM guia WHERE id = $1
    RETURNING id, url, descricao, criado_em AS "criadoEm"`, [id, l.url, l.descricao]);
  if (!r) throw new HttpErr(404, 'Guia não encontrada');
  await auditar(db, u, 'CRIAR', 'guia_link', id, `Adicionou link de exame: ${l.descricao ?? l.url}`, undefined, r);
  return r;
}

export async function removerLink(db: Db, u: Usuario, id: string, linkId: string) {
  exigir(u, 'guia.anexar');
  uuid(id, 'Guia não encontrada'); uuid(linkId, 'Link não encontrado');
  const [antes] = await db.query(`DELETE FROM guia_link WHERE id = $1 AND guia_id = $2 RETURNING id, url, descricao`, [linkId, id]);
  if (antes) await auditar(db, u, 'EXCLUIR', 'guia_link', id, `Removeu link de exame: ${antes.descricao ?? antes.url}`, antes);
  return { ok: true };
}

// ---------- Regulação ----------
type Acao = 'APROVAR' | 'DEVOLVER' | 'INDEFERIR' | 'PRIORIDADE';

/**
 * Módulo do regulador: definir/alterar prioridade (justificativa obrigatória ao alterar), aprovar (→ aguardando vaga),
 * devolver (pendência; não perde o lugar) ou indeferir. Tudo registrado com o nome do regulador.
 */
export async function regular(db: Db, u: Usuario, id: string, b: Row) {
  exigir(u, 'guia.regular');
  uuid(id, 'Guia não encontrada');
  const acao = String(b.acao ?? '') as Acao;
  if (!['APROVAR', 'DEVOLVER', 'INDEFERIR', 'PRIORIDADE'].includes(acao)) throw new HttpErr(400, 'Ação inválida');
  const justificativa = txt(b.justificativa);
  const novaPrio = b.prioridade === undefined || b.prioridade === null || b.prioridade === '' ? undefined : int(b.prioridade);
  if (novaPrio !== undefined && (novaPrio < 1 || novaPrio > PRIORIDADE_MAX)) throw new HttpErr(400, 'Prioridade inválida');

  return db.tx(async (tx) => {
    const [g] = await tx.query(`SELECT status, prioridade FROM guia WHERE id = $1 FOR UPDATE`, [id]);
    if (!g) throw new HttpErr(404, 'Guia não encontrada');
    if (!ABERTOS.includes(g.status)) throw new HttpErr(409, 'Guia já saiu da fila de regulação');
    let prioridade: number | null = g.prioridade;

    if (novaPrio !== undefined && novaPrio !== g.prioridade) {
      if (g.prioridade !== null && !justificativa) throw new HttpErr(400, 'Justificativa obrigatória para reclassificar');
      prioridade = novaPrio;
      await tx.query(`UPDATE guia SET prioridade = $2, regulador = $3, regulado_em = now() WHERE id = $1`, [id, prioridade, u.nome]);
      await tx.query(
        `INSERT INTO guia_historico (guia_id, tipo, status, prioridade, usuario, justificativa) VALUES ($1, 'PRIORIDADE', $2, $3, $4, $5)`,
        [id, g.status, prioridade, u.nome, justificativa ?? (g.prioridade === null ? 'Classificação inicial' : null)]);
    } else if (acao === 'PRIORIDADE') {
      throw new HttpErr(400, 'Informe a nova prioridade');
    }

    const registrar = (status: string) => auditar(tx, u, 'REGULAR', 'guia', id,
      `${acao === 'PRIORIDADE' ? 'Classificou risco' : acao === 'APROVAR' ? 'Aprovou' : acao === 'DEVOLVER' ? 'Devolveu' : 'Indeferiu'} guia`
        + `${justificativa ? `: ${justificativa}` : ''}`,
      { status: g.status, prioridade: g.prioridade }, { status, prioridade });
    if (acao === 'PRIORIDADE') { await registrar(g.status); return { ok: true, status: g.status, prioridade }; }
    const para: Status = acao === 'APROVAR' ? 'AGUARDANDO_VAGA' : acao === 'DEVOLVER' ? 'DEVOLVIDO' : 'INDEFERIDO';
    if (acao === 'APROVAR' && g.status !== 'AGUARDANDO_ANALISE') throw new HttpErr(409, 'Só guias em análise podem ser aprovadas');
    if (acao === 'APROVAR' && prioridade === null) throw new HttpErr(400, 'Defina a prioridade antes de aprovar');
    if (acao !== 'APROVAR' && !justificativa) throw new HttpErr(400, 'Motivo obrigatório');
    if (g.status === para) throw new HttpErr(409, 'Guia já está nessa situação');
    await tx.query(`UPDATE guia SET status = $2, status_em = now(), regulador = $3, regulado_em = now() WHERE id = $1`, [id, para, u.nome]);
    await tx.query(`INSERT INTO guia_historico (guia_id, status, prioridade, usuario, observacao) VALUES ($1, $2, $3, $4, $5)`,
      [id, para, prioridade, u.nome, justificativa]);
    await registrar(para);
    return { ok: true, status: para, prioridade };
  });
}

/** Transições fora da regulação: reenviar pendência, agendar, remarcar, encerrar. */
export async function mudarStatus(db: Db, u: Usuario, id: string, b: Row) {
  uuid(id, 'Guia não encontrada');
  const para = String(b.status ?? '') as Status;
  if (!(STATUS as readonly string[]).includes(para)) throw new HttpErr(400, 'Status inválido');
  return db.tx(async (tx) => {
    const [g] = await tx.query(`SELECT status, prioridade FROM guia WHERE id = $1 FOR UPDATE`, [id]);
    if (!g) throw new HttpErr(404, 'Guia não encontrada');
    if (g.status === para) return { ok: true };
    const t = TRANSICOES.find((x) => x.de === g.status && x.para === para);
    if (!t) throw new HttpErr(409, `Mudança de ${g.status} para ${para} não permitida (use o módulo de regulação)`);
    exigir(u, t.perm);
    await tx.query(`UPDATE guia SET status = $2, status_em = now() WHERE id = $1`, [id, para]);
    await tx.query(`INSERT INTO guia_historico (guia_id, status, prioridade, usuario, observacao) VALUES ($1, $2, $3, $4, $5)`,
      [id, para, g.prioridade, u.nome, txt(b.observacao)]);
    await auditar(tx, u, 'STATUS', 'guia', id, `Mudou situação para ${para}${txt(b.observacao) ? `: ${txt(b.observacao)}` : ''}`,
      { status: g.status }, { status: para });
    return { ok: true };
  });
}

// ---------- Painel, alertas, financeiro ----------
export async function dashboard(db: Db, u: Usuario, f: Filtros) {
  exigir(u, 'painel.ver');
  const filtro = escopo(u, { especialidadeId: f.especialidadeId, tipo: f.tipo, regiaoId: f.regiaoId, dias: f.dias });
  const { sql, args } = where({ ...filtro, status: 'ABERTOS' });
  const base = `${FROM_BASE} ${sql}`;
  const fs = where(filtro);
  const [[k], porProc, porTipoRows, porStatus, porRegiao, topCid, serie] = await Promise.all([
    db.query(`SELECT COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE pr.tipo = 'CIRURGIA')::int AS cirurgias,
       COUNT(*) FILTER (WHERE g.prioridade IS NULL)::int AS "semClassificacao",
       COALESCE(ROUND(AVG(CURRENT_DATE - g.data_entrada)), 0)::int AS "esperaMedia",
       COALESCE(SUM(pr.valor), 0)::float AS custo ${base}`, args),
    db.query(`SELECT pr.id, pr.nome, pr.tipo, COUNT(*)::int AS qtd ${base} GROUP BY pr.id ORDER BY qtd DESC`, args),
    db.query(`SELECT pr.tipo, COUNT(*)::int AS qtd ${base} GROUP BY pr.tipo`, args),
    db.query(`SELECT g.status, COUNT(*)::int AS qtd ${base} GROUP BY g.status`, args),
    db.query(`SELECT COALESCE(rg.nome, 'Sem região') AS regiao, COUNT(*)::int AS qtd ${base} GROUP BY 1 ORDER BY qtd DESC`, args),
    db.query(`SELECT g.cid AS codigo, c.nome, COUNT(*)::int AS qtd ${base.replace('LEFT JOIN sigtap s', 'LEFT JOIN cid c ON c.codigo = g.cid LEFT JOIN sigtap s')}
      ${sql ? 'AND' : 'WHERE'} g.cid IS NOT NULL GROUP BY g.cid, c.nome ORDER BY qtd DESC LIMIT 10`, args),
    db.query(`WITH meses AS (
       SELECT generate_series(date_trunc('month', CURRENT_DATE) - interval '11 months', date_trunc('month', CURRENT_DATE), interval '1 month')::date AS mes)
     SELECT to_char(m.mes, 'YYYY-MM') AS mes,
       (SELECT COUNT(*)::int ${FROM_BASE} ${fs.sql ? fs.sql + ' AND' : 'WHERE'} date_trunc('month', g.data_entrada) = m.mes) AS entradas,
       (SELECT COUNT(DISTINCT h.guia_id)::int FROM guia_historico h JOIN guia g ON g.id::text = h.guia_id
          JOIN paciente p ON p.id = g.paciente_id JOIN procedimento pr ON pr.id = g.procedimento_id
          JOIN unidade_saude u ON u.id = g.unidade_id LEFT JOIN regiao_sanitaria rg ON rg.id = u.regiao_id
          LEFT JOIN prestador pt ON pt.id = g.prestador_id LEFT JOIN sigtap s ON s.codigo = pr.sigtap_codigo
          ${fs.sql ? fs.sql + ' AND' : 'WHERE'} h.status IN ('AGENDADO','ENCERRADO') AND date_trunc('month', h.data) = m.mes) AS saidas
     FROM meses m ORDER BY m.mes`, fs.args),
  ]);
  const pct = (n: number) => (k.total ? Math.round((n / k.total) * 1000) / 10 : 0);
  const ordemTipo = ['CIRURGIA', 'CONSULTA', 'EXAME', 'OUTRO'];
  const top = porProc.filter((r) => r.tipo !== 'OUTRO').slice(0, 4)
    .sort((a, b) => ordemTipo.indexOf(a.tipo) - ordemTipo.indexOf(b.tipo) || b.qtd - a.qtd);
  const resto = k.total - top.reduce((a, r) => a + r.qtd, 0);
  const porProcedimento: { id: number | null; nome: string; qtd: number; pct: number }[] =
    top.map((r) => ({ id: r.id, nome: r.nome, qtd: r.qtd, pct: pct(r.qtd) }));
  if (resto > 0) porProcedimento.push({ id: null, nome: 'Outros procedimentos', qtd: resto, pct: pct(resto) });
  const porTipo = ordemTipo.map((t) => {
    const qtd = porTipoRows.find((r) => r.tipo === t)?.qtd ?? 0;
    return { tipo: t, qtd, pct: pct(qtd) };
  });
  return { ...k, porProcedimento, porTipo, porStatus, porRegiao, topCid, serie };
}

/** Alertas da gerência: análises e pendências paradas, reguladores sem acessar o sistema. */
export async function alertas(db: Db, u: Usuario) {
  exigir(u, 'alertas.ver');
  const p = await parametros(db);
  const dA = Number(p.alerta_analise_dias ?? 15), dP = Number(p.alerta_pendencia_dias ?? 15), dR = Number(p.alerta_regulador_dias ?? 7);
  const [[c], reguladores] = await Promise.all([
    db.query(`SELECT
        COUNT(*) FILTER (WHERE status = 'AGUARDANDO_ANALISE' AND status_em < now() - make_interval(days => $1))::int AS analise,
        COUNT(*) FILTER (WHERE status = 'DEVOLVIDO' AND status_em < now() - make_interval(days => $2))::int AS pendencias,
        COUNT(*) FILTER (WHERE status = 'AGUARDANDO_ANALISE')::int AS "emAnalise",
        COUNT(*) FILTER (WHERE status = 'DEVOLVIDO')::int AS devolvidas
      FROM guia`, [dA, dP]),
    // "Regulador" = qualquer usuário ativo cujo papel tenha a permissão de regular.
    db.query(`SELECT u.id, u.nome, u.ultimo_acesso AS "ultimoAcesso" FROM usuario u
      JOIN papel_permissao pp ON pp.papel_id = u.papel_id AND pp.permissao = 'guia.regular'
      WHERE u.ativo AND (u.ultimo_acesso IS NULL OR u.ultimo_acesso < now() - make_interval(days => $1))
      ORDER BY u.ultimo_acesso NULLS FIRST`, [dR]),
  ]);
  return { ...c, reguladoresInativos: reguladores, dias: { analise: dA, pendencia: dP, regulador: dR } };
}

const ORC_COLS = `id, teto_mac::float AS "tetoMac", atencao_especializada::float AS "atencaoEspecializada", faec::float AS faec,
  comprometido::float AS comprometido`;

export async function financeiro(db: Db, u: Usuario) {
  exigir(u, 'financeiro.ver');
  const [[orcamento], linhas] = await Promise.all([
    db.query(`SELECT ${ORC_COLS} FROM orcamento WHERE id = 1`),
    db.query(`SELECT pr.id AS "procedimentoId", pr.nome AS procedimento, pr.sigtap_codigo AS "sigtapCodigo",
         COUNT(g.id)::int AS pacientes, pr.valor::float AS valor, (COUNT(g.id) * pr.valor)::float AS demanda
       FROM procedimento pr LEFT JOIN guia g ON g.procedimento_id = pr.id AND g.status IN ${ABERTOS_SQL}
       GROUP BY pr.id ORDER BY pacientes DESC`),
  ]);
  return { orcamento: orcamento ?? null, linhas };
}

export async function salvarOrcamento(db: Db, u: Usuario, b: Row) {
  exigir(u, 'financeiro.editar');
  const [antes] = await db.query(`SELECT ${ORC_COLS} FROM orcamento WHERE id = 1`);
  const v: number[] = [];
  for (const campo of ['tetoMac', 'atencaoEspecializada', 'faec', 'comprometido']) {
    const n = Number(b[campo]);
    if (!isFinite(n) || n < 0) throw new HttpErr(400, `Valor inválido: ${campo}`);
    v.push(n);
  }
  const [o] = await db.query(`INSERT INTO orcamento (id, teto_mac, atencao_especializada, faec, comprometido) VALUES (1, $1, $2, $3, $4)
     ON CONFLICT (id) DO UPDATE SET teto_mac = $1, atencao_especializada = $2, faec = $3, comprometido = $4
     RETURNING ${ORC_COLS}`, v);
  await auditar(db, u, 'ALTERAR', 'orcamento', 1, 'Alterou o orçamento municipal', antes, o);
  return o;
}

// ---------- Exportação CSV (";" + BOM, abre direto no Excel pt-BR) ----------
const csv = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function exportarCsv(db: Db, u: Usuario, f: Filtros) {
  exigir(u, 'relatorio.exportar');
  const { items } = await listar(db, u, f, true);
  const filtros = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== ''));
  await auditar(db, u, 'EXPORTAR', 'guia', null, `Exportou relatório com ${items.length} guias`, undefined, { filtros });
  const cols: [string, (g: Row) => unknown][] = [
    ['Posição', (g) => g.posicao], ['Nº guia', (g) => g.numero], ['Paciente', (g) => g.pacienteNome], ['CPF', (g) => g.cpf],
    ['Procedimento', (g) => g.procedimento], ['SIGTAP', (g) => g.sigtapCodigo], ['CID', (g) => g.cid],
    ['Unidade solicitante', (g) => g.unidade], ['Região', (g) => g.regiao], ['Prestador', (g) => g.prestador],
    ['Prioridade', (g) => PRIORIDADE_NOME[g.prioridade] ?? 'Sem classificação'], ['Entrada', (g) => g.dataEntrada],
    ['Dias', (g) => g.dias], ['Status', (g) => g.status], ['Regulador', (g) => g.regulador], ['Origem', (g) => g.origem],
    ['Caixa', (g) => g.caixa],
  ];
  return '﻿' + [cols.map(([h]) => csv(h)).join(';'), ...items.map((g) => cols.map(([, fn]) => csv(fn(g))).join(';'))].join('\r\n');
}

// ---------- Anexos: URL assinada (1h), pois <img>/<a> não mandam o Bearer ----------
async function hmac(segredo: string, msg: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function urlAssinada(segredo: string, anexoId: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `/api/anexos/${exp}.${await hmac(segredo, `${exp}/${anexoId}`)}/${anexoId}`;
}

export async function lerAnexo(db: Db, segredo: string, assinatura: string, anexoId: string) {
  const [exp, sig] = assinatura.split('.');
  if (!exp || !sig || Number(exp) < Date.now() / 1000 || sig !== (await hmac(segredo, `${exp}/${anexoId}`))) {
    throw new HttpErr(403, 'Link expirado');
  }
  const a = await lerConteudo(db, anexoId); // remonta arquivos gravados em partes
  if (!a) throw new HttpErr(404, 'Anexo não encontrado');
  return a;
}
