import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroSemPermissao } from '../../../../shared/domain/erros';
import { LerParametros } from './ler-parametros';
import { SalvarParametros } from './salvar-parametros';

describe('LerParametros e SalvarParametros (integração)', () => {
  let amb: AmbienteDeTeste;
  let ler: LerParametros;
  let salvar: SalvarParametros;
  beforeAll(async () => {
    amb = await criarAmbiente();
    ler = amb.get(LerParametros);
    salvar = amb.get(SalvarParametros);
  });
  afterAll(() => amb.fechar());

  const gerente = () => amb.fx.usuario(['parametro.gerenciar'], { nome: 'Gerente' });

  describe('LerParametros', () => {
    it('devolve todos os parâmetros (padrões das migrations)', () =>
      amb.isolado(async () => {
        await amb.fx.parametro('corte_acervo', '2026-12-01');
        expect(await ler.executar(gerente())).toMatchObject({
          alerta_analise_dias: expect.any(String),
          alerta_pendencia_dias: expect.any(String),
          alerta_regulador_dias: expect.any(String),
          corte_acervo: '2026-12-01',
        });
      }));

    it('aceita parametro.gerenciar ou alertas.ver; outros não', () =>
      amb.isolado(async () => {
        await expect(ler.executar(amb.fx.usuario(['alertas.ver']))).resolves.toHaveProperty('alerta_analise_dias');
        await expect(ler.executar(amb.fx.usuario(['painel.ver']))).rejects.toBeInstanceOf(ErroSemPermissao);
      }));
  });

  describe('SalvarParametros', () => {
    it('altera alertas e corte, devolve todos e audita antes/depois sem sigtap_ultima_sync', () =>
      amb.isolado(async () => {
        await amb.fx.parametro('alerta_analise_dias', '15');
        await amb.fx.parametro('corte_acervo', '2026-12-01');
        await amb.fx.parametro('sigtap_ultima_sync', '{"em":"x"}');
        const r = await salvar.executar(gerente(), { alerta_analise_dias: '20', corte_acervo: '2027-01-01' });
        expect(r).toMatchObject({ alerta_analise_dias: '20', corte_acervo: '2027-01-01', sigtap_ultima_sync: '{"em":"x"}' });
        expect(await ler.executar(gerente())).toEqual(r);
        const a = (await amb.fx.auditorias('parametro')).at(-1)!;
        expect(a).toMatchObject({
          acao: 'ALTERAR', entidadeId: null, usuarioNome: 'Gerente', resumo: 'Alterou parâmetros do sistema',
          antes: expect.objectContaining({ alerta_analise_dias: '15', corte_acervo: '2026-12-01' }),
          depois: expect.objectContaining({ alerta_analise_dias: '20', corte_acervo: '2027-01-01' }),
        });
        expect(a.antes).not.toHaveProperty('sigtap_ultima_sync');
        expect(a.depois).not.toHaveProperty('sigtap_ultima_sync');
      }));

    it('exige parametro.gerenciar (alertas.ver só lê)', () =>
      amb.isolado(async () => {
        await expect(salvar.executar(amb.fx.usuario(['alertas.ver']), { alerta_analise_dias: 5 })).rejects.toBeInstanceOf(ErroSemPermissao);
      }));

    it('valores inválidos: mensagem do legado e nada é alterado', () =>
      amb.isolado(async () => {
        await amb.fx.parametro('alerta_pendencia_dias', '15');
        await expect(salvar.executar(gerente(), { alerta_pendencia_dias: 0 })).rejects.toThrow('Valor inválido para alerta_pendencia_dias: use de 1 a 365');
        await expect(salvar.executar(gerente(), { alerta_regulador_dias: 'abc' })).rejects.toThrow('Valor inválido para alerta_regulador_dias: use de 1 a 365');
        await expect(salvar.executar(gerente(), { alerta_pendencia_dias: 9, corte_acervo: '31/12/2026' })).rejects.toThrow(
          'Data de corte inválida',
        );
        expect((await ler.executar(gerente())).alerta_pendencia_dias).toBe('15');
      }));

    it('chaves desconhecidas são ignoradas (não cria parâmetro)', () =>
      amb.isolado(async () => {
        const r = await salvar.executar(gerente(), { sigtap_ultima_sync: 'hack', qualquer: '1' } as Record<string, unknown>);
        expect(r).not.toHaveProperty('qualquer');
        expect(r.sigtap_ultima_sync).not.toBe('hack');
      }));
  });
});
