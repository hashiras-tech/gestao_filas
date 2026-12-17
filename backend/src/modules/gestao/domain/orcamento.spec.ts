import { valoresDoOrcamento } from './orcamento';

describe('valoresDoOrcamento', () => {
  it('aceita números e textos numéricos >= 0', () => {
    expect(valoresDoOrcamento({ tetoMac: '1000.5', atencaoEspecializada: 200, faec: 0, comprometido: '30' })).toEqual({
      tetoMac: 1000.5, atencaoEspecializada: 200, faec: 0, comprometido: 30,
    });
  });
  it.each(['tetoMac', 'atencaoEspecializada', 'faec', 'comprometido'])('%s negativo, ausente ou não numérico é inválido', (k) => {
    const ok = { tetoMac: 1, atencaoEspecializada: 1, faec: 1, comprometido: 1 };
    for (const v of [-0.01, undefined, 'abc', Infinity]) expect(() => valoresDoOrcamento({ ...ok, [k]: v })).toThrow(`Valor inválido: ${k}`);
  });
  it('valida na ordem do legado', () => {
    expect(() => valoresDoOrcamento({ comprometido: -1 })).toThrow('Valor inválido: tetoMac');
  });
});
