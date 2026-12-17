import request from 'supertest';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';

/** GET /api/auditoria por HTTP: formato da página, filtros e RBAC (dados únicos, sem transação revertida). */
describe('HTTP: auditoria (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  let gestor: string;
  let gestorId: number;
  const sufixo = Math.random().toString(36).slice(2, 8);
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const entrar = async (login: string) =>
    (await http.post('/api/auth/login').send({ login, senha: 'senha-forte-123' }).expect(200)).body.token as string;

  beforeAll(async () => {
    amb = await criarAmbiente();
    http = request(amb.app.getHttpServer());
    gestorId = (await amb.fx.usuarioNoBanco({ papel: 'GESTOR', login: `e2e.aud.${sufixo}` })).id;
    gestor = await entrar(`e2e.aud.${sufixo}`);
  });
  afterAll(() => amb.fechar());

  it('criação de usuário aparece na trilha, filtrável por entidade/id e texto, sem senha nem hash', async () => {
    const login = `e2e.aud.novo.${sufixo}`;
    const u = await http.post('/api/usuarios').set(auth(gestor)).send({ login, nome: 'Auditado', perfil: 'DIGITADOR', senha: 'segredo-123456' }).expect(201);

    const r = await http.get('/api/auditoria').query({ entidade: 'usuario', entidadeId: String(u.body.id) }).set(auth(gestor)).expect(200);
    expect(r.body).toMatchObject({ total: 1, page: 1, size: 50 });
    const [item] = r.body.items;
    expect(Object.keys(item).sort()).toEqual(
      ['id', 'em', 'usuarioId', 'usuarioNome', 'acao', 'entidade', 'entidadeId', 'resumo', 'antes', 'depois', 'ip'].sort(),
    );
    expect(item).toMatchObject({ acao: 'CRIAR', entidade: 'usuario', entidadeId: String(u.body.id), resumo: `Criou usuário ${login}`, antes: null });
    expect(new Date(item.em).toISOString()).toBe(item.em);
    expect(JSON.stringify(item)).not.toMatch(/segredo-123456|senha|\$2[aby]\$/i);

    const porTexto = await http.get('/api/auditoria').query({ q: login.toUpperCase(), size: '5' }).set(auth(gestor)).expect(200);
    expect(porTexto.body.size).toBe(5);
    expect(porTexto.body.items.map((i: { entidadeId: string }) => i.entidadeId)).toContain(String(u.body.id));

    const logins = await http.get('/api/auditoria').query({ acao: 'LOGIN', usuarioId: String(gestorId) }).set(auth(gestor)).expect(200);
    expect(logins.body.total).toBe(1);
    expect(logins.body.items[0]).toMatchObject({ usuarioId: gestorId, entidade: 'sessao', resumo: 'Entrou no sistema' });
  });

  it('erros: sem token 401, sem auditoria.ver 403, data inválida 400', async () => {
    await http.get('/api/auditoria').expect(401);
    await amb.fx.usuarioNoBanco({ papel: 'REGULADOR', login: `e2e.aud.reg.${sufixo}` });
    await http.get('/api/auditoria').set(auth(await entrar(`e2e.aud.reg.${sufixo}`))).expect(403);
    const r = await http.get('/api/auditoria').query({ de: '31/12/2026' }).set(auth(gestor)).expect(400);
    expect(r.body).toEqual({ statusCode: 400, message: 'Data inválida (use AAAA-MM-DD)' });
  });
});
