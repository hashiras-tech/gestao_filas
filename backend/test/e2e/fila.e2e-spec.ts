import request from 'supertest';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';

/**
 * Fiação HTTP do lado de leitura da fila (sem transação revertida: dados únicos no banco descartável da execução).
 */
describe('HTTP: fila, pacientes e painel (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  let token: string;
  let tokenUbs: string;
  let campos: Record<string, unknown>;
  let guia: { id: string; pacienteId: string; numero: string };

  const login = async (l: string) => (await http.post('/api/auth/login').send({ login: l, senha: 'senha-forte-123' }).expect(200)).body.token as string;
  const get = (url: string, t = token) => http.get(url).set('Authorization', `Bearer ${t}`);

  beforeAll(async () => {
    amb = await criarAmbiente();
    http = request(amb.app.getHttpServer());
    await amb.fx.usuarioNoBanco({ papel: 'GESTOR', login: 'e2e.fila.gestor' });
    token = await login('e2e.fila.gestor');
    const outraUnidade = await amb.fx.unidade();
    await amb.fx.usuarioNoBanco({ papel: 'UBS', login: 'e2e.fila.ubs', unidadeId: outraUnidade.id });
    tokenUbs = await login('e2e.fila.ubs');

    campos = await amb.fx.camposDeGuia({ nome: 'Paciente E2E Fila' });
    const req = http.post('/api/guias').set('Authorization', `Bearer ${token}`);
    for (const [k, v] of Object.entries(campos)) req.field(k, String(v));
    const r = await req.attach('anexo', Buffer.from('%PDF-1.4 fila e2e'), { filename: 'guia.pdf', contentType: 'application/pdf' }).expect(201);
    const lista = await get(`/api/guias?procedimentoId=${campos.procedimentoId}`).expect(200);
    guia = { id: r.body.id, pacienteId: lista.body.items[0].pacienteId, numero: lista.body.items[0].numero };
  });
  afterAll(() => amb.fechar());

  it('GET /guias: página com itens, total e posição', async () => {
    const r = await get(`/api/guias?procedimentoId=${campos.procedimentoId}&size=10`).expect(200);
    expect(r.body).toMatchObject({ total: 1, page: 1, size: 10 });
    expect(r.body.items[0]).toMatchObject({ id: guia.id, pacienteNome: 'Paciente E2E Fila', posicao: 1, totalFila: 1, dataEntrada: '2026-12-14' });
    const erro = await get('/api/guias?status=SUMIU').expect(400);
    expect(erro.body).toEqual({ statusCode: 400, message: 'Status inválido' });
  });

  it('GET /guias/export: CSV com cabeçalhos de download (rota não confundida com :id)', async () => {
    const r = await get(`/api/guias/export?procedimentoId=${campos.procedimentoId}`).expect(200);
    expect(r.headers['content-type']).toBe('text/csv; charset=utf-8');
    expect(r.headers['content-disposition']).toBe('attachment; filename="relatorio-fila.csv"');
    const linhas = r.text.replace(/^﻿/, '').split('\r\n');
    expect(linhas[0]).toMatch(/^Posição;Nº guia;Paciente;/);
    expect(linhas).toHaveLength(2);
    expect(linhas[1]).toContain(`;${guia.numero};Paciente E2E Fila;`);
  });

  it('GET /guias/:id: detalhe com anexoUrl assinada que baixa o arquivo', async () => {
    const r = await get(`/api/guias/${guia.id}`).expect(200);
    expect(r.body).toMatchObject({ id: guia.id, numero: guia.numero, historico: [{ status: 'AGUARDANDO_ANALISE' }], links: [] });
    expect(r.body.historico[0].data).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(r.body.anexoUrl).toMatch(/^\/api\/anexos\/\d+\.[0-9a-f]+\/.+\.pdf$/);
    const arq = await http.get(r.body.anexoUrl).expect(200);
    expect(arq.headers['content-type']).toBe('application/pdf');
    expect(Buffer.from(arq.body).toString()).toBe('%PDF-1.4 fila e2e');
  });

  it('GET /guias/:id: id inválido ou fora do escopo = 404', async () => {
    expect((await get('/api/guias/nao-e-uuid').expect(404)).body).toEqual({ statusCode: 404, message: 'Guia não encontrada' });
    await get(`/api/guias/${guia.id}`, tokenUbs).expect(404);
    await get(`/api/pacientes/${guia.pacienteId}`, tokenUbs).expect(404);
    expect((await get(`/api/guias?procedimentoId=${campos.procedimentoId}`, tokenUbs).expect(200)).body.total).toBe(0);
  });

  it('pacientes: busca, documento e ficha', async () => {
    const busca = await get(`/api/pacientes/search?q=${encodeURIComponent('Paciente E2E Fila')}`).expect(200);
    expect(busca.body.map((g: { id: string }) => g.id)).toContain(guia.id);
    const doc = await get(`/api/pacientes/by-doc?doc=${campos.cpf}`).expect(200);
    expect(doc.body).toMatchObject({ id: guia.pacienteId, nome: 'Paciente E2E Fila' });
    const nada = await get('/api/pacientes/by-doc?doc=123').expect(200);
    expect(nada.text).toBe('null');
    const ficha = await get(`/api/pacientes/${guia.pacienteId}`).expect(200);
    expect(ficha.body).toMatchObject({ paciente: { id: guia.pacienteId, cpf: campos.cpf }, guias: [{ id: guia.id }] });
    expect((await get('/api/pacientes/abc').expect(404)).body.message).toBe('Paciente não encontrado');
  });

  it('GET /dashboard: formato do painel', async () => {
    const r = await get('/api/dashboard').expect(200);
    expect(Object.keys(r.body)).toEqual([
      'total', 'cirurgias', 'semClassificacao', 'esperaMedia', 'custo', 'porProcedimento', 'porTipo', 'porStatus', 'porRegiao', 'topCid', 'serie',
    ]);
    expect(r.body.total).toBeGreaterThanOrEqual(1);
    expect(r.body.serie).toHaveLength(12);
    await http.get('/api/dashboard').expect(401);
  });
});
