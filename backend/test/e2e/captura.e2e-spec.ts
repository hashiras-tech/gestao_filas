import { sql } from 'drizzle-orm';
import request from 'supertest';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';
import { BYTES, tokenDo } from '../support/captura';

const EXPIROU = 'Este link expirou ou foi encerrado. Gere um novo QR code no computador.';

/**
 * Foto pelo celular via QR code, pelo HTTP: o computador abre a captura (autenticado), o celular envia pelo link
 * (público, só o token), o computador acompanha e cadastra a guia com `capturaId`; o detalhe mostra as fotos.
 * Fora da transação de teste: dados únicos por execução.
 */
describe('HTTP: captura pelo celular (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  let token: string;
  let tokenOutro: string;

  beforeAll(async () => {
    amb = await criarAmbiente();
    http = request(amb.app.getHttpServer());
    await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR', login: 'e2e.digitador.captura' });
    token = (await http.post('/api/auth/login').send({ login: 'e2e.digitador.captura', senha: 'senha-forte-123' }).expect(200)).body.token;
    await amb.fx.usuarioNoBanco({ papel: 'REGULADOR', login: 'e2e.regulador.captura' });
    tokenOutro = (await http.post('/api/auth/login').send({ login: 'e2e.regulador.captura', senha: 'senha-forte-123' }).expect(200)).body.token;
  });
  afterAll(() => amb.fechar());

  const auth = (t = token) => ({ Authorization: `Bearer ${t}` });
  const abrir = (corpo: Record<string, unknown> = {}, t = token) => http.post('/api/capturas').set(auth(t)).send(corpo);
  const enviar = (tokenQr: string, bytes = BYTES.jpeg(), nome = 'foto.jpg', tipo = 'image/jpeg') =>
    http.post(`/api/captura/${tokenQr}/arquivo`).attach('arquivo', bytes, { filename: nome, contentType: tipo });

  it('abrir QR -> celular envia -> computador vê -> guia com capturaId -> detalhe com as fotos', async () => {
    const c = await abrir().expect(201);
    expect(c.body).toEqual({
      id: expect.any(String),
      token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
      caminho: `/captura/${c.body.token}`,
      expiraEm: '2026-12-14T15:15:00.000Z',
      maxArquivos: 10,
    });
    const qr = tokenDo(c.body.caminho);

    // Celular: página pública (sem Authorization).
    const info = await http.get(`/api/captura/${qr}`).expect(200);
    expect(info.body).toEqual({
      ativa: true,
      expiraEm: '2026-12-14T15:15:00.000Z',
      enviadoPor: expect.stringMatching(/^Usuário/),
      guiaNumero: null,
      recebidos: 0,
      restantes: 10,
      maxMb: 15,
    });
    await enviar(qr).expect(201, { ok: true, recebidos: 1, restantes: 9 });
    // O tipo vem do conteúdo: PNG declarado como JPEG é guardado como PNG.
    await enviar(qr, BYTES.png(), 'verso.jpg', 'image/jpeg').expect(201, { ok: true, recebidos: 2, restantes: 8 });

    // Computador acompanha.
    const s = await http.get(`/api/capturas/${c.body.id}`).set(auth()).expect(200);
    expect(s.body).toMatchObject({ id: c.body.id, guiaId: null, ativa: true, encerradaEm: null, maxArquivos: 10 });
    expect(s.body.arquivos.map((a: { mime: string; nome: string }) => [a.mime, a.nome]).sort()).toEqual([
      ['image/jpeg', 'foto.jpg'],
      ['image/png', 'verso.jpg'],
    ]);
    expect(s.body.arquivos[0]).toEqual(expect.objectContaining({ anexoId: expect.any(String), tamanho: expect.any(Number) }));
    // Leitura pela IA (módulo leitura-ia): null se desligada; senão a situação da foto (sem guia = imagem vai para a IA).
    for (const a of s.body.arquivos) expect(a.leituraIa === null || ['PENDENTE', 'ENVIADA', 'CONCLUIDA', 'ERRO'].includes(a.leituraIa.status)).toBe(true);
    const img = await http.get(s.body.arquivos[0].url).expect(200);
    expect(img.headers['content-type']).toMatch(/^image\//);
    // Só o dono acompanha.
    const alheia = await http.get(`/api/capturas/${c.body.id}`).set(auth(tokenOutro)).expect(404);
    expect(alheia.body).toEqual({ statusCode: 404, message: 'Captura não encontrada' });

    // Cadastro da guia com as fotos da captura.
    const campos = await amb.fx.camposDeGuia();
    const req = http.post('/api/guias').set(auth());
    for (const [k, v] of Object.entries({ ...campos, capturaId: c.body.id })) req.field(k, String(v));
    const g = await req.attach('anexo', BYTES.pdf(), { filename: 'guia.pdf', contentType: 'application/pdf' }).expect(201);

    const d = await http.get(`/api/guias/${g.body.id}`).set(auth()).expect(200);
    expect(d.body.anexos.map((a: { descricao: string; origem: string }) => [a.descricao, a.origem])).toEqual([
      ['Guia digitalizada', 'UPLOAD'],
      ['Foto pelo celular', 'CELULAR'],
      ['Foto pelo celular', 'CELULAR'],
    ]);
    for (const a of d.body.anexos) await http.get(a.url).expect(200);

    // A captura foi encerrada ao entrar na guia: o link do QR deixa de valer.
    expect((await http.get(`/api/capturas/${c.body.id}`).set(auth()).expect(200)).body).toMatchObject({ ativa: false, guiaId: g.body.id });
    expect((await enviar(qr).expect(409)).body).toEqual({ statusCode: 409, message: EXPIROU });
  });

  it('captura para guia existente: a foto entra direto na guia', async () => {
    const req = http.post('/api/guias').set(auth());
    for (const [k, v] of Object.entries(await amb.fx.camposDeGuia())) req.field(k, String(v));
    const g = await req.expect(201);
    const c = await abrir({ guiaId: g.body.id }).expect(201);
    const info = await http.get(`/api/captura/${tokenDo(c.body.caminho)}`).expect(200);
    expect(info.body.guiaNumero).toMatch(/^G\d{4}-\d{6}$/);
    await enviar(tokenDo(c.body.caminho)).expect(201);
    const d = await http.get(`/api/guias/${g.body.id}`).set(auth()).expect(200);
    expect(d.body.anexos).toEqual([expect.objectContaining({ descricao: 'Foto pelo celular', origem: 'CELULAR', mime: 'image/jpeg' })]);
  });

  it('encerrar no computador derruba o link; abrir outra encerra a anterior', async () => {
    const c1 = await abrir().expect(201);
    const c2 = await abrir().expect(201);
    expect((await enviar(tokenDo(c1.body.caminho)).expect(409)).body.message).toBe(EXPIROU);
    await http.delete(`/api/capturas/${c2.body.id}`).set(auth()).expect(200, { ok: true });
    expect((await http.get(`/api/captura/${tokenDo(c2.body.caminho)}`).expect(200)).body.ativa).toBe(false);
    expect((await enviar(tokenDo(c2.body.caminho)).expect(409)).body.message).toBe(EXPIROU);
  });

  it('envios simultâneos não passam do limite (linha da captura travada)', async () => {
    const c = await abrir().expect(201);
    await amb.ctx.db.execute(sql`UPDATE captura SET max_arquivos = 2 WHERE id = ${c.body.id}`);
    const qr = tokenDo(c.body.caminho);
    const r = await Promise.all([1, 2, 3, 4].map(() => enviar(qr)));
    expect(r.map((x) => x.status).sort()).toEqual([201, 201, 409, 409]);
    expect(r.filter((x) => x.status === 409).map((x) => x.body.message)).toEqual([
      'Limite de 2 arquivos por captura atingido',
      'Limite de 2 arquivos por captura atingido',
    ]);
    const [{ n }] = (await amb.ctx.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM anexo WHERE captura_id = ${c.body.id}`)).rows;
    expect(n).toBe(2);
  });

  it('erros: sem login 401; link inválido 404; sem arquivo / formato não aceito 400; guia inexistente 404', async () => {
    await http.post('/api/capturas').send({}).expect(401);
    expect((await http.get('/api/captura/curto').expect(404)).body).toEqual({ statusCode: 404, message: 'Link inválido' });
    expect((await enviar('A'.repeat(43)).expect(404)).body.message).toBe('Link inválido');
    const c = await abrir().expect(201);
    const qr = tokenDo(c.body.caminho);
    expect((await http.post(`/api/captura/${qr}/arquivo`).field('x', '1').expect(400)).body.message).toBe('Envie a foto no campo "arquivo"');
    const html = await enviar(qr, Buffer.from('<html><script>alert(1)</script>'), 'x.jpg', 'image/jpeg').expect(400);
    expect(html.body.message).toBe('Formato não aceito: envie JPG, PNG, WEBP ou PDF');
    const semGuia = await abrir({ guiaId: '00000000-0000-4000-8000-000000000000' }).expect(404);
    expect(semGuia.body.message).toBe('Guia não encontrada');
  });
});
