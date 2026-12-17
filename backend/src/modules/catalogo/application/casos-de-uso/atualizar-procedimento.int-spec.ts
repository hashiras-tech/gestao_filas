import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroNaoEncontrado, ErroSemPermissao, ErroValidacao } from '../../../../shared/domain/erros';
import { AtualizarProcedimento } from './atualizar-procedimento';

describe('AtualizarProcedimento (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: AtualizarProcedimento;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(AtualizarProcedimento);
  });
  afterAll(() => amb.fechar());

  const gestor = () => amb.fx.usuario(['catalogo.gerenciar'], { nome: 'Gestora' });
  const cenario = async () => {
    await amb.fx.sigtap({ codigo: '0405990030', valor: 150 });
    return amb.fx.procedimento({ sigtapCodigo: '0405990030', valor: 150, nome: 'Catarata', tipo: 'CIRURGIA' });
  };

  it('informar o valor marca como manual; audita antes e depois', () =>
    amb.isolado(async () => {
      const p = await cenario();
      const r = await caso.executar(gestor(), p.id, { valor: '199.9' });
      expect(r).toMatchObject({ id: p.id, nome: 'Catarata', valor: 199.9, valorManual: true });
      const [a] = await amb.fx.auditorias('procedimento', String(p.id));
      expect(a).toMatchObject({ acao: 'ALTERAR', usuarioNome: 'Gestora', resumo: 'Alterou procedimento do catálogo: Catarata' });
      expect(a.antes).toMatchObject({ valor: 150, valorManual: false });
      expect(a.depois).toMatchObject({ valor: 199.9, valorManual: true });
    }));

  it('valorManual=false volta ao valor oficial do SIGTAP', () =>
    amb.isolado(async () => {
      const p = await cenario();
      await caso.executar(gestor(), p.id, { valor: 500 });
      const r = await caso.executar(gestor(), p.id, { valorManual: false });
      expect(r).toMatchObject({ valor: 150, valorManual: false });
    }));

  it('altera nome, especialidade e tipo; ignora tipo inválido e nome vazio', () =>
    amb.isolado(async () => {
      const p = await cenario();
      const esp = await amb.fx.especialidade();
      const r = await caso.executar(gestor(), p.id, { nome: ' Catarata (faco) ', especialidadeId: String(esp.id), tipo: 'OUTRO' });
      expect(r).toMatchObject({ nome: 'Catarata (faco)', especialidadeId: esp.id, tipo: 'OUTRO', valor: 150, valorManual: false });
      const r2 = await caso.executar(gestor(), p.id, { nome: '  ', tipo: 'XPTO' });
      expect(r2).toMatchObject({ nome: 'Catarata (faco)', tipo: 'OUTRO' });
    }));

  it('valor inválido: 400 sem alterar nada', () =>
    amb.isolado(async () => {
      const p = await cenario();
      for (const valor of [-5, 'abc', null]) {
        await expect(caso.executar(gestor(), p.id, { valor, nome: 'Outro nome' })).rejects.toThrow(new ErroValidacao('Valor inválido'));
      }
      expect(await amb.fx.auditorias('procedimento', String(p.id))).toHaveLength(0);
    }));

  it('especialidade inexistente: 400', () =>
    amb.isolado(async () => {
      const p = await cenario();
      await expect(caso.executar(gestor(), p.id, { especialidadeId: 987654 })).rejects.toThrow(new ErroValidacao('Especialidade não encontrada'));
    }));

  it('procedimento inexistente: 404', () =>
    amb.isolado(async () => {
      await expect(caso.executar(gestor(), 987654, { valor: 1 })).rejects.toThrow(new ErroNaoEncontrado('Procedimento não encontrado'));
    }));

  it('exige a permissão catalogo.gerenciar', () =>
    amb.isolado(async () => {
      const p = await cenario();
      await expect(caso.executar(amb.fx.usuario(['sigtap.ver', 'financeiro.editar']), p.id, { valor: 1 })).rejects.toBeInstanceOf(ErroSemPermissao);
    }));
});
