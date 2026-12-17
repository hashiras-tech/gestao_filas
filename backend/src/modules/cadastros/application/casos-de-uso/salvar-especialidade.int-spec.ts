import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroConflito, ErroSemPermissao } from '../../../../shared/domain/erros';
import { SalvarEspecialidade } from './salvar-especialidade';

describe('SalvarEspecialidade (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: SalvarEspecialidade;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(SalvarEspecialidade);
  });
  afterAll(() => amb.fechar());

  const gestor = () => amb.fx.usuario(['cadastro.gerenciar']);

  it('cria e altera com auditoria', () =>
    amb.isolado(async () => {
      const r = await caso.executar(gestor(), { dados: { nome: ' Neurocirurgia Teste ' } });
      expect(r).toEqual({ id: expect.any(Number), nome: 'Neurocirurgia Teste' });
      const r2 = await caso.executar(gestor(), { id: r.id, dados: { nome: 'Neurologia Teste' } });
      expect(r2).toEqual({ id: r.id, nome: 'Neurologia Teste' });
      const [criou, alterou] = await amb.fx.auditorias('especialidade', String(r.id));
      expect(criou).toMatchObject({ acao: 'CRIAR', resumo: 'Criou especialidade: Neurocirurgia Teste' });
      expect(alterou).toMatchObject({ acao: 'ALTERAR', antes: r, depois: r2 });
    }));

  it('aceita cadastro.gerenciar ou catalogo.gerenciar', () =>
    amb.isolado(async () => {
      await expect(caso.executar(amb.fx.usuario(['catalogo.gerenciar']), { dados: { nome: 'Esp Catálogo Teste' } })).resolves.toMatchObject({
        nome: 'Esp Catálogo Teste',
      });
      await expect(caso.executar(amb.fx.usuario(['sigtap.ver']), { dados: { nome: 'X' } })).rejects.toBeInstanceOf(ErroSemPermissao);
    }));

  it('criar com nome repetido (sem diferenciar caixa) devolve a existente, sem nova auditoria', () =>
    amb.isolado(async () => {
      const e = await amb.fx.especialidade('Cardiologia Teste Dup');
      const r = await caso.executar(gestor(), { dados: { nome: 'CARDIOLOGIA teste dup' } });
      expect(r).toEqual({ id: e.id, nome: 'Cardiologia Teste Dup' });
      expect(await amb.fx.auditorias('especialidade', String(e.id))).toHaveLength(0);
    }));

  it('alterar para nome de outra (sem diferenciar caixa) dá 409', () =>
    amb.isolado(async () => {
      await amb.fx.especialidade('Ortopedia Teste Dup');
      const outra = await amb.fx.especialidade();
      const p = caso.executar(gestor(), { id: outra.id, dados: { nome: 'ortopedia teste dup' } });
      await expect(p).rejects.toBeInstanceOf(ErroConflito);
      await expect(caso.executar(gestor(), { id: outra.id, dados: { nome: 'ortopedia teste dup' } })).rejects.toThrow(
        'Já existe especialidade com esse nome',
      );
      // Mudar só a caixa do próprio nome não é duplicidade.
      await expect(caso.executar(gestor(), { id: outra.id, dados: { nome: outra.nome.toUpperCase() } })).resolves.toMatchObject({ id: outra.id });
    }));

  it('nome obrigatório; inexistente dá 404', () =>
    amb.isolado(async () => {
      await expect(caso.executar(gestor(), { dados: { nome: '  ' } })).rejects.toThrow('Nome obrigatório');
      await expect(caso.executar(gestor(), { id: 987654, dados: { nome: 'Inexistente Teste' } })).rejects.toThrow(
        'especialidade não encontrado(a)',
      );
    }));
});
