import { limiteDaLinhaDeComando } from './rotina-sigtap';

describe('limiteDaLinhaDeComando', () => {
  it('lê --limite=N, --limite N ou SIGTAP_LIMITE', () => {
    expect(limiteDaLinhaDeComando(['--limite=25'], {})).toBe(25);
    expect(limiteDaLinhaDeComando(['--limite', '30'], { SIGTAP_LIMITE: '5' })).toBe(30);
    expect(limiteDaLinhaDeComando([], { SIGTAP_LIMITE: '5' })).toBe(5);
  });
  it('ausente: undefined (padrão do caso de uso)', () => {
    expect(limiteDaLinhaDeComando([], {})).toBeUndefined();
    expect(limiteDaLinhaDeComando([], { SIGTAP_LIMITE: '' })).toBeUndefined();
  });
});
