import { eq, sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroSemPermissao, ErroServicoIndisponivel, ErroValidacao } from '../../../../shared/domain/erros';
import * as t from '../../../../shared/infrastructure/database/schema';
import { ProcedimentoOficial } from '../../domain/procedimento-oficial';
import { rodarRotinaSigtap } from '../../infrastructure/cli/rotina-sigtap';
import { SigtapOficial } from '../portas/sigtap-oficial';
import { SincronizarCatalogo } from './sincronizar-catalogo';
import { UltimaSincronizacao } from './ultima-sincronizacao';

/** Gateway falso: nunca chamamos o web service do governo nos testes. */
class SigtapOficialFalso extends SigtapOficial {
  respostas = new Map<string, ProcedimentoOficial | Error>();
  chamadas: string[] = [];
  async detalhar(codigo: string) {
    this.chamadas.push(codigo);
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
  instrumentos: ['AIH', 'APAC'],
  valorSH: 0,
  valorSA: 0,
  valorSP: 0,
  valorAmbulatorial: 0,
  valorHospitalar: 0,
  valor: 0,
  cids: [],
  ...o,
});

describe('SincronizarCatalogo / UltimaSincronizacao (integração, SIGTAP oficial falso)', () => {
  let amb: AmbienteDeTeste;
  let caso: SincronizarCatalogo;
  const sigtap = new SigtapOficialFalso();
  beforeAll(async () => {
    amb = await criarAmbiente([{ porta: SigtapOficial, por: sigtap }]);
    caso = amb.get(SincronizarCatalogo);
  });
  beforeEach(() => {
    sigtap.respostas.clear();
    sigtap.chamadas = [];
  });
  afterAll(() => amb.fechar());

  const gestor = () => amb.fx.usuario(['catalogo.gerenciar'], { nome: 'Gestora' });
  const em = new Date('2026-12-14T15:00:00Z');

  /** Isola dos procedimentos de outros testes (e2e grava fora da transação): ficam "recém-sincronizados", no fim da fila. */
  const soOsDoTeste = () => amb.ctx.db.execute(sql`UPDATE procedimento SET sigtap_sync_em = '2100-01-01'`);
  const proc = async (codigo: string, o: { valor?: number; manual?: boolean; syncEm?: Date | null; nome?: string } = {}) => {
    await amb.fx.sigtap({ codigo, nome: 'NOME LOCAL', valor: o.valor ?? 100 });
    const p = await amb.fx.procedimento({ sigtapCodigo: codigo, valor: o.valor ?? 100, nome: o.nome });
    await amb.ctx.db
      .update(t.procedimento)
      .set({ valorManual: o.manual ?? false, sigtapSyncEm: o.syncEm ?? null })
      .where(eq(t.procedimento.id, p.id));
    return p;
  };
  const ler = async (id: number) => (await amb.ctx.db.select().from(t.procedimento).where(eq(t.procedimento.id, id)))[0];
  const sigtapLocal = async (codigo: string) => (await amb.ctx.db.select().from(t.sigtap).where(eq(t.sigtap.codigo, codigo)))[0];
  const total = async () => (await amb.ctx.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM procedimento`)).rows[0].n;

  it('aplica o oficial na tabela local e no catálogo; respeita valor manual; marca NAO_ENCONTRADO; grava resumo e audita', () =>
    amb.isolado(async () => {
      await soOsDoTeste();
      const a = await proc('0405990050', { valor: 100, nome: 'Proc A' });
      const b = await proc('0405990051', { valor: 300, manual: true, nome: 'Proc B' });
      const c = await proc('0405990052', { nome: 'Proc C' });
      const d = await proc('0405990053', { valor: 80, nome: 'Proc D' });
      sigtap.respostas.set('0405990050', oficial('0405990050', { valor: 120.5, valorAmbulatorial: 120.5, valorHospitalar: 7 }));
      sigtap.respostas.set('0405990051', oficial('0405990051', { valor: 999 }));
      sigtap.respostas.set('0405990053', oficial('0405990053', { valor: 80.004 }));

      const r = await caso.executar(gestor(), { limite: 4 });

      expect(sigtap.chamadas).toEqual(['0405990050', '0405990051', '0405990052', '0405990053']);
      expect(r).toEqual({
        em: '2026-12-14T15:00:00.000Z',
        origem: 'manual (Gestora)',
        verificados: 4,
        totalCatalogo: await total(),
        alterados: [{ procedimento: 'Proc A', codigo: '0405990050', antes: 100, depois: 120.5 }],
        naoEncontrados: ['0405990052 Proc C'],
        erros: [],
      });
      expect(await ler(a.id)).toMatchObject({ valor: 120.5, valorManual: false, sigtapStatus: 'OK', sigtapSyncEm: em });
      expect(await ler(b.id)).toMatchObject({ valor: 300, valorManual: true, sigtapStatus: 'OK' });
      expect(await ler(c.id)).toMatchObject({ valor: 100, sigtapStatus: 'NAO_ENCONTRADO', sigtapSyncEm: em });
      expect(await ler(d.id)).toMatchObject({ valor: 80, sigtapStatus: 'OK' }); // diferença < 0,005 não conta como alteração
      expect(await sigtapLocal('0405990050')).toMatchObject({
        nome: 'NOME OFICIAL',
        valor: 120.5,
        valorAmbulatorial: 120.5,
        valorHospitalar: 7,
        instrumentos: ['AIH', 'APAC'],
      });
      expect((await sigtapLocal('0405990051')).valor).toBe(999); // a tabela local segue o oficial mesmo com valor manual

      expect(await amb.get(UltimaSincronizacao).executar(amb.fx.usuario(['sigtap.ver']))).toEqual(r);
      const auds = await amb.fx.auditorias('procedimento');
      const aud = auds.filter((x) => x.acao === 'SINCRONIZAR').at(-1);
      expect(aud).toMatchObject({
        usuarioNome: 'Gestora',
        entidadeId: null,
        resumo: 'Sincronizou catálogo com SIGTAP: 4 conferidos, 1 valores alterados',
        depois: { alterados: r.alterados, naoEncontrados: r.naoEncontrados, erros: [] },
      });
    }));

  it('começa pelos conferidos há mais tempo (nunca conferidos primeiro) e respeita o limite', () =>
    amb.isolado(async () => {
      await soOsDoTeste();
      await proc('0405990060', { syncEm: new Date('2026-06-01T00:00:00Z') });
      await proc('0405990061', { syncEm: null });
      await proc('0405990062', { syncEm: new Date('2025-01-01T00:00:00Z') });
      await caso.executar(gestor(), { limite: 2 });
      expect(sigtap.chamadas).toEqual(['0405990061', '0405990062']);
    }));

  it('limite padrão é 40', () =>
    amb.isolado(async () => {
      await soOsDoTeste();
      for (let i = 0; i < 41; i++) await proc(`04059901${String(i).padStart(2, '0')}`);
      const r = await caso.executar(gestor(), {});
      expect(sigtap.chamadas).toHaveLength(40);
      expect(r.naoEncontrados).toHaveLength(40);
    }));

  it('serviço fora do ar: registra o erro e para (tenta de novo na próxima rodada)', () =>
    amb.isolado(async () => {
      await soOsDoTeste();
      const a = await proc('0405990070');
      await proc('0405990071');
      sigtap.respostas.set('0405990070', new ErroServicoIndisponivel('SIGTAP fora do ar: timeout'));
      const r = await caso.executar(gestor(), { limite: 2 });
      expect(sigtap.chamadas).toEqual(['0405990070']);
      expect(r).toMatchObject({ verificados: 1, erros: ['0405990070: SIGTAP fora do ar: timeout'], alterados: [], naoEncontrados: [] });
      expect(await ler(a.id)).toMatchObject({ sigtapSyncEm: null, sigtapStatus: null });
    }));

  it('outro erro num procedimento não interrompe os demais', () =>
    amb.isolado(async () => {
      await soOsDoTeste();
      await proc('0405990080');
      const b = await proc('0405990081');
      sigtap.respostas.set('0405990080', new Error('resposta estranha'));
      sigtap.respostas.set('0405990081', oficial('0405990081', { valor: 100 }));
      const r = await caso.executar(gestor(), { limite: 2 });
      expect(r).toMatchObject({ verificados: 1, erros: ['0405990080: resposta estranha'] });
      expect(await ler(b.id)).toMatchObject({ sigtapStatus: 'OK' });
    }));

  it('rotina do sistema (sem usuário): ator "Rotina SIGTAP" e origem "rotina diária"', () =>
    amb.isolado(async () => {
      await soOsDoTeste();
      await proc('0405990090');
      const r = await caso.executar(null, { limite: 1 });
      expect(r.origem).toBe('rotina diária');
      const aud = (await amb.fx.auditorias('procedimento')).filter((x) => x.acao === 'SINCRONIZAR').at(-1);
      expect(aud).toMatchObject({ usuarioId: 0, usuarioNome: 'Rotina SIGTAP', ip: null });
    }));

  it('ponto de entrada do CronJob roda a sincronização como rotina do sistema', () =>
    amb.isolado(async () => {
      await soOsDoTeste();
      await proc('0405990095');
      const r = await rodarRotinaSigtap(amb.app, 1);
      expect(r).toMatchObject({ origem: 'rotina diária', naoEncontrados: [expect.stringMatching(/^0405990095 /)] });
    }));

  it('limite inválido: 400', () =>
    amb.isolado(async () => {
      for (const limite of [0, -1, 1.5, 1001]) {
        await expect(caso.executar(gestor(), { limite })).rejects.toThrow(new ErroValidacao('Limite inválido'));
      }
    }));

  it('exige catalogo.gerenciar quando disparada por usuário', () =>
    amb.isolado(async () => {
      await expect(caso.executar(amb.fx.usuario(['sigtap.ver']), {})).rejects.toBeInstanceOf(ErroSemPermissao);
      expect(sigtap.chamadas).toEqual([]);
    }));

  it('última sincronização: exige sigtap.ver; {} quando nunca rodou', () =>
    amb.isolado(async () => {
      await amb.fx.parametro('sigtap_ultima_sync', '{}');
      const ultima = amb.get(UltimaSincronizacao);
      expect(await ultima.executar(amb.fx.usuario(['sigtap.ver']))).toEqual({});
      await expect(ultima.executar(amb.fx.usuario(['fila.ver']))).rejects.toBeInstanceOf(ErroSemPermissao);
    }));
});
