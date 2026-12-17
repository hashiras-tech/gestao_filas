import request from 'supertest';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';

/** Corpo acima do limite do body-parser: resposta no contrato `{statusCode, message}`, nunca 500 nem HTML. */
describe('Corpo da requisição grande demais (e2e)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  it('JSON acima do limite: 413 com mensagem clara', async () => {
    const r = await request(amb.app.getHttpServer())
      .post('/api/ia/extracoes/8b1c0000-0000-4000-8000-000000000000/resultado')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ campos: { observacoes: 'x'.repeat(3 * 1024 * 1024) } }));
    expect(r.status).toBe(413);
    expect(r.body).toEqual({ statusCode: 413, message: 'Requisição grande demais' });
  });

  it('JSON malformado: 400', async () => {
    const r = await request(amb.app.getHttpServer()).post('/api/auth/login').set('Content-Type', 'application/json').send('{"login":');
    expect(r.status).toBe(400);
    expect(r.body.statusCode).toBe(400);
  });
});
