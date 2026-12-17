import request from 'supertest';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';

/** Fiação HTTP dos cadastros (sem transação revertida: dados únicos no banco descartável desta execução). */
describe('HTTP: cadastros (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  let gestor: string;
  let ubs: string;
  const sufixo = Math.random().toString(36).slice(2, 8);

  const login = async (papel: string, login: string) => {
    await amb.fx.usuarioNoBanco({ papel, login });
    return (await http.post('/api/auth/login').send({ login, senha: 'senha-forte-123' }).expect(200)).body.token as string;
  };

  beforeAll(async () => {
    amb = await criarAmbiente();
    http = request(amb.app.getHttpServer());
    gestor = await login('GESTOR', `e2e.cad.gestor.${sufixo}`);
    ubs = await login('UBS', `e2e.cad.ubs.${sufixo}`);
  });
  afterAll(() => amb.fechar());

  it('GET /meta: qualquer usuário autenticado; sem token 401', async () => {
    await http.get('/api/meta').expect(401);
    const r = await http.get('/api/meta').set('Authorization', `Bearer ${ubs}`).expect(200);
    expect(r.body).toMatchObject({ prioridadeMax: 4 });
    for (const k of ['unidades', 'especialidades', 'procedimentos', 'regioes', 'prestadores']) expect(Array.isArray(r.body[k])).toBe(true);
  });

  it('região e unidade: POST 201, PUT 200, DELETE em uso 409, DELETE 200', async () => {
    const auth = { Authorization: `Bearer ${gestor}` };
    const reg = await http.post('/api/regioes').set(auth).send({ nome: `Região e2e ${sufixo}` }).expect(201);
    expect(reg.body).toEqual({ id: expect.any(Number), nome: `Região e2e ${sufixo}` });

    const uni = await http.post('/api/unidades').set(auth).send({ nome: `UBS e2e ${sufixo}`, tipo: 'UBS', regiaoId: reg.body.id }).expect(201);
    expect(uni.body).toEqual({ id: expect.any(Number), nome: `UBS e2e ${sufixo}`, tipo: 'UBS', regiaoId: reg.body.id });
    const alt = await http.put(`/api/unidades/${uni.body.id}`).set(auth).send({ nome: `UPA e2e ${sufixo}`, tipo: 'UPA', regiaoId: reg.body.id }).expect(200);
    expect(alt.body.tipo).toBe('UPA');

    const emUso = await http.delete(`/api/regioes/${reg.body.id}`).set(auth).expect(409);
    expect(emUso.body).toEqual({
      statusCode: 409,
      message: 'Não é possível excluir: região está em uso. Desative ou altere os registros ligados a ele.',
    });
    await http.delete(`/api/unidades/${uni.body.id}`).set(auth).expect(200, { ok: true });
    await http.delete(`/api/regioes/${reg.body.id}`).set(auth).expect(200, { ok: true });
    const r = await http.delete(`/api/regioes/${reg.body.id}`).set(auth).expect(404);
    expect(r.body.message).toBe('região não encontrado(a)');
  });

  it('prestador e especialidade (duplicada devolve a existente com 201)', async () => {
    const auth = { Authorization: `Bearer ${gestor}` };
    const p = await http.post('/api/prestadores').set(auth).send({ nome: `Prestador e2e ${sufixo}`, cnpj: '' }).expect(201);
    await http.put(`/api/prestadores/${p.body.id}`).set(auth).send({ nome: `Prestador e2e ${sufixo}`, servicos: 'Cirurgia' }).expect(200);
    const erro = await http.post('/api/prestadores').set(auth).send({ nome: 'X', cnpj: '11.222.333/0001-82' }).expect(400);
    expect(erro.body.message).toBe('CNPJ inválido');
    await http.delete(`/api/prestadores/${p.body.id}`).set(auth).expect(200);

    const e = await http.post('/api/especialidades').set(auth).send({ nome: `Esp e2e ${sufixo}` }).expect(201);
    const dup = await http.post('/api/especialidades').set(auth).send({ nome: `ESP E2E ${sufixo}` }).expect(201);
    expect(dup.body).toEqual(e.body);
    await http.put(`/api/especialidades/${e.body.id}`).set(auth).send({ nome: `Esp e2e ${sufixo} B` }).expect(200);
    await http.delete(`/api/especialidades/${e.body.id}`).set(auth).expect(200);
  });

  it('erros: 400 de validação, 403 sem permissão, 404 para id não numérico', async () => {
    const auth = { Authorization: `Bearer ${gestor}` };
    expect((await http.post('/api/unidades').set(auth).send({ nome: 'X', tipo: 'CLINICA' }).expect(400)).body.message).toBe('Tipo inválido');
    expect((await http.post('/api/regioes').set(auth).send({}).expect(400)).body.message).toBe('Nome obrigatório');
    await http.post('/api/regioes').set('Authorization', `Bearer ${ubs}`).send({ nome: 'X' }).expect(403);
    await http.delete('/api/unidades/1').set('Authorization', `Bearer ${ubs}`).expect(403);
    const r = await http.put('/api/unidades/abc').set(auth).send({ nome: 'X', tipo: 'UBS' }).expect(404);
    expect(r.body).toEqual({ statusCode: 404, message: 'Não encontrado' });
    await http.delete('/api/prestadores/0').set(auth).expect(404);
    await http.delete('/api/prestadores/99999999999').set(auth).expect(404);
  });
});
