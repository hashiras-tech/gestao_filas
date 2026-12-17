import request from 'supertest';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';

/**
 * Fiação HTTP de parâmetros, alertas e financeiro. Sem transação revertida: o que for alterado
 * é restaurado no fim, porque outros testes desta execução dependem dos padrões (ex.: corte do acervo).
 */
describe('HTTP: gestão (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  let gestor: string;
  let regulador: string;
  let digitador: string;
  const sufixo = Math.random().toString(36).slice(2, 8);

  const login = async (papel: string, login: string) => {
    await amb.fx.usuarioNoBanco({ papel, login });
    return (await http.post('/api/auth/login').send({ login, senha: 'senha-forte-123' }).expect(200)).body.token as string;
  };

  beforeAll(async () => {
    amb = await criarAmbiente();
    http = request(amb.app.getHttpServer());
    gestor = await login('GESTOR', `e2e.gest.gestor.${sufixo}`);
    regulador = await login('REGULADOR', `e2e.gest.regulador.${sufixo}`);
    digitador = await login('DIGITADOR', `e2e.gest.digitador.${sufixo}`);
  });
  afterAll(() => amb.fechar());

  it('parâmetros: GET 200 (gestor e regulador), PUT 200 (gestor), 403 e 400', async () => {
    const original = (await http.get('/api/parametros').set('Authorization', `Bearer ${gestor}`).expect(200)).body;
    await http.get('/api/parametros').set('Authorization', `Bearer ${regulador}`).expect(200);
    await http.get('/api/parametros').set('Authorization', `Bearer ${digitador}`).expect(403);
    await http.put('/api/parametros').set('Authorization', `Bearer ${regulador}`).send({ alerta_analise_dias: 3 }).expect(403);
    const erro = await http.put('/api/parametros').set('Authorization', `Bearer ${gestor}`).send({ alerta_analise_dias: 0 }).expect(400);
    expect(erro.body).toEqual({ statusCode: 400, message: 'Valor inválido para alerta_analise_dias: use de 1 a 365' });
    try {
      const r = await http
        .put('/api/parametros')
        .set('Authorization', `Bearer ${gestor}`)
        .send({ alerta_analise_dias: Number(original.alerta_analise_dias) + 1 })
        .expect(200);
      expect(r.body.alerta_analise_dias).toBe(String(Number(original.alerta_analise_dias) + 1));
    } finally {
      await http
        .put('/api/parametros')
        .set('Authorization', `Bearer ${gestor}`)
        .send({ alerta_analise_dias: original.alerta_analise_dias, corte_acervo: original.corte_acervo })
        .expect(200);
    }
  });

  it('alertas: 200 com contagens, reguladores inativos e dias; 403 sem alertas.ver', async () => {
    const r = await http.get('/api/alertas').set('Authorization', `Bearer ${gestor}`).expect(200);
    expect(r.body).toMatchObject({
      analise: expect.any(Number), pendencias: expect.any(Number), emAnalise: expect.any(Number), devolvidas: expect.any(Number),
      reguladoresInativos: expect.any(Array), dias: { analise: expect.any(Number), pendencia: expect.any(Number), regulador: expect.any(Number) },
    });
    await http.get('/api/alertas').set('Authorization', `Bearer ${digitador}`).expect(403);
  });

  it('financeiro: GET 200; PUT 200 (gestor), 403 (regulador), 400 valor negativo', async () => {
    const atual = (await http.get('/api/financeiro').set('Authorization', `Bearer ${regulador}`).expect(200)).body;
    expect(Array.isArray(atual.linhas)).toBe(true);
    await http.put('/api/financeiro').set('Authorization', `Bearer ${regulador}`).send({ tetoMac: 1, atencaoEspecializada: 1, faec: 1, comprometido: 1 }).expect(403);
    const erro = await http.put('/api/financeiro').set('Authorization', `Bearer ${gestor}`).send({ tetoMac: -1 }).expect(400);
    expect(erro.body.message).toBe('Valor inválido: tetoMac');
    const original = atual.orcamento ?? { tetoMac: 0, atencaoEspecializada: 0, faec: 0, comprometido: 0 };
    try {
      const r = await http
        .put('/api/financeiro')
        .set('Authorization', `Bearer ${gestor}`)
        .send({ tetoMac: '1500.75', atencaoEspecializada: 10, faec: 0, comprometido: 5 })
        .expect(200);
      expect(r.body).toEqual({ id: 1, tetoMac: 1500.75, atencaoEspecializada: 10, faec: 0, comprometido: 5 });
    } finally {
      const { tetoMac, atencaoEspecializada, faec, comprometido } = original;
      await http.put('/api/financeiro').set('Authorization', `Bearer ${gestor}`).send({ tetoMac, atencaoEspecializada, faec, comprometido }).expect(200);
    }
  });
});
