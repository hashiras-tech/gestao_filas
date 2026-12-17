import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroSemPermissao } from '../../../../shared/domain/erros';
import { CadastrarGuia } from '../../../guias/application/casos-de-uso/cadastrar-guia';
import { ConsultarFinanceiro } from './consultar-financeiro';
import { SalvarOrcamento } from './salvar-orcamento';

describe('ConsultarFinanceiro e SalvarOrcamento (integração)', () => {
  let amb: AmbienteDeTeste;
  let consultar: ConsultarFinanceiro;
  let salvar: SalvarOrcamento;
  beforeAll(async () => {
    amb = await criarAmbiente();
    consultar = amb.get(ConsultarFinanceiro);
    salvar = amb.get(SalvarOrcamento);
  });
  afterAll(() => amb.fechar());

  const editor = () => amb.fx.usuario(['financeiro.editar'], { nome: 'Financeiro' });
  const orc = { tetoMac: 1000.5, atencaoEspecializada: 200, faec: 30.25, comprometido: 0 };

  describe('ConsultarFinanceiro', () => {
    it('orçamento e demanda por procedimento (só guias abertas contam)', () =>
      amb.isolado(async () => {
        await amb.ctx.db.execute(sql`UPDATE orcamento SET teto_mac = 10, atencao_especializada = 20, faec = 30, comprometido = 5 WHERE id = 1`);
        const proc = await amb.fx.procedimento({ valor: 1000.5 });
        const vazio = await amb.fx.procedimento({ valor: 50 });
        const cadastrar = amb.get(CadastrarGuia);
        const u = amb.fx.usuario(['guia.cadastrar']);
        const ids: string[] = [];
        for (let i = 0; i < 3; i++) ids.push((await cadastrar.executar(u, { campos: await amb.fx.camposDeGuia({ procedimentoId: String(proc.id) }) })).id);
        await amb.ctx.db.execute(sql`UPDATE guia SET status = 'DEVOLVIDO' WHERE id = ${ids[1]}`); // aberta
        await amb.ctx.db.execute(sql`UPDATE guia SET status = 'ENCERRADO' WHERE id = ${ids[2]}`); // não conta

        const r = await consultar.executar(amb.fx.usuario(['financeiro.ver']));
        expect(r.orcamento).toEqual({ id: 1, tetoMac: 10, atencaoEspecializada: 20, faec: 30, comprometido: 5 });
        expect(r.linhas).toContainEqual({
          procedimentoId: proc.id, procedimento: proc.nome, sigtapCodigo: proc.sigtapCodigo, pacientes: 2, valor: 1000.5, demanda: 2001,
        });
        expect(r.linhas).toContainEqual(expect.objectContaining({ procedimentoId: vazio.id, pacientes: 0, demanda: 0 }));
        const pac = r.linhas.map((l) => l.pacientes);
        expect(pac).toEqual([...pac].sort((a, b) => b - a));
      }));

    it('sem orçamento gravado devolve null', () =>
      amb.isolado(async () => {
        await amb.ctx.db.execute(sql`DELETE FROM orcamento`);
        expect((await consultar.executar(amb.fx.usuario(['financeiro.ver']))).orcamento).toBeNull();
      }));

    it('exige financeiro.ver', () =>
      amb.isolado(async () => {
        await expect(consultar.executar(amb.fx.usuario(['financeiro.editar']))).rejects.toBeInstanceOf(ErroSemPermissao);
      }));
  });

  describe('SalvarOrcamento', () => {
    it('grava, devolve e audita antes/depois', () =>
      amb.isolado(async () => {
        await amb.ctx.db.execute(sql`UPDATE orcamento SET teto_mac = 1, atencao_especializada = 2, faec = 3, comprometido = 4 WHERE id = 1`);
        const r = await salvar.executar(editor(), { ...orc, tetoMac: '1000.5' });
        expect(r).toEqual({ id: 1, ...orc });
        expect((await consultar.executar(amb.fx.usuario(['financeiro.ver']))).orcamento).toEqual(r);
        const a = (await amb.fx.auditorias('orcamento', '1')).at(-1);
        expect(a).toMatchObject({
          acao: 'ALTERAR', usuarioNome: 'Financeiro', resumo: 'Alterou o orçamento municipal',
          antes: { id: 1, tetoMac: 1, atencaoEspecializada: 2, faec: 3, comprometido: 4 }, depois: r,
        });
      }));

    it('cria a linha se não existir (antes = null)', () =>
      amb.isolado(async () => {
        await amb.ctx.db.execute(sql`DELETE FROM orcamento`);
        expect(await salvar.executar(editor(), orc)).toEqual({ id: 1, ...orc });
        expect((await amb.fx.auditorias('orcamento', '1')).at(-1)).toMatchObject({ antes: null });
      }));

    it('valores negativos ou não numéricos: 400 com o campo', () =>
      amb.isolado(async () => {
        await expect(salvar.executar(editor(), { ...orc, faec: -1 })).rejects.toThrow('Valor inválido: faec');
        await expect(salvar.executar(editor(), { ...orc, comprometido: 'x' })).rejects.toThrow('Valor inválido: comprometido');
      }));

    it('exige financeiro.editar', () =>
      amb.isolado(async () => {
        await expect(salvar.executar(amb.fx.usuario(['financeiro.ver']), orc)).rejects.toBeInstanceOf(ErroSemPermissao);
      }));
  });
});
