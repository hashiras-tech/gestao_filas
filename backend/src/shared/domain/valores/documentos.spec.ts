import { cnpjValido, cnsValido, codigoCid, cpfValido } from './documentos';
import { ehDataIso } from './texto';

describe('documentos', () => {
  it('CPF', () => {
    expect(cpfValido('52998224725')).toBe(true);
    expect(cpfValido('11111111111')).toBe(false);
    expect(cpfValido('5299822472')).toBe(false);
  });
  it('CNS definitivo e provisório', () => {
    expect(cnsValido('702648139057318')).toBe(true);
    expect(cnsValido('809153726405821')).toBe(true);
    expect(cnsValido('302648139057318')).toBe(false); // prefixo 3 não existe
  });
  it('CNPJ', () => {
    expect(cnpjValido('11222333000181')).toBe(true);
    expect(cnpjValido('11222333000182')).toBe(false);
  });
  it('CID', () => {
    expect(codigoCid(' m16.9 ')).toBe('M169');
  });
  it('data ISO real', () => {
    expect(ehDataIso('2024-02-29')).toBe(true);
    expect(ehDataIso('2023-02-29')).toBe(false);
  });
});
