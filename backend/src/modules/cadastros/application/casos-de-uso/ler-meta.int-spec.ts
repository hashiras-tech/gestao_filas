import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { LerMeta } from './ler-meta';

describe('LerMeta (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: LerMeta;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(LerMeta);
  });
  afterAll(() => amb.fechar());

  it('qualquer usuário autenticado lê as listas, com os campos do legado e prioridadeMax', () =>
    amb.isolado(async () => {
      const regiao = await amb.fx.regiao();
      const unidade = await amb.fx.unidade({ regiaoId: regiao.id, tipo: 'UPA' });
      const prestador = await amb.fx.prestador({ cnpj: '11222333000181' });
      const proc = await amb.fx.procedimento({ valor: 1234.5 });

      const m = await caso.executar(amb.fx.usuario([]));
      expect(m.prioridadeMax).toBe(4);
      expect(m.regioes).toContainEqual({ id: regiao.id, nome: regiao.nome });
      expect(m.unidades).toContainEqual({ id: unidade.id, nome: unidade.nome, tipo: 'UPA', regiaoId: regiao.id });
      expect(m.prestadores).toContainEqual({ id: prestador.id, nome: prestador.nome, razaoSocial: null, cnpj: '11222333000181', servicos: null });
      expect(m.especialidades).toContainEqual({ id: proc.especialidadeId, nome: expect.any(String) });
      expect(m.procedimentos).toContainEqual({
        id: proc.id, nome: proc.nome, tipo: 'CIRURGIA', especialidadeId: proc.especialidadeId, sigtapCodigo: '0405030169',
        valor: 1234.5, valorManual: false, sigtapSyncEm: null, sigtapStatus: null,
      });
    }));

  it('ordena: unidades por tipo (desc) e nome; demais por nome', () =>
    amb.isolado(async () => {
      await amb.fx.unidade({ nome: 'ZZ Hospital', tipo: 'HOSPITAL' });
      await amb.fx.unidade({ nome: 'AA UBS', tipo: 'UBS' });
      await amb.fx.unidade({ nome: 'BB UBS', tipo: 'UBS' });
      await amb.fx.regiao('ZZ Região');
      await amb.fx.regiao('AA Região');
      const m = await caso.executar(amb.fx.usuario([]));
      const nomes = m.unidades.map((u) => u.nome);
      expect(nomes.indexOf('AA UBS')).toBeLessThan(nomes.indexOf('BB UBS'));
      expect(nomes.indexOf('BB UBS')).toBeLessThan(nomes.indexOf('ZZ Hospital'));
      const regioes = m.regioes.map((r) => r.nome);
      expect(regioes.indexOf('AA Região')).toBeLessThan(regioes.indexOf('ZZ Região'));
    }));
});
