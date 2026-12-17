import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroNaoEncontrado, ErroSemPermissao, ErroValidacao } from '../../../../shared/domain/erros';
import { AdicionarProcedimento } from './adicionar-procedimento';

describe('AdicionarProcedimento (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: AdicionarProcedimento;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(AdicionarProcedimento);
  });
  afterAll(() => amb.fechar());

  const gestor = () => amb.fx.usuario(['catalogo.gerenciar'], { nome: 'Gestora' });

  it('adiciona com nome e valor do SIGTAP, tipo pelo grupo, e audita', () =>
    amb.isolado(async () => {
      await amb.fx.sigtap({ codigo: '0405990020', nome: 'FACECTOMIA DE TESTE', valor: 432.1 });
      const esp = await amb.fx.especialidade();
      const r = await caso.executar(gestor(), { sigtapCodigo: '04.05.99.002-0', especialidadeId: String(esp.id) });
      expect(r).toEqual({
        id: expect.any(Number),
        nome: 'FACECTOMIA DE TESTE',
        tipo: 'CIRURGIA',
        especialidadeId: esp.id,
        sigtapCodigo: '0405990020',
        valor: 432.1,
        valorManual: false,
        sigtapSyncEm: null,
        sigtapStatus: null,
      });
      const [a] = await amb.fx.auditorias('procedimento', String(r.id));
      expect(a).toMatchObject({ acao: 'CRIAR', usuarioNome: 'Gestora', resumo: 'Adicionou ao catálogo: 0405990020 FACECTOMIA DE TESTE' });
      expect(a.depois).toMatchObject({ id: r.id, sigtapCodigo: '0405990020', valor: 432.1 });
    }));

  it('usa nome e tipo informados quando válidos', () =>
    amb.isolado(async () => {
      await amb.fx.sigtap({ codigo: '0301990001', nome: 'CONSULTA DE TESTE' });
      const esp = await amb.fx.especialidade();
      const r = await caso.executar(gestor(), { sigtapCodigo: '0301990001', especialidadeId: esp.id, nome: '  Consulta oftalmo  ', tipo: 'EXAME' });
      expect(r).toMatchObject({ nome: 'Consulta oftalmo', tipo: 'EXAME' });
      const r2 = await caso.executar(gestor(), { sigtapCodigo: '0301990001', especialidadeId: esp.id, tipo: 'INVALIDO' });
      expect(r2).toMatchObject({ nome: 'CONSULTA DE TESTE', tipo: 'CONSULTA' });
    }));

  it('exige a permissão catalogo.gerenciar', () =>
    amb.isolado(async () => {
      await amb.fx.sigtap({ codigo: '0405990021' });
      const esp = await amb.fx.especialidade();
      await expect(caso.executar(amb.fx.usuario(['sigtap.ver']), { sigtapCodigo: '0405990021', especialidadeId: esp.id })).rejects.toBeInstanceOf(
        ErroSemPermissao,
      );
    }));

  it('código inexistente ou de laboratório (subgrupo 0202): 404', () =>
    amb.isolado(async () => {
      await amb.fx.sigtap({ codigo: '0202990020' });
      const esp = await amb.fx.especialidade();
      for (const codigo of ['0202990020', '0405999999', '', undefined]) {
        await expect(caso.executar(gestor(), { sigtapCodigo: codigo, especialidadeId: esp.id })).rejects.toThrow(
          new ErroNaoEncontrado('Procedimento SIGTAP não encontrado'),
        );
      }
    }));

  it('especialidade obrigatória e existente', () =>
    amb.isolado(async () => {
      await amb.fx.sigtap({ codigo: '0405990022' });
      await expect(caso.executar(gestor(), { sigtapCodigo: '0405990022' })).rejects.toThrow(new ErroValidacao('Especialidade obrigatória'));
      await expect(caso.executar(gestor(), { sigtapCodigo: '0405990022', especialidadeId: 'x' })).rejects.toThrow('Especialidade obrigatória');
      await expect(caso.executar(gestor(), { sigtapCodigo: '0405990022', especialidadeId: 987654 })).rejects.toThrow(
        new ErroValidacao('Especialidade não encontrada'),
      );
    }));
});
