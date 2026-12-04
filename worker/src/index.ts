import { Hono, type Context } from 'hono';
import { sign, verify } from 'hono/jwt';
import postgres from 'postgres';
import { carregarUsuario, Db, HttpErr, Usuario } from '../../api/src/core/db';
import * as R from '../../api/src/core/regras';

/**
 * API no Cloudflare Workers (plano free). Só HTTP, token e conexão: as regras ficam em api/src/core,
 * as mesmas usadas pela API NestJS. Banco: Supabase via pooler em modo transação (porta 6543).
 */

type Env = { DATABASE_URL: string; JWT_SECRET: string; ASSETS: Fetcher; SIGTAP_USUARIO?: string; SIGTAP_SENHA?: string; DEBUG?: string };
const credSigtap = (env: Env) => ({ usuario: env.SIGTAP_USUARIO, senha: env.SIGTAP_SENHA });
const conectar = (url: string) => postgres(url, { prepare: false, max: 1, fetch_types: false, connect_timeout: 10 });
type Vars = { db: Db; user: Usuario };
type C = Context<{ Bindings: Env; Variables: Vars }>;

/** postgres.js → interface Db do núcleo. Uint8Array vira Buffer para ir como bytea. */
function adaptar(sql: postgres.Sql | postgres.TransactionSql): Db {
  const conv = (args: unknown[]) => args.map((a) => (a instanceof Uint8Array && !Buffer.isBuffer(a) ? Buffer.from(a) : a));
  // Uma consulta por vez na conexão: no runtime do Workers, várias consultas em paralelo
  // (Promise.all) na mesma conexão podiam travar a resposta.
  let fila: Promise<unknown> = Promise.resolve();
  const emSerie = <T>(fn: () => Promise<T>): Promise<T> => {
    const p = fila.then(fn, fn);
    fila = p.catch(() => undefined);
    return p;
  };
  return {
    query: (text, args = []) => emSerie(async () => [...(await sql.unsafe(text, conv(args) as never[]))] as never),
    tx: (fn) => (sql as postgres.Sql).begin((t) => fn(adaptar(t))) as never,
  };
}

const app = new Hono<{ Bindings: Env; Variables: Vars }>().basePath('/api');

app.onError((e, c) => {
  if (e instanceof HttpErr) return c.json({ statusCode: e.status, message: e.message }, e.status);
  console.error(e);
  // DEBUG=1 só no .dev.vars local: devolve a causa para facilitar o diagnóstico.
  return c.json({ statusCode: 500, message: 'Erro interno', ...(c.env.DEBUG ? { detalhe: String((e as Error).message) } : {}) }, 500);
});

// Conexão por requisição (Workers não compartilha sockets entre requisições).
app.use('*', async (c, next) => {
  const sql = conectar(c.env.DATABASE_URL);
  c.set('db', adaptar(sql));
  try { await next(); } finally { c.executionCtx.waitUntil(sql.end({ timeout: 2 })); }
});

const PUBLICAS = ['/api/auth/login', '/api/anexos/'];
const ipDe = (c: C) => c.req.header('cf-connecting-ip') ?? c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
// Token só identifica; papel e permissões vêm do banco a cada requisição (RBAC com revogação imediata).
app.use('*', async (c, next) => {
  if (PUBLICAS.some((p) => c.req.path.startsWith(p))) return next();
  const [tipo, token] = (c.req.header('authorization') ?? '').split(' ');
  if (tipo !== 'Bearer' || !token) throw new HttpErr(401, 'Unauthorized');
  let sub: number;
  try { sub = Number((await verify(token, c.env.JWT_SECRET, 'HS256')).sub); } catch { throw new HttpErr(401, 'Unauthorized'); }
  c.set('user', await carregarUsuario(c.get('db'), sub, ipDe(c)));
  await next();
});

const db = (c: C) => c.get('db');
const user = (c: C) => c.get('user');
const body = (c: C) => c.req.json<Record<string, any>>().catch(() => ({}) as Record<string, any>);
const idNum = (c: C) => { const n = R.int(c.req.param('id')); if (!n) throw new HttpErr(404, 'Não encontrado'); return n; };

// ---------- Auth ----------
app.post('/auth/login', async (c) => {
  const b = await body(c);
  const sub = await R.login(db(c), b.login, b.senha, ipDe(c));
  const u = await carregarUsuario(db(c), sub, ipDe(c));
  const token = await sign({ sub, exp: Math.floor(Date.now() / 1000) + 8 * 3600 }, c.env.JWT_SECRET, 'HS256');
  return c.json({ token, user: R.sessao(u) });
});
app.get('/auth/eu', (c) => c.json(R.sessao(user(c))));

// ---------- Cadastros ----------
app.get('/meta', async (c) => c.json(await R.meta(db(c))));
app.post('/unidades', async (c) => c.json(await R.salvarUnidade(db(c), user(c), await body(c)), 201));
app.put('/unidades/:id', async (c) => c.json(await R.salvarUnidade(db(c), user(c), await body(c), idNum(c))));
app.post('/regioes', async (c) => c.json(await R.salvarRegiao(db(c), user(c), await body(c)), 201));
app.put('/regioes/:id', async (c) => c.json(await R.salvarRegiao(db(c), user(c), await body(c), idNum(c))));
app.post('/prestadores', async (c) => c.json(await R.salvarPrestador(db(c), user(c), await body(c)), 201));
app.put('/prestadores/:id', async (c) => c.json(await R.salvarPrestador(db(c), user(c), await body(c), idNum(c))));
app.post('/especialidades', async (c) => c.json(await R.salvarEspecialidade(db(c), user(c), await body(c)), 201));
app.put('/especialidades/:id', async (c) => c.json(await R.salvarEspecialidade(db(c), user(c), await body(c), idNum(c))));
for (const rec of ['unidades', 'regioes', 'prestadores', 'especialidades']) {
  app.delete(`/${rec}/:id`, async (c) => c.json(await R.excluir(db(c), user(c), rec, idNum(c))));
}
app.get('/permissoes', async (c) => c.json(await R.permissoes(db(c), user(c))));
app.get('/papeis', async (c) => c.json(await R.papeis(db(c), user(c))));
app.post('/papeis', async (c) => c.json(await R.salvarPapel(db(c), user(c), await body(c)), 201));
app.put('/papeis/:id', async (c) => c.json(await R.salvarPapel(db(c), user(c), await body(c), idNum(c))));
app.delete('/papeis/:id', async (c) => c.json(await R.excluirPapel(db(c), user(c), idNum(c))));
app.get('/auditoria', async (c) => c.json(await R.consultarAuditoria(db(c), user(c), c.req.query())));
app.get('/usuarios', async (c) => c.json(await R.usuarios(db(c), user(c))));
app.post('/usuarios', async (c) => c.json(await R.salvarUsuario(db(c), user(c), await body(c)), 201));
app.put('/usuarios/:id', async (c) => c.json(await R.salvarUsuario(db(c), user(c), await body(c), idNum(c))));
app.get('/parametros', async (c) => c.json(await R.lerParametros(db(c), user(c))));
app.put('/parametros', async (c) => c.json(await R.salvarParametros(db(c), user(c), await body(c))));

// ---------- SIGTAP / CID / catálogo ----------
app.get('/sigtap', async (c) => c.json(await R.sigtap(db(c), c.req.query())));
app.get('/sigtap/grupos', async (c) => c.json(await R.sigtapGrupos(db(c))));
app.get('/sigtap/sincronizacao', async (c) => c.json(await R.ultimaSincronizacao(db(c), user(c))));
app.post('/sigtap/sincronizar', async (c) => c.json(await R.sincronizarCatalogo(db(c), user(c), credSigtap(c.env))));
app.get('/sigtap/:codigo/oficial', async (c) => c.json(await R.conferirSigtap(db(c), user(c), c.req.param('codigo'), credSigtap(c.env))));
app.get('/cid', async (c) => c.json(await R.cids(db(c), c.req.query())));
app.post('/procedimentos', async (c) => c.json(await R.adicionarProcedimento(db(c), user(c), await body(c)), 201));
app.patch('/procedimentos/:id', async (c) => c.json(await R.atualizarProcedimento(db(c), user(c), idNum(c), await body(c))));

// ---------- Painel ----------
app.get('/dashboard', async (c) => c.json(await R.dashboard(db(c), user(c), c.req.query())));
app.get('/alertas', async (c) => c.json(await R.alertas(db(c), user(c))));
app.get('/financeiro', async (c) => c.json(await R.financeiro(db(c), user(c))));
app.put('/financeiro', async (c) => c.json(await R.salvarOrcamento(db(c), user(c), await body(c))));

// ---------- Pacientes ----------
app.get('/pacientes/search', async (c) => c.json(await R.buscar(db(c), user(c), c.req.query('q') ?? '')));
app.get('/pacientes/by-doc', async (c) => c.json(await R.pacientePorDoc(db(c), user(c), c.req.query('doc') ?? '')));
app.get('/pacientes/:id', async (c) => c.json(await R.paciente(db(c), user(c), c.req.param('id'))));

// ---------- Guias ----------
app.get('/guias', async (c) => c.json(await R.listar(db(c), user(c), c.req.query())));
app.get('/guias/export', async (c) => new Response(await R.exportarCsv(db(c), user(c), c.req.query()), {
  headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="relatorio-fila.csv"' },
}));
app.get('/guias/:id', async (c) => c.json(await R.detalhe(db(c), user(c), c.req.param('id'), c.env.JWT_SECRET)));

app.post('/guias', async (c) => {
  const form = await c.req.parseBody();
  const campos: Record<string, string> = {};
  for (const [k, v] of Object.entries(form)) if (typeof v === 'string') campos[k] = v;
  const file = form.anexo instanceof File && form.anexo.size > 0 ? form.anexo : null;
  if (file && file.size > 10 * 1024 * 1024) throw new HttpErr(400, 'Anexo maior que 10 MB');
  const anexo = file ? { mime: file.type, dados: new Uint8Array(await file.arrayBuffer()) } : null;
  return c.json(await R.criarGuia(db(c), user(c), campos, anexo), 201);
});

app.post('/guias/:id/regulacao', async (c) => c.json(await R.regular(db(c), user(c), c.req.param('id'), await body(c))));
app.patch('/guias/:id/status', async (c) => c.json(await R.mudarStatus(db(c), user(c), c.req.param('id'), await body(c))));
app.post('/guias/:id/links', async (c) => c.json(await R.adicionarLink(db(c), user(c), c.req.param('id'), await body(c)), 201));
app.delete('/guias/:id/links/:linkId', async (c) =>
  c.json(await R.removerLink(db(c), user(c), c.req.param('id'), c.req.param('linkId'))));

// ---------- Anexos ----------
app.get('/anexos/:assinatura/:anexoId', async (c) => {
  const a = await R.lerAnexo(db(c), c.env.JWT_SECRET, c.req.param('assinatura'), c.req.param('anexoId'));
  return new Response(a.dados, { headers: { 'Content-Type': a.mime, 'Cache-Control': 'private, max-age=3600' } });
});

app.all('*', () => { throw new HttpErr(404, 'Not Found'); });

export default {
  fetch: app.fetch,
  /** Rotina diária (cron em wrangler.jsonc): atualiza até 40 procedimentos do catálogo pelo SIGTAP oficial. */
  async scheduled(_ev: ScheduledController, env: Env, ctx: ExecutionContext) {
    const sql = conectar(env.DATABASE_URL);
    ctx.waitUntil((async () => {
      try {
        const r = await R.sincronizarCatalogo(adaptar(sql), null, credSigtap(env));
        console.log(`SIGTAP: ${r.verificados} verificados, ${r.alterados.length} alterados, ${r.erros.length} erros`);
      } finally {
        await sql.end({ timeout: 2 });
      }
    })());
  },
} satisfies ExportedHandler<Env>;
