import { limiteDeSincronizacao } from './sincronizacao';

describe('limiteDeSincronizacao', () => {
  it('padrão 40', () => {
    expect(limiteDeSincronizacao(undefined)).toBe(40);
    expect(limiteDeSincronizacao(null)).toBe(40);
  });
  it('aceita inteiro de 1 a 1000 (inclusive texto)', () => {
    expect(limiteDeSincronizacao(1)).toBe(1);
    expect(limiteDeSincronizacao('1000')).toBe(1000);
  });
  it.each([0, -1, 1.5, 1001, 'x', ''])('rejeita %p', (v) => {
    expect(() => limiteDeSincronizacao(v)).toThrow('Limite inválido');
  });
});
