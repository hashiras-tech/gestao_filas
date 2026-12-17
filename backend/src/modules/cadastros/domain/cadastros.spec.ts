import {
  dadosDeEspecialidade, dadosDePrestador, dadosDeRegiao, dadosDeUnidade, ehRecursoDeCadastro, ehTipoDeUnidade,
  mensagemEmUso, mensagemNaoEncontrado, PRIORIDADE_MAX,
} from './cadastros';

describe('tipo de unidade', () => {
  it.each(['UBS', 'UPA', 'HOSPITAL', 'PSF'])('%s é válido', (t) => expect(ehTipoDeUnidade(t)).toBe(true));
  it.each(['ubs', 'CLINICA', '', null, undefined, 1])('%p é inválido', (t) => expect(ehTipoDeUnidade(t)).toBe(false));
});

describe('dadosDeUnidade', () => {
  it('apara o nome, guarda o tipo e converte a região', () => {
    expect(dadosDeUnidade({ nome: '  UBS Centro ', tipo: 'UBS', regiaoId: '3' })).toEqual({ nome: 'UBS Centro', tipo: 'UBS', regiaoId: 3 });
    expect(dadosDeUnidade({ nome: 'UPA', tipo: 'UPA', regiaoId: '' }).regiaoId).toBeNull();
  });
  it('nome obrigatório vem antes do tipo', () => {
    expect(() => dadosDeUnidade({ nome: '  ', tipo: 'X' })).toThrow('Nome obrigatório');
  });
  it('tipo inválido', () => {
    expect(() => dadosDeUnidade({ nome: 'A', tipo: 'CLINICA' })).toThrow('Tipo inválido');
    expect(() => dadosDeUnidade({ nome: 'A' })).toThrow('Tipo inválido');
  });
});

describe('dadosDeRegiao / dadosDeEspecialidade', () => {
  it('nome obrigatório e aparado', () => {
    expect(dadosDeRegiao({ nome: ' Norte ' })).toEqual({ nome: 'Norte' });
    expect(() => dadosDeRegiao({})).toThrow('Nome obrigatório');
    expect(dadosDeEspecialidade({ nome: ' Oftalmologia ' })).toEqual({ nome: 'Oftalmologia' });
    expect(() => dadosDeEspecialidade({ nome: '' })).toThrow('Nome obrigatório');
  });
});

describe('dadosDePrestador', () => {
  it('normaliza CNPJ e textos opcionais', () => {
    expect(dadosDePrestador({ nome: ' Hospital X ', cnpj: '11.222.333/0001-81', razaoSocial: ' ', servicos: ' Cirurgia ' })).toEqual({
      nome: 'Hospital X', cnpj: '11222333000181', razaoSocial: null, servicos: 'Cirurgia',
    });
    expect(dadosDePrestador({ nome: 'Y', cnpj: '' }).cnpj).toBeNull();
  });
  it('nome obrigatório antes do CNPJ', () => {
    expect(() => dadosDePrestador({ nome: '', cnpj: '123' })).toThrow('Nome obrigatório');
  });
  it('CNPJ inválido', () => {
    expect(() => dadosDePrestador({ nome: 'Y', cnpj: '11.222.333/0001-82' })).toThrow('CNPJ inválido');
    expect(() => dadosDePrestador({ nome: 'Y', cnpj: '11111111111111' })).toThrow('CNPJ inválido');
  });
});

describe('recursos e mensagens', () => {
  it('só os quatro cadastros podem ser excluídos por esta rota', () => {
    expect(['unidades', 'regioes', 'prestadores', 'especialidades'].every(ehRecursoDeCadastro)).toBe(true);
    expect(ehRecursoDeCadastro('papeis')).toBe(false);
    expect(ehRecursoDeCadastro('__proto__')).toBe(false);
  });
  it('mensagens do legado', () => {
    expect(mensagemNaoEncontrado('região')).toBe('região não encontrado(a)');
    expect(mensagemEmUso('unidade')).toBe(
      'Não é possível excluir: unidade está em uso. Desative ou altere os registros ligados a ele.',
    );
    expect(PRIORIDADE_MAX).toBe(4);
  });
});
