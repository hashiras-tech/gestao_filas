import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroConflito, ErroSemPermissao } from '../../../../shared/domain/erros';
import { SalvarRegiao } from './salvar-regiao';

describe('SalvarRegiao (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: SalvarRegiao;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(SalvarRegiao);
  });
  afterAll(() => amb.fechar());

  const gestor = () => amb.fx.usuario(['cadastro.gerenciar']);

  it('cria e altera com auditoria', () =>
    amb.isolado(async () => {
      const r = await caso.executar(gestor(), { dados: { nome: ' Região Norte Teste ' } });
      expect(r).toEqual({ id: expect.any(Number), nome: 'Região Norte Teste' });
      const r2 = await caso.executar(gestor(), { id: r.id, dados: { nome: 'Região Sul Teste' } });
      expect(r2).toEqual({ id: r.id, nome: 'Região Sul Teste' });
      const [criou, alterou] = await amb.fx.auditorias('região', String(r.id));
      expect(criou).toMatchObject({ acao: 'CRIAR', resumo: 'Criou região: Região Norte Teste', depois: r });
      expect(alterou).toMatchObject({ acao: 'ALTERAR', resumo: 'Alterou região: Região Sul Teste', antes: r, depois: r2 });
    }));

  it('exige cadastro.gerenciar', () =>
    amb.isolado(async () => {
      await expect(caso.executar(amb.fx.usuario(['parametro.gerenciar']), { dados: { nome: 'X' } })).rejects.toBeInstanceOf(ErroSemPermissao);
    }));

  it('nome obrigatório; inexistente dá 404', () =>
    amb.isolado(async () => {
      await expect(caso.executar(gestor(), { dados: {} })).rejects.toThrow('Nome obrigatório');
      await expect(caso.executar(gestor(), { id: 987654, dados: { nome: 'X' } })).rejects.toThrow('região não encontrado(a)');
    }));

  it('nome repetido dá conflito (não 500) e não aborta a transação', () =>
    amb.isolado(async () => {
      const existente = await amb.fx.regiao();
      const p = caso.executar(gestor(), { dados: { nome: existente.nome } });
      await expect(p).rejects.toBeInstanceOf(ErroConflito);
      await expect(caso.executar(gestor(), { dados: { nome: existente.nome } })).rejects.toThrow('Já existe região com esse nome');
      expect(await caso.executar(gestor(), { dados: { nome: `${existente.nome} B` } })).toMatchObject({ nome: `${existente.nome} B` });
    }));
});
