import { ErroConflito, ErroValidacao } from '../../../shared/domain/erros';
import { exigirQueNaoSeBloqueie, FichaDeUsuario, loginDeNovoUsuario, SENHA_MINIMA } from './usuario';

describe('usuário (regras puras)', () => {
  describe('login de usuário novo', () => {
    it('normaliza: minúsculas e sem espaços nas pontas', () => {
      expect(loginDeNovoUsuario('  Dra.Ana_01 ')).toBe('dra.ana_01');
    });
    it.each(['ab', 'a'.repeat(41), 'com espaço', 'acentuação', 'x@y', '', undefined])('rejeita %p', (v) => {
      expect(() => loginDeNovoUsuario(v)).toThrow(new ErroValidacao('Login inválido (3 a 40 caracteres: letras, números, ponto, hífen)'));
    });
    it('aceita 3 e 40 caracteres, ponto, hífen e sublinhado', () => {
      expect(loginDeNovoUsuario('abc')).toBe('abc');
      expect(loginDeNovoUsuario('a'.repeat(40))).toBe('a'.repeat(40));
      expect(loginDeNovoUsuario('a.b-c_d')).toBe('a.b-c_d');
    });
  });

  describe('ficha (nome, unidade, senha, ativo)', () => {
    const base = { nome: 'Ana', senha: 'senha-forte' };
    const livre = { restritoAUnidade: false, criando: true };

    it('nome obrigatório (aparado)', () => {
      expect(() => FichaDeUsuario.criar({ ...base, nome: '   ' }, livre)).toThrow(new ErroValidacao('Nome obrigatório'));
      expect(FichaDeUsuario.criar({ ...base, nome: '  Ana  ' }, livre).nome).toBe('Ana');
    });

    it('papel restrito à unidade exige a unidade', () => {
      const restrito = { restritoAUnidade: true, criando: true };
      expect(() => FichaDeUsuario.criar(base, restrito)).toThrow(
        new ErroValidacao('Esse papel é restrito à unidade: informe a unidade do usuário'),
      );
      expect(FichaDeUsuario.criar({ ...base, unidadeId: '7' }, restrito).unidadeId).toBe(7);
    });

    it(`senha: mínimo de ${SENHA_MINIMA} na criação`, () => {
      expect(() => FichaDeUsuario.criar({ nome: 'Ana' }, livre)).toThrow(new ErroValidacao('Senha com no mínimo 8 caracteres'));
      expect(() => FichaDeUsuario.criar({ nome: 'Ana', senha: '1234567' }, livre)).toThrow('Senha com no mínimo 8 caracteres');
      expect(FichaDeUsuario.criar({ nome: 'Ana', senha: '12345678' }, livre).senha).toBe('12345678');
    });

    it('senha na edição: vazia mantém a atual; informada precisa do mínimo', () => {
      const editando = { restritoAUnidade: false, criando: false };
      expect(FichaDeUsuario.criar({ nome: 'Ana' }, editando).senha).toBeNull();
      expect(FichaDeUsuario.criar({ nome: 'Ana', senha: '' }, editando).senha).toBeNull();
      expect(() => FichaDeUsuario.criar({ nome: 'Ana', senha: 'curta' }, editando)).toThrow('Senha com no mínimo 8 caracteres');
    });

    it('ativo: padrão true; null/false desativa', () => {
      expect(FichaDeUsuario.criar(base, livre).ativo).toBe(true);
      expect(FichaDeUsuario.criar({ ...base, ativo: false }, livre).ativo).toBe(false);
      expect(FichaDeUsuario.criar({ ...base, ativo: null }, livre).ativo).toBe(false);
    });

    it('unidade ausente vira null', () => {
      expect(FichaDeUsuario.criar({ ...base, unidadeId: '' }, livre).unidadeId).toBeNull();
    });
  });

  describe('autoproteção', () => {
    const msg = new ErroConflito('Você não pode desativar nem trocar o próprio papel');
    it('não pode se desativar', () => {
      expect(() => exigirQueNaoSeBloqueie({ proprio: true, ativo: false, papelAtualId: 1, papelNovoId: 1 })).toThrow(msg);
    });
    it('não pode trocar o próprio papel', () => {
      expect(() => exigirQueNaoSeBloqueie({ proprio: true, ativo: true, papelAtualId: 1, papelNovoId: 2 })).toThrow(msg);
    });
    it('pode alterar os próprios dados mantendo papel e ativo; e pode tudo em outro usuário', () => {
      expect(() => exigirQueNaoSeBloqueie({ proprio: true, ativo: true, papelAtualId: 1, papelNovoId: 1 })).not.toThrow();
      expect(() => exigirQueNaoSeBloqueie({ proprio: false, ativo: false, papelAtualId: 1, papelNovoId: 2 })).not.toThrow();
    });
  });
});
