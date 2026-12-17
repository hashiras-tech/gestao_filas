import request from 'supertest';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';

/** O token de integração autentica na API, mas só para consultas. */
describe('HTTP: token de integração (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  let token: string;
  let id: string;
  let tokenGestor: string;

  beforeAll(async () => {
    amb = await criarAmbiente();
    http = request(amb.app.getHttpServer());
    await amb.fx.usuarioNoBanco({ papel: 'GESTOR', login: 'tok.gestor' });
    const assistente = await amb.fx.usuarioNoBanco({ papel: 'REGULADOR', login: 'tok.assistente' });
    tokenGestor = (await http.post('/api/auth/login').send({ login: 'tok.gestor', senha: 'senha-forte-123' })).body.token;
    const r = await http.post('/api/tokens-integracao').set('Authorization', `Bearer ${tokenGestor}`).send({ usuarioId: assistente.id, nome: 'Open WebUI' }).expect(201);
    token = r.body.token;
    id = r.body.id;
  });
  afterAll(() => amb.fechar());

  const com = (t: string) => ({ Authorization: `Bearer ${t}` });

  it('consulta como o usuário dono (permissões dele)', async () => {
    const eu = await http.get('/api/auth/eu').set(com(token)).expect(200);
    expect(eu.body.permissoes).toEqual(expect.arrayContaining(['mcp.usar', 'guia.regular']));
    await http.get('/api/sigtap?q=x').set(com(token)).expect(200);
  });

  it('não usa sessão no servidor: não cai por inatividade nem pelo limite de 8 h', async () => {
    const inicio = amb.relogio.instante;
    amb.relogio.instante = new Date(inicio.getTime() + 9 * 3_600_000);
    try {
      const eu = await http.get('/api/auth/eu').set(com(token)).expect(200);
      expect(eu.body.inatividadeMin).toBeNull();
      const sessao = await http.get('/api/auth/eu').set(com(tokenGestor)).expect(401);
      expect(sessao.body.message).toBe('Sessão expirada: entre novamente');
    } finally {
      amb.relogio.instante = inicio;
    }
  });

  it('registra uso de ferramenta de IA (única escrita permitida)', async () => {
    await http.post('/api/auditoria/ferramentas-ia').set(com(token)).send({ ferramenta: 'buscar_cid', argumentos: ['texto'], perfil: 'SEM_PII' }).expect(201);
  });

  it('qualquer outra escrita: 403, mesmo com a permissão no papel', async () => {
    const r = await http.post('/api/guias/00000000-0000-4000-8000-000000000000/regulacao').set(com(token)).send({ acao: 'APROVAR' }).expect(403);
    expect(r.body.message).toBe('Token de integração só permite consultas');
    await http.post('/api/tokens-integracao').set(com(token)).send({ nome: 'outro' }).expect(403);
  });

  it('a lista não mostra o segredo; revogado deixa de funcionar na hora', async () => {
    const l = await http.get('/api/tokens-integracao').query({ usuarioId: '' }).set(com(tokenGestor)).expect(200);
    expect(JSON.stringify(l.body)).not.toContain(token);
    await http.delete(`/api/tokens-integracao/${id}`).set(com(tokenGestor)).expect(200);
    const r = await http.get('/api/auth/eu').set(com(token)).expect(401);
    expect(r.body.message).toBe('Token de integração inválido, expirado ou revogado');
  });
});
