import { JwtService } from '@nestjs/jwt';
import { eq } from 'drizzle-orm';
import request from 'supertest';
import * as t from '../../src/shared/infrastructure/database/schema';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';
import { payloadDoJwt, tokenComSessao } from '../support/sessao';

/**
 * Usuários e papéis por HTTP, de ponta a ponta (sem transação revertida: dados únicos por execução).
 * Foco: a troca de papel/permissão vale na hora para quem já está logado (a sessão relê o banco a cada requisição).
 */
describe('HTTP: usuários, papéis e permissões (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  let gestor: string;
  const sufixo = Math.random().toString(36).slice(2, 8);
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const entrar = async (login: string, senha: string) =>
    (await http.post('/api/auth/login').send({ login, senha }).expect(200)).body.token as string;
  const papelId = async (codigo: string) =>
    ((await http.get('/api/papeis').set(auth(gestor)).expect(200)).body as { id: number; codigo: string }[]).find((p) => p.codigo === codigo)!.id;

  beforeAll(async () => {
    amb = await criarAmbiente();
    http = request(amb.app.getHttpServer());
    await amb.fx.usuarioNoBanco({ papel: 'GESTOR', login: `e2e.id.gestor.${sufixo}` });
    gestor = await entrar(`e2e.id.gestor.${sufixo}`, 'senha-forte-123');
  });
  afterAll(() => amb.fechar());

  it('cria usuário (201), ele entra com a nova senha; trocar o papel muda GET /auth/eu na hora', async () => {
    const login = `e2e.novo.${sufixo}`;
    const criado = await http
      .post('/api/usuarios')
      .set(auth(gestor))
      .send({ login: login.toUpperCase(), nome: 'Novo E2E', papelId: await papelId('DIGITADOR'), unidadeId: null, senha: 'senha-e2e-123', ativo: true })
      .expect(201);
    expect(criado.body).toEqual({
      id: expect.any(Number), login, nome: 'Novo E2E', papel: 'DIGITADOR', papelId: expect.any(Number), papelNome: 'Digitador',
      unidadeId: null, ativo: true, ultimoAcesso: null,
    });

    const token = await entrar(login, 'senha-e2e-123');
    const antes = await http.get('/api/auth/eu').set(auth(token)).expect(200);
    expect(antes.body).toMatchObject({ papel: 'DIGITADOR', perfil: 'DIGITADOR', nome: 'Novo E2E' });
    expect(antes.body.permissoes).not.toContain('guia.regular');

    const alterado = await http
      .put(`/api/usuarios/${criado.body.id}`)
      .set(auth(gestor))
      .send({ nome: 'Novo E2E', papelId: await papelId('REGULADOR'), unidadeId: null, ativo: true })
      .expect(200);
    expect(alterado.body).toMatchObject({ papel: 'REGULADOR', papelNome: 'Regulador' });

    const depois = await http.get('/api/auth/eu').set(auth(token)).expect(200);
    expect(depois.body).toMatchObject({ papel: 'REGULADOR', papelNome: 'Regulador' });
    expect(depois.body.permissoes).toContain('guia.regular');
    // senha não mudou (veio vazia)
    await entrar(login, 'senha-e2e-123');

    // desativado: o token deixa de valer
    await http.put(`/api/usuarios/${criado.body.id}`).set(auth(gestor)).send({ nome: 'Novo E2E', perfil: 'REGULADOR', ativo: false }).expect(200);
    await http.get('/api/auth/eu').set(auth(token)).expect(401);
  });

  it('lista usuários sem senha/hash; RBAC 403 para quem não gerencia', async () => {
    const r = await http.get('/api/usuarios').set(auth(gestor)).expect(200);
    expect(r.body.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.body)).not.toMatch(/senha|\$2[aby]\$/i);
    await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR', login: `e2e.dig.${sufixo}` });
    const dig = await entrar(`e2e.dig.${sufixo}`, 'senha-forte-123');
    for (const rota of ['/api/usuarios', '/api/papeis', '/api/permissoes']) {
      const negado = await http.get(rota).set(auth(dig)).expect(403);
      expect(negado.body).toEqual({ statusCode: 403, message: 'Sem permissão para esta funcionalidade' });
    }
    await http.post('/api/papeis').set(auth(dig)).send({ nome: 'X' }).expect(403);
  });

  it('erros de contrato: id não numérico 404, login repetido 409, validação 400, sem token 401', async () => {
    const nf = await http.put('/api/usuarios/abc').set(auth(gestor)).send({ nome: 'X' }).expect(404);
    expect(nf.body).toEqual({ statusCode: 404, message: 'Não encontrado' });
    await http.put('/api/usuarios/0').set(auth(gestor)).send({ nome: 'X' }).expect(404);
    await http.delete('/api/papeis/x1').set(auth(gestor)).expect(404, { statusCode: 404, message: 'Não encontrado' });
    const dup = await http
      .post('/api/usuarios')
      .set(auth(gestor))
      .send({ login: `e2e.id.gestor.${sufixo}`, nome: 'Dup', perfil: 'DIGITADOR', senha: '12345678' })
      .expect(409);
    expect(dup.body.message).toBe('Login já existe');
    const curta = await http.post('/api/usuarios').set(auth(gestor)).send({ login: `e2e.curta.${sufixo}`, nome: 'C', perfil: 'DIGITADOR', senha: '123' });
    expect(curta.status).toBe(400);
    expect(curta.body.message).toBe('Senha com no mínimo 8 caracteres');
    await http.post('/api/usuarios').set(auth(gestor)).send({ nome: 'X', ativo: 'sim' }).expect(400);
    await http.get('/api/usuarios').expect(401);
  });

  it('papel: cria (201), atribui, altera permissões (vale na hora), exclusão bloqueada em uso e liberada depois', async () => {
    const nome = `Apoio E2E ${sufixo}`;
    const codigo = `APOIO_E2E_${sufixo.toUpperCase()}`;
    const perms = await http.get('/api/permissoes').set(auth(gestor)).expect(200);
    expect(perms.body[0]).toEqual({ codigo: expect.any(String), nome: expect.any(String), grupo: expect.any(String), descricao: expect.anything() });

    const p = await http.post('/api/papeis').set(auth(gestor)).send({ nome, descricao: null, permissoes: ['fila.ver'] }).expect(201);
    expect(p.body).toEqual({ id: expect.any(Number), codigo, nome, descricao: null, sistema: false, permissoes: ['fila.ver'], usuarios: 0 });

    const login = `e2e.apoio.${sufixo}`;
    const u = await http.post('/api/usuarios').set(auth(gestor)).send({ login, nome: 'Apoio', papelId: p.body.id, senha: 'senha-apoio-1' }).expect(201);
    const token = await entrar(login, 'senha-apoio-1');
    expect((await http.get('/api/auth/eu').set(auth(token))).body.permissoes).toEqual(['fila.ver']);

    await http.put(`/api/papeis/${p.body.id}`).set(auth(gestor)).send({ nome, permissoes: ['fila.ver', 'auditoria.ver'] }).expect(200);
    expect((await http.get('/api/auth/eu').set(auth(token))).body.permissoes).toEqual(['auditoria.ver', 'fila.ver']);
    await http.get('/api/auditoria').set(auth(token)).expect(200);

    const emUso = await http.delete(`/api/papeis/${p.body.id}`).set(auth(gestor)).expect(409);
    expect(emUso.body.message).toBe('Papel em uso por 1 usuário(s): troque o papel deles antes');
    await http.put(`/api/usuarios/${u.body.id}`).set(auth(gestor)).send({ nome: 'Apoio', perfil: 'DIGITADOR' }).expect(200);
    await http.delete(`/api/papeis/${p.body.id}`).set(auth(gestor)).expect(200, { ok: true });
    const sistema = await http.delete(`/api/papeis/${await papelId('UBS')}`).set(auth(gestor)).expect(409);
    expect(sistema.body.message).toBe('Papéis padrão do sistema não podem ser excluídos');
  });
});

/**
 * Sessão no servidor por HTTP: o JWT carrega `sid` e a guarda confere a sessão a cada requisição.
 * O relógio da app é o fixo do teste: avançar o tempo simula a inatividade (e volta no fim de cada caso).
 */
describe('HTTP: sessão, inatividade e logout (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  let inicio: Date;
  const sufixo = Math.random().toString(36).slice(2, 8);
  let n = 0;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  /** Usuário novo (gravado fora de transação) e login por HTTP. */
  async function entrar() {
    const login = `e2e.sessao.${sufixo}.${++n}`;
    const u = await amb.fx.usuarioNoBanco({ papel: 'REGULADOR', login });
    const r = await http.post('/api/auth/login').set('User-Agent', 'Navegador E2E').send({ login, senha: 'senha-forte-123' }).expect(200);
    return { u, token: r.body.token as string, user: r.body.user, sid: payloadDoJwt(r.body.token).sid as string };
  }
  const avancar = (min: number) => (amb.relogio.instante = new Date(inicio.getTime() + min * 60_000));

  beforeAll(async () => {
    amb = await criarAmbiente();
    http = request(amb.app.getHttpServer());
    inicio = amb.relogio.instante;
  });
  afterEach(() => (amb.relogio.instante = inicio));
  afterAll(() => amb.fechar());

  it('login: JWT com sub e sid, sessão gravada e inatividadeMin no user e em GET /auth/eu', async () => {
    const { u, token, user, sid } = await entrar();
    expect(payloadDoJwt(token)).toMatchObject({ sub: u.id, sid: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(user).toMatchObject({ nome: u.nome, papel: 'REGULADOR', inatividadeMin: 15 });
    const eu = await http.get('/api/auth/eu').set(auth(token)).expect(200);
    expect(eu.body).toMatchObject({ nome: u.nome, inatividadeMin: 15 });
    const [s] = await amb.ctx.db.select().from(t.sessao).where(eq(t.sessao.id, sid));
    expect(s).toMatchObject({ usuarioId: u.id, agente: 'Navegador E2E', encerradaEm: null });
  });

  it('GET /auth/eu é o keep-alive: renova a atividade; parado além do limite, 401 por inatividade e depois encerrada', async () => {
    const { token, sid } = await entrar();
    avancar(10);
    await http.get('/api/auth/eu').set(auth(token)).expect(200);
    avancar(24);
    await http.get('/api/auth/eu').set(auth(token)).expect(200);
    avancar(40);
    const r = await http.get('/api/guias').set(auth(token)).expect(401);
    expect(r.body).toEqual({ statusCode: 401, message: 'Sessão expirada por inatividade' });
    const [s] = await amb.ctx.db.select().from(t.sessao).where(eq(t.sessao.id, sid));
    expect(s.motivo).toBe('INATIVIDADE');
    expect((await amb.fx.auditorias('sessao', sid)).map((a) => a.resumo)).toEqual(['Sessão encerrada por inatividade']);
    const deNovo = await http.get('/api/auth/eu').set(auth(token)).expect(401);
    expect(deNovo.body.message).toBe('Sessão encerrada: entre novamente');
  });

  it('vencida em 8 h: 401 "Sessão expirada: entre novamente"', async () => {
    const { token } = await entrar();
    avancar(8 * 60);
    const r = await http.get('/api/auth/eu').set(auth(token)).expect(401);
    expect(r.body.message).toBe('Sessão expirada: entre novamente');
  });

  it('logout: {ok:true}, o token deixa de valer na hora e fica na auditoria; outra sessão do mesmo usuário segue valendo', async () => {
    const { u, token, sid } = await entrar();
    const outra = (await http.post('/api/auth/login').send({ login: u.login, senha: 'senha-forte-123' }).expect(200)).body.token as string;
    await http.post('/api/auth/logout').set(auth(token)).expect(200, { ok: true });
    const r = await http.get('/api/auth/eu').set(auth(token)).expect(401);
    expect(r.body).toEqual({ statusCode: 401, message: 'Sessão encerrada: entre novamente' });
    await http.post('/api/auth/logout').set(auth(token)).expect(401);
    const [a] = await amb.fx.auditorias('sessao', sid);
    expect(a).toMatchObject({ acao: 'LOGOUT', usuarioId: u.id, resumo: 'Saiu do sistema' });
    await http.get('/api/auth/eu').set(auth(outra)).expect(200);
  });

  it('token assinado sem sid (ou com sid que não é uuid): 401 "Sessão inválida: entre novamente"', async () => {
    const { u } = await entrar();
    const jwt = amb.get(JwtService);
    for (const payload of [{ sub: u.id }, { sub: u.id, sid: 'nao-e-uuid' }]) {
      const r = await http.get('/api/auth/eu').set(auth(await jwt.signAsync(payload))).expect(401);
      expect(r.body).toEqual({ statusCode: 401, message: 'Sessão inválida: entre novamente' });
    }
  });

  it('helper de teste: token com sessão aberta direto no banco também autentica', async () => {
    const { u } = await entrar();
    const { token } = await tokenComSessao(amb, u.id);
    await http.get('/api/auth/eu').set(auth(token)).expect(200);
  });
});
