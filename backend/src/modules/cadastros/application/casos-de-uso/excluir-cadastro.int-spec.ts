import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroConflito, ErroNaoEncontrado, ErroSemPermissao } from '../../../../shared/domain/erros';
import { ExcluirCadastro } from './excluir-cadastro';

describe('ExcluirCadastro (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: ExcluirCadastro;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(ExcluirCadastro);
  });
  afterAll(() => amb.fechar());

  const gestor = () => amb.fx.usuario(['cadastro.gerenciar'], { nome: 'Gerente' });

  it('exclui cada cadastro livre e audita EXCLUIR com o estado anterior', () =>
    amb.isolado(async () => {
      const regiao = await amb.fx.regiao();
      const unidade = await amb.fx.unidade({ tipo: 'PSF' });
      const prestador = await amb.fx.prestador();
      const esp = await amb.fx.especialidade();
      const casos = [
        ['regioes', 'região', regiao.id, { id: regiao.id, nome: regiao.nome }],
        ['unidades', 'unidade', unidade.id, { id: unidade.id, nome: unidade.nome, tipo: 'PSF', regiaoId: null }],
        ['prestadores', 'prestador', prestador.id, { id: prestador.id, nome: prestador.nome, razaoSocial: null, cnpj: null, servicos: null }],
        ['especialidades', 'especialidade', esp.id, { id: esp.id, nome: esp.nome }],
      ] as const;
      for (const [recurso, entidade, id, antes] of casos) {
        expect(await caso.executar(gestor(), { recurso, id })).toEqual({ ok: true });
        const [a] = await amb.fx.auditorias(entidade, String(id));
        expect(a).toMatchObject({ acao: 'EXCLUIR', usuarioNome: 'Gerente', resumo: `Excluiu ${entidade}: ${antes.nome}`, antes, depois: null });
        await expect(caso.executar(gestor(), { recurso, id })).rejects.toThrow(`${entidade} não encontrado(a)`);
      }
    }));

  it('em uso (chave estrangeira): 409 com a mensagem do legado, sem excluir e sem abortar a transação', () =>
    amb.isolado(async () => {
      const regiao = await amb.fx.regiao();
      await amb.fx.unidade({ regiaoId: regiao.id });
      const proc = await amb.fx.procedimento();
      const p = caso.executar(gestor(), { recurso: 'regioes', id: regiao.id });
      await expect(p).rejects.toBeInstanceOf(ErroConflito);
      await expect(caso.executar(gestor(), { recurso: 'regioes', id: regiao.id })).rejects.toThrow(
        'Não é possível excluir: região está em uso. Desative ou altere os registros ligados a ele.',
      );
      await expect(caso.executar(gestor(), { recurso: 'especialidades', id: proc.especialidadeId })).rejects.toThrow(
        'Não é possível excluir: especialidade está em uso. Desative ou altere os registros ligados a ele.',
      );
      // A transação segue utilizável e nada foi excluído nem auditado.
      expect(await amb.fx.auditorias('região', String(regiao.id))).toHaveLength(0);
    }));

  it('exige cadastro.gerenciar (inclusive para especialidades)', () =>
    amb.isolado(async () => {
      const esp = await amb.fx.especialidade();
      await expect(caso.executar(amb.fx.usuario(['catalogo.gerenciar']), { recurso: 'especialidades', id: esp.id })).rejects.toBeInstanceOf(
        ErroSemPermissao,
      );
    }));

  it('recurso desconhecido: 404', () =>
    amb.isolado(async () => {
      const p = caso.executar(gestor(), { recurso: 'papeis' as never, id: 1 });
      await expect(p).rejects.toBeInstanceOf(ErroNaoEncontrado);
      await expect(caso.executar(gestor(), { recurso: 'papeis' as never, id: 1 })).rejects.toThrow('Recurso não encontrado');
    }));
});
