import { sql } from 'drizzle-orm';
import request from 'supertest';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';
import { BYTES } from '../support/captura';
import { cns, cpf } from '../support/documentos';

/**
 * Fiação HTTP de ponta a ponta (sem transação revertida: o servidor HTTP roda fora do contexto do teste).
 * Os dados ficam no banco descartável desta execução.
 */
describe('HTTP: auth + guias (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  let token: string;
  let tokenRegulador: string;
  let campos: Record<string, unknown>;

  beforeAll(async () => {
    amb = await criarAmbiente();
    http = request(amb.app.getHttpServer());
    await amb.fx.usuarioNoBanco({ papel: 'GESTOR', login: 'e2e.gestor' });
    campos = await amb.fx.camposDeGuia();
    const r = await http.post('/api/auth/login').send({ login: 'e2e.gestor', senha: 'senha-forte-123' }).expect(200);
    token = r.body.token;
    await amb.fx.usuarioNoBanco({ papel: 'REGULADOR', login: 'e2e.regulador' });
    tokenRegulador = (await http.post('/api/auth/login').send({ login: 'e2e.regulador', senha: 'senha-forte-123' }).expect(200)).body.token;
  });
  afterAll(() => amb.fechar());

  it('sem token: 401 no formato { statusCode, message }', async () => {
    const r = await http.get('/api/auth/eu').expect(401);
    expect(r.body).toEqual({ statusCode: 401, message: 'Não autenticado' });
  });

  it('token adulterado: 401', async () => {
    await http.get('/api/auth/eu').set('Authorization', `Bearer ${token}x`).expect(401);
  });

  it('login errado: 401 com mensagem genérica', async () => {
    const r = await http.post('/api/auth/login').send({ login: 'e2e.gestor', senha: 'x' }).expect(401);
    expect(r.body.message).toBe('Credenciais inválidas');
  });

  it('saúde é pública', async () => {
    await http.get('/api/saude').expect(200, { ok: true });
    await http.get('/api/saude/pronto').expect(200, { ok: true });
  });

  it('cadastra por multipart com anexo, regula e serve o anexo por URL assinada', async () => {
    const req = http.post('/api/guias').set('Authorization', `Bearer ${token}`);
    for (const [k, v] of Object.entries(campos)) req.field(k, String(v));
    const r = await req.attach('anexo', Buffer.from('%PDF-1.4 teste'), { filename: 'guia.pdf', contentType: 'application/pdf' }).expect(201);
    expect(r.body).toMatchObject({ duplicada: false, dataEntrada: '2026-12-14' });

    // RBAC: o gestor do seed não regula
    await http.post(`/api/guias/${r.body.id}/regulacao`).set('Authorization', `Bearer ${token}`).send({ acao: 'APROVAR' }).expect(403);
    await http
      .post(`/api/guias/${r.body.id}/regulacao`)
      .set('Authorization', `Bearer ${tokenRegulador}`)
      .send({ acao: 'APROVAR', prioridade: 2 })
      .expect(200, { ok: true, status: 'AGUARDANDO_VAGA', prioridade: 2 });

    const erro = await http.post(`/api/guias/${r.body.id}/regulacao`).set('Authorization', `Bearer ${tokenRegulador}`).send({ acao: 'APROVAR' });
    expect(erro.status).toBe(409);
    expect(erro.body.message).toBe('Só guias em análise podem ser aprovadas');

    const [g] = (await amb.ctx.db.execute<{ anexo_url: string }>(sql`SELECT anexo_url FROM guia WHERE id = ${r.body.id}`)).rows;
    const { AssinadorDeAnexos } = await import('../../src/shared/application/portas/anexos');
    const url = amb.get(AssinadorDeAnexos).assinar(g.anexo_url.slice(6));
    const arq = await http.get(url).expect(200);
    expect(arq.headers['content-type']).toBe('application/pdf');
    expect(arq.headers['x-content-type-options']).toBe('nosniff');
    await http.get(url.replace(/\.[0-9a-f]+\//, '.00/')).expect(403);
  });

  it('erro de validação vira 400; id inexistente 404', async () => {
    const r = await http.post('/api/guias').set('Authorization', `Bearer ${token}`).field('cpf', '123').expect(400);
    expect(r.body.message).toBe('CPF inválido');
    await http
      .patch('/api/guias/00000000-0000-4000-8000-000000000000/status')
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'AGENDADO' })
      .expect(404);
  });

  it('paciente só com CNS (sem CPF): 201, ficha e busca por documento com CPF nulo; nenhum dos dois: 400; CNS de outro CPF: 409', async () => {
    const auth = { Authorization: `Bearer ${token}` };
    const n = cns();
    const { cpf: _semCpf, ...semCpf } = await amb.fx.camposDeGuia({ cns: n, nome: 'Paciente Só CNS' });
    const req = http.post('/api/guias').set(auth);
    for (const [k, v] of Object.entries(semCpf)) req.field(k, String(v));
    const g = await req.expect(201);
    expect(g.body).toMatchObject({ duplicada: false, dataEntrada: '2026-12-14' });

    const d = await http.get(`/api/guias/${g.body.id}`).set(auth).expect(200);
    expect(d.body).toMatchObject({ pacienteNome: 'Paciente Só CNS', cpf: null });
    const doc = await http.get('/api/pacientes/by-doc').query({ doc: n }).set(auth).expect(200);
    expect(doc.body).toMatchObject({ id: d.body.pacienteId, cpf: null, cns: n });

    const nenhum = await http.post('/api/guias').set(auth).send({ ...semCpf, cns: '' }).expect(400);
    expect(nenhum.body).toEqual({ statusCode: 400, message: 'Informe o CPF ou o CNS do paciente' });

    // Completa o CPF de quem estava sem; depois, o mesmo CNS com outro CPF é conflito.
    const c = cpf();
    await http.post('/api/guias').set(auth).send({ ...semCpf, cpf: c }).expect(201);
    const conflito = await http.post('/api/guias').set(auth).send({ ...semCpf, cpf: cpf() }).expect(409);
    expect(conflito.body).toEqual({ statusCode: 409, message: 'CNS já cadastrado para outro CPF' });
  });

  it('várias imagens por guia: adiciona (multipart), aparece no detalhe, remove; erros no contrato', async () => {
    const req = http.post('/api/guias').set('Authorization', `Bearer ${token}`);
    for (const [k, v] of Object.entries(await amb.fx.camposDeGuia())) req.field(k, String(v));
    const g = await req.expect(201);
    const auth = { Authorization: `Bearer ${token}` };

    const a1 = await http
      .post(`/api/guias/${g.body.id}/anexos`)
      .set(auth)
      .field('descricao', 'Laudo')
      .attach('arquivo', BYTES.jpeg(), { filename: 'laudo.jpg', contentType: 'image/jpeg' })
      .expect(201);
    expect(a1.body).toEqual({ id: expect.any(String), anexoId: expect.stringMatching(/\.jpg$/) });
    // Regulador também anexa (guia.anexar).
    const a2 = await http
      .post(`/api/guias/${g.body.id}/anexos`)
      .set('Authorization', `Bearer ${tokenRegulador}`)
      .attach('arquivo', BYTES.pdf(), { filename: 'exame.pdf', contentType: 'application/pdf' })
      .expect(201);

    const d = await http.get(`/api/guias/${g.body.id}`).set(auth).expect(200);
    expect(d.body.anexos).toEqual([
      {
        id: a1.body.id,
        anexoId: a1.body.anexoId,
        descricao: 'Laudo',
        origem: 'UPLOAD',
        usuario: expect.any(String),
        criadoEm: expect.any(String),
        mime: 'image/jpeg',
        tamanho: BYTES.jpeg().byteLength,
        nome: 'laudo.jpg',
        url: expect.stringMatching(/^\/api\/anexos\//),
      },
      expect.objectContaining({ id: a2.body.id, descricao: null, mime: 'application/pdf', nome: 'exame.pdf' }),
    ]);
    const arq = await http.get(d.body.anexos[0].url).expect(200);
    expect(arq.headers['content-type']).toBe('image/jpeg');

    await http.delete(`/api/guias/${g.body.id}/anexos/${a1.body.id}`).set(auth).expect(200, { ok: true });
    const de_novo = await http.delete(`/api/guias/${g.body.id}/anexos/${a1.body.id}`).set(auth).expect(404);
    expect(de_novo.body).toEqual({ statusCode: 404, message: 'Anexo não encontrado' });
    expect((await http.get(`/api/guias/${g.body.id}`).set(auth).expect(200)).body.anexos).toHaveLength(1);

    const semArquivo = await http.post(`/api/guias/${g.body.id}/anexos`).set(auth).field('descricao', 'x').expect(400);
    expect(semArquivo.body.message).toBe('Envie a foto no campo "arquivo"');
    const disfarçado = await http
      .post(`/api/guias/${g.body.id}/anexos`)
      .set(auth)
      .attach('arquivo', Buffer.from('<svg onload=alert(1)>'), { filename: 'x.png', contentType: 'image/png' })
      .expect(400);
    expect(disfarçado.body.message).toBe('Formato não aceito: envie JPG, PNG, WEBP ou PDF');
    const semGuia = await http
      .post('/api/guias/00000000-0000-4000-8000-000000000000/anexos')
      .set(auth)
      .attach('arquivo', BYTES.png(), { filename: 'a.png', contentType: 'image/png' })
      .expect(404);
    expect(semGuia.body.message).toBe('Guia não encontrada');
    await http.post(`/api/guias/${g.body.id}/anexos`).attach('arquivo', BYTES.png(), 'a.png').expect(401);
  });

  it('cadastro com capturaId de outro usuário: 404 e nada é criado', async () => {
    const c = await http.post('/api/capturas').set('Authorization', `Bearer ${tokenRegulador}`).send({}).expect(201);
    const campos = await amb.fx.camposDeGuia();
    const req = http.post('/api/guias').set('Authorization', `Bearer ${token}`);
    for (const [k, v] of Object.entries({ ...campos, capturaId: c.body.id })) req.field(k, String(v));
    expect((await req.expect(404)).body.message).toBe('Captura não encontrada');
    const [{ n }] = (
      await amb.ctx.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM paciente WHERE cpf = ${String(campos.cpf)}`)
    ).rows;
    expect(n).toBe(0);
  });
});
