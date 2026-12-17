import { ehCodigoSigtap, tipoDoProcedimento, tipoPorGrupo } from './procedimento';

describe('tipoPorGrupo', () => {
  it.each([
    ['0405030169', 'CIRURGIA'],
    ['0401010015', 'CIRURGIA'],
    ['0301010072', 'CONSULTA'],
    ['0205020046', 'EXAME'],
    ['0211060020', 'EXAME'],
    ['0302050019', 'OUTRO'],
    ['0303010010', 'OUTRO'],
    ['0701010010', 'OUTRO'],
  ])('%s -> %s', (codigo, tipo) => {
    expect(tipoPorGrupo(codigo)).toBe(tipo);
  });
});

describe('tipoDoProcedimento', () => {
  it('usa o tipo informado quando é válido', () => {
    expect(tipoDoProcedimento('CONSULTA', '0405030169')).toBe('CONSULTA');
  });
  it.each([undefined, null, '', 'cirurgia', 'XPTO'])('tipo inválido (%p) cai no tipo pelo grupo do SIGTAP', (t) => {
    expect(tipoDoProcedimento(t, '0405030169')).toBe('CIRURGIA');
  });
});

describe('ehCodigoSigtap', () => {
  it('exige 10 dígitos', () => {
    expect(ehCodigoSigtap('0405030169')).toBe(true);
    expect(ehCodigoSigtap('040503016')).toBe(false);
    expect(ehCodigoSigtap('04.05.03.016-9')).toBe(false);
    expect(ehCodigoSigtap('')).toBe(false);
  });
});
