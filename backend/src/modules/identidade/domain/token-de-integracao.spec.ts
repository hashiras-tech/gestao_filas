import { ehTokenDeIntegracao, integracaoPode, PedidoDeToken } from './token-de-integracao';

describe('token de integração', () => {
  it('exige nome e limita a validade (padrão 90 dias, máx. 365)', () => {
    expect(PedidoDeToken.criar({ nome: ' Open WebUI ' })).toMatchObject({ nome: 'Open WebUI', validadeDias: 90 });
    expect(() => PedidoDeToken.criar({ nome: '' })).toThrow('Dê um nome ao token');
    expect(() => PedidoDeToken.criar({ nome: 'x', validadeDias: 366 })).toThrow('Validade deve ser de 1 a 365 dias');
    expect(() => PedidoDeToken.criar({ nome: 'x', validadeDias: 0 })).toThrow('Validade');
    expect(PedidoDeToken.criar({ nome: 'x', validadeDias: '30' }).expiraEm(new Date('2026-12-14T00:00:00Z')).toISOString()).toBe('2027-01-13T00:00:00.000Z');
  });

  it('só consultas e o registro de uso de ferramentas de IA', () => {
    expect(integracaoPode('GET', '/api/guias?status=ABERTOS')).toBe(true);
    expect(integracaoPode('POST', '/api/auditoria/ferramentas-ia')).toBe(true);
    for (const [m, c] of [['POST', '/api/guias'], ['PUT', '/api/usuarios/1'], ['DELETE', '/api/papeis/2'], ['POST', '/api/guias/x/regulacao'], ['PATCH', '/api/guias/x/status'], ['POST', '/api/auditoria/ferramentas-ia/../../usuarios']]) {
      expect(integracaoPode(m, c)).toBe(false);
    }
  });

  it('reconhece o prefixo', () => {
    expect(ehTokenDeIntegracao('gf_abc')).toBe(true);
    expect(ehTokenDeIntegracao('eyJhbGciOi...')).toBe(false);
  });
});
