import request from 'supertest';
import { ErroServicoIndisponivel } from '../../src/shared/domain/erros';
import { SigtapOficial } from '../../src/modules/catalogo/application/portas/sigtap-oficial';
import { ProcedimentoOficial } from '../../src/modules/catalogo/domain/procedimento-oficial';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';

/** Gateway falso: nunca chamamos o web service do governo nos testes. */
class SigtapOficialFalso extends SigtapOficial {
  respostas = new Map<string, ProcedimentoOficial | Error>();
  async detalhar(codigo: string) {
    const r = this.respostas.get(codigo);
    if (r instanceof Error) throw r;
    return r ?? null;
  }
}

const oficial = (codigo: string, o: Partial<ProcedimentoOficial> = {}): ProcedimentoOficial => ({
  codigo,
  nome: 'NOME OFICIAL',
  grupo: null,
  subgrupo: null,
  forma: null,
  competenciaInicial: null,
  complexidade: null,
  financiamento: null,
  instrumentos: [],
  valorSH: 0,
  valorSA: 0,
  valorSP: 0,
  valorAmbulatorial: 0,
  valorHospitalar: 0,
  valor: 0,
  cids: [],
  ...o,
});

/**
 * Fiação HTTP de ponta a ponta do catálogo (sem transação revertida: dados únicos no banco descartável desta execução).
 */
describe('HTTP: SIGTAP, CID e catálogo (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  const sigtap = new SigtapOficialFalso();
  const tokens: Record<'gestor' | 'digitador' | 'ubs', string> = { gestor: '', digitador: '', ubs: '' };
  const sufixo = Math.random().toString(36).slice(2, 8);
  const marca = `E2ECAT${sufixo}`.toUpperCase();
  const codigo = (n: number) => `0407${String(Math.floor(Math.random() * 9000) + 1000)}${String(n).padStart(2, '0')}`;
  let codA: string;
  let especialidadeId: number;

  const como = (quem: keyof typeof tokens) => ({ Authorization: `Bearer ${tokens[quem]}` });

  beforeAll(async () => {
    amb = await criarAmbiente([{ porta: SigtapOficial, por: sigtap }]);
    http = request(amb.app.getHttpServer());
    for (const [quem, papel] of [['gestor', 'GESTOR'], ['digitador', 'DIGITADOR'], ['ubs', 'UBS']] as const) {
      const login = `e2e.cat.${quem}.${sufixo}`;
      await amb.fx.usuarioNoBanco({ papel, login });
      tokens[quem] = (await http.post('/api/auth/login').send({ login, senha: 'senha-forte-123' }).expect(200)).body.token;
    }
    codA = codigo(1);
    await amb.fx.sigtap({ codigo: codA, nome: `${marca} CIRURGIA`, valor: 250, valorAmbulatorial: 250, instrumentos: ['BPA'] });
    especialidadeId = (await amb.fx.especialidade()).id;
  });
  afterAll(() => amb.fechar());

  it('busca SIGTAP, grupos e CID: só autenticação (sem permissão específica)', async () => {
    await http.get('/api/sigtap').query({ q: marca }).expect(401);
    const r = await http.get('/api/sigtap').query({ q: marca.toLowerCase() }).set(como('ubs')).expect(200);
    expect(r.body).toEqual([expect.objectContaining({ codigo: codA, valor: 250, instrumentos: ['BPA'], noCatalogo: false })]);
    const g = await http.get('/api/sigtap/grupos').set(como('ubs')).expect(200);
    expect(Array.isArray(g.body)).toBe(true);
    const cid = `W${String(Math.floor(Math.random() * 900) + 100)}`;
    await amb.fx.cid(cid, `Diagnóstico ${marca}`);
    await http.get('/api/cid').query({ q: `diagnostico ${marca}` }).set(como('ubs')).expect(200, [{ codigo: cid, nome: `Diagnóstico ${marca}`, compativel: false }]);
  });

  it('adiciona e edita procedimento do catálogo (201, RBAC, validação, 404)', async () => {
    await http.post('/api/procedimentos').set(como('digitador')).send({ sigtapCodigo: codA, especialidadeId }).expect(403);
    const e = await http.post('/api/procedimentos').set(como('gestor')).send({ sigtapCodigo: codA }).expect(400);
    expect(e.body).toEqual({ statusCode: 400, message: 'Especialidade obrigatória' });
    await http.post('/api/procedimentos').set(como('gestor')).send({ sigtapCodigo: '0407000000', especialidadeId }).expect(404);

    const r = await http.post('/api/procedimentos').set(como('gestor')).send({ sigtapCodigo: codA, especialidadeId }).expect(201);
    expect(r.body).toEqual({
      id: expect.any(Number),
      nome: `${marca} CIRURGIA`,
      tipo: 'CIRURGIA',
      especialidadeId,
      sigtapCodigo: codA,
      valor: 250,
      valorManual: false,
      sigtapSyncEm: null,
      sigtapStatus: null,
    });
    const id = r.body.id as number;

    const m = await http.patch(`/api/procedimentos/${id}`).set(como('gestor')).send({ valor: 300 }).expect(200);
    expect(m.body).toMatchObject({ valor: 300, valorManual: true });
    const v = await http.patch(`/api/procedimentos/${id}`).set(como('gestor')).send({ valor: -1 }).expect(400);
    expect(v.body.message).toBe('Valor inválido');
    await http.patch(`/api/procedimentos/${id}`).set(como('gestor')).send({ valorManual: false }).expect(200);
    await http.patch(`/api/procedimentos/${id}`).set(como('digitador')).send({ valor: 1 }).expect(403);
    await http.patch('/api/procedimentos/abc').set(como('gestor')).send({ valor: 1 }).expect(404, { statusCode: 404, message: 'Não encontrado' });
    await http.patch('/api/procedimentos/99999999').set(como('gestor')).send({ valor: 1 }).expect(404, { statusCode: 404, message: 'Procedimento não encontrado' });

    const busca = await http.get('/api/sigtap').query({ q: codA }).set(como('ubs')).expect(200);
    expect(busca.body[0]).toMatchObject({ codigo: codA, noCatalogo: true });
  });

  it('confere com o SIGTAP oficial: divergências, 404, 502 e RBAC', async () => {
    sigtap.respostas.set(codA, oficial(codA, { nome: `${marca} CIRURGIA`, valorAmbulatorial: 260, instrumentos: ['BPA'] }));
    const r = await http.get(`/api/sigtap/${codA}/oficial`).set(como('digitador')).expect(200);
    expect(r.body).toMatchObject({ local: { codigo: codA }, oficial: { codigo: codA }, divergencias: ['valor ambulatorial'], consultadoEm: '2026-12-14T15:00:00.000Z' });
    await http.get(`/api/sigtap/${codA}/oficial`).set(como('ubs')).expect(403);
    await http.get('/api/sigtap/0407000000/oficial').set(como('digitador')).expect(404, { statusCode: 404, message: 'Procedimento não existe no SIGTAP' });
    sigtap.respostas.set(codA, new ErroServicoIndisponivel('SIGTAP fora do ar: timeout'));
    await http.get(`/api/sigtap/${codA}/oficial`).set(como('digitador')).expect(502, { statusCode: 502, message: 'SIGTAP fora do ar: timeout' });
  });

  it('sincroniza (200, só catalogo.gerenciar) e mostra a última sincronização', async () => {
    sigtap.respostas.set(codA, oficial(codA, { nome: `${marca} CIRURGIA`, valor: 275, valorAmbulatorial: 275 }));
    await http.post('/api/sigtap/sincronizar').set(como('digitador')).send({}).expect(403);
    await http.post('/api/sigtap/sincronizar').set(como('gestor')).send({ limite: 0 }).expect(400);
    const r = await http.post('/api/sigtap/sincronizar').set(como('gestor')).send({}).expect(200);
    expect(r.body).toMatchObject({ origem: expect.stringMatching(/^manual \(/), erros: [], em: '2026-12-14T15:00:00.000Z' });
    expect(r.body.alterados).toContainEqual({ procedimento: `${marca} CIRURGIA`, codigo: codA, antes: 250, depois: 275 });
    await http.get('/api/sigtap/sincronizacao').set(como('ubs')).expect(403);
    await http.get('/api/sigtap/sincronizacao').set(como('digitador')).expect(200, r.body);
  });
});
