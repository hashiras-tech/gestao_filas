import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroSemPermissao } from '../../../../shared/domain/erros';
import { SalvarPrestador } from './salvar-prestador';

describe('SalvarPrestador (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: SalvarPrestador;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(SalvarPrestador);
  });
  afterAll(() => amb.fechar());

  const gestor = () => amb.fx.usuario(['cadastro.gerenciar']);

  it('cria com CNPJ normalizado e audita', () =>
    amb.isolado(async () => {
      const r = await caso.executar(gestor(), {
        dados: { nome: ' Hospital Teste ', razaoSocial: 'Hospital Teste LTDA', cnpj: '11.222.333/0001-81', servicos: '' },
      });
      expect(r).toEqual({ id: expect.any(Number), nome: 'Hospital Teste', razaoSocial: 'Hospital Teste LTDA', cnpj: '11222333000181', servicos: null });
      const [a] = await amb.fx.auditorias('prestador', String(r.id));
      expect(a).toMatchObject({ acao: 'CRIAR', resumo: 'Criou prestador: Hospital Teste', depois: r });
    }));

  it('altera e limpa o CNPJ', () =>
    amb.isolado(async () => {
      const p = await amb.fx.prestador({ cnpj: '11222333000181' });
      const r = await caso.executar(gestor(), { id: p.id, dados: { nome: 'Novo Nome', cnpj: '' } });
      expect(r).toMatchObject({ id: p.id, nome: 'Novo Nome', cnpj: null });
      const [a] = await amb.fx.auditorias('prestador', String(p.id));
      expect(a).toMatchObject({ acao: 'ALTERAR', antes: { cnpj: '11222333000181' }, depois: { cnpj: null } });
    }));

  it('exige cadastro.gerenciar', () =>
    amb.isolado(async () => {
      await expect(caso.executar(amb.fx.usuario(['financeiro.editar']), { dados: { nome: 'X' } })).rejects.toBeInstanceOf(ErroSemPermissao);
    }));

  it('nome obrigatório, CNPJ inválido, inexistente', () =>
    amb.isolado(async () => {
      await expect(caso.executar(gestor(), { dados: { nome: '' } })).rejects.toThrow('Nome obrigatório');
      await expect(caso.executar(gestor(), { dados: { nome: 'X', cnpj: '11222333000182' } })).rejects.toThrow('CNPJ inválido');
      await expect(caso.executar(gestor(), { id: 987654, dados: { nome: 'X' } })).rejects.toThrow('prestador não encontrado(a)');
    }));

  it('CNPJ já cadastrado dá conflito (não 500)', () =>
    amb.isolado(async () => {
      await amb.fx.prestador({ cnpj: '11222333000181' });
      await expect(caso.executar(gestor(), { dados: { nome: 'Outro', cnpj: '11222333000181' } })).rejects.toThrow(
        'Já existe prestador com esse CNPJ',
      );
    }));
});
