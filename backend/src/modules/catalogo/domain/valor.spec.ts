import { ErroValidacao } from '../../../shared/domain/erros';
import { novoValorDoProcedimento, valorAposSincronizacao, valoresDiferem } from './valor';

describe('Política de valor do procedimento (manual x oficial)', () => {
  const automatico = { valor: 100, manual: false };
  const manual = { valor: 250, manual: true };

  it('sem valor nem valorManual: mantém como está', () => {
    expect(novoValorDoProcedimento(automatico, {}, null)).toEqual(automatico);
    expect(novoValorDoProcedimento(manual, {}, null)).toEqual(manual);
  });

  it('informar o valor marca como manual', () => {
    expect(novoValorDoProcedimento(automatico, { valor: 180.5 }, null)).toEqual({ valor: 180.5, manual: true });
  });

  it('aceita valor como texto de formulário', () => {
    expect(novoValorDoProcedimento(automatico, { valor: '99.9' }, null)).toEqual({ valor: 99.9, manual: true });
  });

  it('valorManual=false volta ao valor oficial do SIGTAP (mesmo se veio valor junto)', () => {
    expect(novoValorDoProcedimento(manual, { valorManual: false }, 120)).toEqual({ valor: 120, manual: false });
    expect(novoValorDoProcedimento(manual, { valor: 999, valorManual: false }, 120)).toEqual({ valor: 120, manual: false });
  });

  it('valorManual=false sem valor oficial conhecido mantém o valor e desmarca o manual', () => {
    expect(novoValorDoProcedimento(manual, { valorManual: false }, null)).toEqual({ valor: 250, manual: false });
  });

  it('valorManual=true sozinho não muda nada (só o valor informado torna manual)', () => {
    expect(novoValorDoProcedimento(automatico, { valorManual: true }, 120)).toEqual(automatico);
  });

  it.each([-1, 'abc', '', null, Number.NaN, Number.POSITIVE_INFINITY])('valor inválido (%p) é erro de validação', (v) => {
    expect(() => novoValorDoProcedimento(automatico, { valor: v }, null)).toThrow(new ErroValidacao('Valor inválido'));
  });

  it('valor zero é aceito', () => {
    expect(novoValorDoProcedimento(automatico, { valor: 0 }, null)).toEqual({ valor: 0, manual: true });
  });

  it('sincronização respeita o valor manual', () => {
    expect(valorAposSincronizacao(manual, 120)).toBe(250);
    expect(valorAposSincronizacao(automatico, 120)).toBe(120);
  });

  it('diferença de valor considera tolerância de meio centavo', () => {
    expect(valoresDiferem(10, 10.004)).toBe(false);
    expect(valoresDiferem(10, 10.01)).toBe(true);
  });
});
