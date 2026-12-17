import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { BuscarCids } from './buscar-cids';

describe('BuscarCids (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: BuscarCids;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(BuscarCids);
  });
  afterAll(() => amb.fechar());

  const qualquer = () => amb.fx.usuario([]);
  const compativel = (procedimento: string, cid: string) =>
    amb.ctx.db.execute(sql`INSERT INTO sigtap_cid (procedimento, cid) VALUES (${procedimento}, ${cid})`);

  it('busca por código (aceita ponto) e por nome sem acento', () =>
    amb.isolado(async () => {
      await amb.fx.cid('Y980', 'Condição de teste relacionada ao estilo de vida');
      await amb.fx.cid('Y981', 'Outro diagnóstico');
      expect(await caso.executar(qualquer(), { q: 'y98.0' })).toEqual([{ codigo: 'Y980', nome: 'Condição de teste relacionada ao estilo de vida', compativel: false }]);
      expect((await caso.executar(qualquer(), { q: 'condicao de teste' })).map((c) => c.codigo)).toEqual(['Y980']);
    }));

  it('com procedimentoId, os CIDs compatíveis (sigtap_cid) vêm primeiro', () =>
    amb.isolado(async () => {
      await amb.fx.cid('Y970', 'Compatível A');
      await amb.fx.cid('Y971', 'Compatível B');
      await amb.fx.cid('Y972', 'Compatível C');
      await amb.fx.sigtap({ codigo: '0405990010' });
      const p = await amb.fx.procedimento({ sigtapCodigo: '0405990010' });
      await compativel('0405990010', 'Y972');
      const r = await caso.executar(qualquer(), { q: 'Y97', procedimentoId: String(p.id) });
      expect(r).toEqual([
        { codigo: 'Y972', nome: 'Compatível C', compativel: true },
        { codigo: 'Y970', nome: 'Compatível A', compativel: false },
        { codigo: 'Y971', nome: 'Compatível B', compativel: false },
      ]);
      // sem procedimento: ordem por código
      expect((await caso.executar(qualquer(), { q: 'Y97' })).map((c) => c.codigo)).toEqual(['Y970', 'Y971', 'Y972']);
      // procedimentoId inválido é ignorado
      expect((await caso.executar(qualquer(), { q: 'Y97', procedimentoId: 'abc' })).map((c) => c.compativel)).toEqual([false, false, false]);
    }));

  it('limita a 30 resultados', () =>
    amb.isolado(async () => {
      for (let i = 0; i < 35; i++) await amb.fx.cid(`Y9${String(i).padStart(2, '0')}`, `Limite ${i}`);
      expect(await caso.executar(qualquer(), { q: 'Y9' })).toHaveLength(30);
    }));
});
