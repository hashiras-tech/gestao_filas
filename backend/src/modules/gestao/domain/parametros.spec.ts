import { alteracaoDeParametros, diasDeAlerta, paraAuditoria } from './parametros';

describe('alteracaoDeParametros', () => {
  it('só considera as chaves enviadas e normaliza para inteiro', () => {
    expect(alteracaoDeParametros({ alerta_analise_dias: '20', alerta_regulador_dias: 3.7, outra: 'x' })).toEqual({
      alerta_analise_dias: '20', alerta_regulador_dias: '3',
    });
    expect(alteracaoDeParametros({})).toEqual({});
  });
  it.each(['alerta_analise_dias', 'alerta_pendencia_dias', 'alerta_regulador_dias'])('%s precisa ser inteiro >= 1', (k) => {
    for (const v of [0, -1, '', 'abc', null]) expect(() => alteracaoDeParametros({ [k]: v })).toThrow(`Valor inválido para ${k}: use de 1 a 365`);
  });
  it.each([
    ['sessao_inatividade_min', 5, 240],
    ['captura_validade_min', 5, 60],
    ['anexo_max_mb', 1, 25],
    ['alerta_analise_dias', 1, 365],
  ] as const)('%s aceita de %i a %i', (k, min, max) => {
    expect(alteracaoDeParametros({ [k]: min })).toEqual({ [k]: String(min) });
    expect(alteracaoDeParametros({ [k]: String(max) })).toEqual({ [k]: String(max) });
    for (const v of [min - 1, max + 1]) expect(() => alteracaoDeParametros({ [k]: v })).toThrow(`Valor inválido para ${k}: use de ${min} a ${max}`);
  });
  it('data de corte no formato AAAA-MM-DD', () => {
    expect(alteracaoDeParametros({ corte_acervo: '2027-01-01' })).toEqual({ corte_acervo: '2027-01-01' });
    for (const v of ['01/01/2027', '2027-02-30', '', null]) expect(() => alteracaoDeParametros({ corte_acervo: v })).toThrow('Data de corte inválida');
  });
  it('valida tudo antes de alterar qualquer coisa (inválido no fim invalida o lote)', () => {
    expect(() => alteracaoDeParametros({ alerta_analise_dias: 10, corte_acervo: 'x' })).toThrow('Data de corte inválida');
  });
});

describe('diasDeAlerta', () => {
  it('padrões 15/15/7', () => {
    expect(diasDeAlerta({})).toEqual({ analise: 15, pendencia: 15, regulador: 7 });
    expect(diasDeAlerta({ alerta_analise_dias: '30', alerta_pendencia_dias: '5', alerta_regulador_dias: '2' })).toEqual({
      analise: 30, pendencia: 5, regulador: 2,
    });
  });
});

describe('paraAuditoria', () => {
  it('não leva a data da sincronização SIGTAP para a auditoria', () => {
    expect(paraAuditoria({ a: '1', sigtap_ultima_sync: '{}' })).toEqual({ a: '1' });
  });
});
