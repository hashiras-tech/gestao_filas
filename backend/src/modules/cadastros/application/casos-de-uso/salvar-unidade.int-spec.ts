import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroNaoEncontrado, ErroSemPermissao } from '../../../../shared/domain/erros';
import { SalvarUnidade } from './salvar-unidade';

describe('SalvarUnidade (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: SalvarUnidade;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(SalvarUnidade);
  });
  afterAll(() => amb.fechar());

  const gestor = () => amb.fx.usuario(['cadastro.gerenciar'], { nome: 'Gerente' });

  it('cria com auditoria CRIAR (depois = linha gravada)', () =>
    amb.isolado(async () => {
      const regiao = await amb.fx.regiao();
      const r = await caso.executar(gestor(), { dados: { nome: ' UBS Nova ', tipo: 'UBS', regiaoId: String(regiao.id) } });
      expect(r).toEqual({ id: expect.any(Number), nome: 'UBS Nova', tipo: 'UBS', regiaoId: regiao.id });
      const [a] = await amb.fx.auditorias('unidade', String(r.id));
      expect(a).toMatchObject({ acao: 'CRIAR', usuarioNome: 'Gerente', resumo: 'Criou unidade: UBS Nova', antes: null, depois: r });
    }));

  it('altera com auditoria ALTERAR (antes e depois)', () =>
    amb.isolado(async () => {
      const u = await amb.fx.unidade({ nome: 'UBS Velha', tipo: 'UBS' });
      const r = await caso.executar(gestor(), { id: u.id, dados: { nome: 'UPA Nova', tipo: 'UPA' } });
      expect(r).toEqual({ id: u.id, nome: 'UPA Nova', tipo: 'UPA', regiaoId: null });
      const [a] = await amb.fx.auditorias('unidade', String(u.id));
      expect(a).toMatchObject({
        acao: 'ALTERAR', resumo: 'Alterou unidade: UPA Nova',
        antes: { id: u.id, nome: 'UBS Velha', tipo: 'UBS', regiaoId: null }, depois: r,
      });
    }));

  it('exige cadastro.gerenciar', () =>
    amb.isolado(async () => {
      await expect(caso.executar(amb.fx.usuario(['catalogo.gerenciar']), { dados: { nome: 'X', tipo: 'UBS' } })).rejects.toBeInstanceOf(
        ErroSemPermissao,
      );
    }));

  it('nome obrigatório e tipo inválido', () =>
    amb.isolado(async () => {
      await expect(caso.executar(gestor(), { dados: { nome: ' ', tipo: 'UBS' } })).rejects.toThrow('Nome obrigatório');
      await expect(caso.executar(gestor(), { dados: { nome: 'X', tipo: 'CLINICA' } })).rejects.toThrow('Tipo inválido');
    }));

  it('alterar inexistente: 404 com a mensagem do legado', () =>
    amb.isolado(async () => {
      const p = caso.executar(gestor(), { id: 987654, dados: { nome: 'X', tipo: 'UBS' } });
      await expect(p).rejects.toBeInstanceOf(ErroNaoEncontrado);
      await expect(caso.executar(gestor(), { id: 987654, dados: { nome: 'X', tipo: 'UBS' } })).rejects.toThrow('unidade não encontrado(a)');
    }));

  it('região inexistente dá erro de validação (não 500)', () =>
    amb.isolado(async () => {
      await expect(caso.executar(gestor(), { dados: { nome: 'X', tipo: 'UBS', regiaoId: 987654 } })).rejects.toThrow('Região não encontrada');
    }));
});
