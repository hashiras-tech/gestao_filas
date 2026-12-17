import { UsoDeFerramentaIa } from './uso-de-ferramenta-ia';

describe('UsoDeFerramentaIa', () => {
  const base = { ferramenta: 'listar_fila', argumentos: ['status', 'busca'], perfil: 'COMPLETO', dadosPessoais: true, sucesso: true, cliente: 'claude-code/2.1' };

  it('normaliza e monta o resumo', () => {
    const u = UsoDeFerramentaIa.criar(base);
    expect(u).toMatchObject({ ferramenta: 'listar_fila', argumentos: ['busca', 'status'], dadosPessoais: true });
    expect(u.resumo).toBe('Ferramenta listar_fila via MCP (claude-code/2.1)');
    expect(UsoDeFerramentaIa.criar({ ...base, sucesso: false, cliente: '' }).resumo).toBe('Ferramenta listar_fila via MCP — erro');
  });

  it.each([['123.456.789-09'], ['Maria da Silva'], ['busca=123'], ['x'.repeat(41)]])('recusa valor disfarçado de argumento: %p', (a) => {
    expect(() => UsoDeFerramentaIa.criar({ ...base, argumentos: [a] })).toThrow('Argumentos devem ser só nomes (sem valores)');
  });

  it('recusa ferramenta e perfil inválidos', () => {
    expect(() => UsoDeFerramentaIa.criar({ ...base, ferramenta: 'DROP TABLE' })).toThrow('Nome de ferramenta inválido');
    expect(() => UsoDeFerramentaIa.criar({ ...base, perfil: 'TUDO' })).toThrow('Perfil inválido');
  });
});
