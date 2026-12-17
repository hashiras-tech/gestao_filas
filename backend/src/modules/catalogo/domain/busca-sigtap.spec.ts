import { termoDaBuscaSigtap } from './busca-sigtap';

describe('termoDaBuscaSigtap', () => {
  it.each(['0408040076', '04.08.04.007-6', ' 04 08 04 007 6 ', '04.08.04.007-6\t'])('código com ou sem pontuação: %p', (t) => {
    expect(termoDaBuscaSigtap(t)).toEqual({ codigo: t.replace(/\D/g, '') });
  });
  it('prefixo parcial continua valendo', () => expect(termoDaBuscaSigtap('04.08')).toEqual({ codigo: '0408' }));
  it('com letra é busca por nome', () => {
    expect(termoDaBuscaSigtap('artroplastia')).toEqual({ nome: 'artroplastia' });
    expect(termoDaBuscaSigtap('0408 quadril')).toEqual({ nome: '0408 quadril' });
  });
  it('vazio ou só pontuação: sem filtro', () => {
    expect(termoDaBuscaSigtap('  ')).toBeNull();
    expect(termoDaBuscaSigtap('.-')).toBeNull();
  });
});
