import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';

/**
 * Fluxo HTTP da leitura por IA: upload -> lista/detalhe -> (extrator simulado) -> confirmação -> guia na fila.
 * Fora da transação de teste: dados únicos por execução (lote novo).
 */
describe('HTTP: rascunhos lidos por IA (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  let token: string;
  let tokenSemPermissao: string;
  const loteId = randomUUID();

  beforeAll(async () => {
    amb = await criarAmbiente();
    http = request(amb.app.getHttpServer());
    await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR', login: 'e2e.digitador.ia' });
    token = (await http.post('/api/auth/login').send({ login: 'e2e.digitador.ia', senha: 'senha-forte-123' }).expect(200)).body.token;
    await amb.fx.usuarioNoBanco({ papel: 'REGULADOR', login: 'e2e.regulador.ia' });
    tokenSemPermissao = (await http.post('/api/auth/login').send({ login: 'e2e.regulador.ia', senha: 'senha-forte-123' }).expect(200)).body.token;
  });
  afterAll(() => amb.fechar());

  const auth = (t = token) => ({ Authorization: `Bearer ${t}` });
  const enviar = (nome = 'guia-001.png') =>
    http
      .post('/api/rascunhos')
      .set(auth())
      .field('loteId', loteId)
      .field('caixa', 'CX-E2E')
      .attach('arquivo', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]), { filename: nome, contentType: 'image/png' });

  it('upload -> lista -> detalhe com imagem -> extrator -> confirma -> guia na fila', async () => {
    const up = await enviar().expect(201);
    expect(up.body).toEqual({ id: expect.any(String), loteId, status: 'PENDENTE' });
    const id = up.body.id as string;

    const lista = await http.get('/api/rascunhos').query({ loteId }).set(auth()).expect(200);
    expect(lista.body).toEqual([expect.objectContaining({ id, status: 'PENDENTE', caixa: 'CX-E2E', nomeArquivo: 'guia-001.png', pacienteNome: null })]);

    const det = await http.get(`/api/rascunhos/${id}`).set(auth()).expect(200);
    expect(det.body).toMatchObject({ id, mime: 'image/png', dados: null, naFrente: expect.any(Number) });
    expect(det.body).not.toHaveProperty('anexoId');
    const img = await http.get(det.body.anexoUrl).expect(200);
    expect(img.headers['content-type']).toBe('image/png');

    // Extrator na DGX (simulado): grava os campos lidos e EXTRAIDO.
    const campos = await amb.fx.camposDeGuia();
    const dados = { campos: Object.fromEntries(Object.entries(campos).map(([k, v]) => [k, { valor: v, confianca: 0.93 }])) };
    await amb.ctx.db.execute(
      sql`UPDATE guia_rascunho SET status = 'EXTRAIDO', dados = ${JSON.stringify(dados)}::jsonb, modelo = 'gemma-e2e', processado_em = now() WHERE id = ${id}`,
    );
    const revisao = await http.get('/api/rascunhos').query({ loteId, status: 'EXTRAIDO,FALHA' }).set(auth()).expect(200);
    expect(revisao.body).toEqual([expect.objectContaining({ id, status: 'EXTRAIDO', modelo: 'gemma-e2e', pacienteNome: 'Maria de Teste' })]);

    // RBAC: quem não cadastra guia não confirma.
    await http.post(`/api/rascunhos/${id}/confirmar`).set(auth(tokenSemPermissao)).send(campos).expect(403);

    const conf = await http.post(`/api/rascunhos/${id}/confirmar`).set(auth()).send(campos).expect(201);
    expect(conf.body).toEqual({ id: expect.any(String), duplicada: false, dataEntrada: expect.any(String) });

    const [g] = (await amb.ctx.db.execute<{ status: string; caixa: string; anexo_url: string; rascunho_status: string }>(sql`
      SELECT g.status, g.caixa, g.anexo_url, r.status AS rascunho_status
      FROM guia g JOIN guia_rascunho r ON r.guia_id = g.id WHERE g.id = ${conf.body.id}`)).rows;
    expect(g).toMatchObject({ status: 'AGUARDANDO_ANALISE', caixa: 'CX-E2E', rascunho_status: 'CONFIRMADO' });
    expect(g.anexo_url).toBe(`anexo:${det.body.anexoUrl.split('/').pop()}`);

    const dupla = await http.post(`/api/rascunhos/${id}/confirmar`).set(auth()).send(campos).expect(409);
    expect(dupla.body).toEqual({ statusCode: 409, message: 'Rascunho já confirmado' });
  });

  it('descartar e reprocessar respondem 200 { ok: true }; fora do estado, 409', async () => {
    const a = (await enviar('repetida.png').expect(201)).body.id as string;
    const r1 = await http.post(`/api/rascunhos/${a}/reprocessar`).set(auth()).send({}).expect(409);
    expect(r1.body.message).toBe('Só dá para reler guias já lidas ou com falha');
    await amb.ctx.db.execute(sql`UPDATE guia_rascunho SET status = 'FALHA', erro = 'timeout' WHERE id = ${a}`);
    await http.post(`/api/rascunhos/${a}/reprocessar`).set(auth()).send({}).expect(200, { ok: true });
    await http.post(`/api/rascunhos/${a}/descartar`).set(auth()).send({ motivo: 'foto repetida' }).expect(200, { ok: true });
    const d = await http.post(`/api/rascunhos/${a}/descartar`).set(auth()).send({}).expect(409);
    expect(d.body.message).toBe('Rascunho não está mais em aberto');
  });

  it('upload: sem arquivo, tipo errado, acima do limite e lote inválido', async () => {
    const sem = await http.post('/api/rascunhos').set(auth()).field('caixa', 'X').expect(400);
    expect(sem.body).toEqual({ statusCode: 400, message: 'Envie o arquivo da guia' });
    const tipo = await http.post('/api/rascunhos').set(auth()).attach('arquivo', Buffer.from('oi'), { filename: 'a.txt', contentType: 'text/plain' }).expect(400);
    expect(tipo.body.message).toBe('Arquivo deve ser PNG, JPG, WEBP ou PDF');
    const grande = await http
      .post('/api/rascunhos')
      .set(auth())
      .attach('arquivo', Buffer.alloc(25 * 1024 * 1024 + 1, 1), { filename: 'g.pdf', contentType: 'application/pdf' })
      .expect(400);
    expect(grande.body.message).toBe('Arquivo maior que 25 MB');
    // Abaixo do teto do multipart, mas acima do parâmetro anexo_max_mb (padrão 15): recusado ao gravar.
    const pdf16 = Buffer.alloc(16 * 1024 * 1024, 1);
    pdf16.write('%PDF-1.4', 0);
    const acima = await http.post('/api/rascunhos').set(auth()).attach('arquivo', pdf16, { filename: 'g.pdf', contentType: 'application/pdf' }).expect(400);
    expect(acima.body.message).toBe('Arquivo maior que 15 MB');
    const lote = await http
      .post('/api/rascunhos')
      .set(auth())
      .field('loteId', 'nao-e-uuid')
      .attach('arquivo', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1]), { filename: 'a.png', contentType: 'image/png' })
      .expect(404);
    expect(lote.body.message).toBe('Lote inválido');

    // O tipo vem do conteúdo, não do navegador: HTML renomeado para .png é recusado.
    const disfarcado = await http
      .post('/api/rascunhos')
      .set('Authorization', `Bearer ${token}`)
      .attach('arquivo', Buffer.from('<html><script>alert(1)</script></html>'), { filename: 'g.png', contentType: 'image/png' })
      .expect(400);
    expect(disfarcado.body.message).toBe('Arquivo deve ser PNG, JPG, WEBP ou PDF');
  });

  it('detalhe inexistente 404; status do extrator; sem token 401', async () => {
    await http.get('/api/rascunhos/00000000-0000-4000-8000-000000000000').set(auth()).expect(404);
    await amb.ctx.db.execute(sql`UPDATE extrator_estado SET visto_em = now(), modelo = 'gemma-e2e' WHERE id = 1`);
    const s = await http.get('/api/extrator/status').set(auth()).expect(200);
    expect(s.body).toMatchObject({ online: true, modelo: 'gemma-e2e', pendentes: expect.any(Number), lendo: expect.any(Number), aRevisar: expect.any(Number) });
    await http.get('/api/extrator/status').set(auth(tokenSemPermissao)).expect(403);
    await http.get('/api/rascunhos').expect(401);
  });
});
