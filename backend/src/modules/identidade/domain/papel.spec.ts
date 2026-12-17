import { ErroConflito, ErroValidacao } from '../../../shared/domain/erros';
import { codigoDoPapel, exigirQueNaoPercaAGestao, exigirQuePossaExcluir, FichaDePapel } from './papel';

describe('papel (regras puras)', () => {
  describe('código gerado do nome', () => {
    it.each([
      ['Técnico de Enfermagem', 'TECNICO_DE_ENFERMAGEM'],
      ['Regulação / Oftalmo', 'REGULACAO_OFTALMO'],
      ['ação', 'ACAO'],
      ['Ç Ã É', 'C_A_E'],
      ['Atendente (UBS)', 'ATENDENTE_UBS_'],
    ])('%s -> %s', (nome, codigo) => expect(codigoDoPapel(nome)).toBe(codigo));

    it('no máximo 30 caracteres', () => {
      expect(codigoDoPapel('a'.repeat(50))).toBe('A'.repeat(30));
    });

    it('código vazio é inválido', () => {
      expect(() => codigoDoPapel('')).toThrow(new ErroValidacao('Código inválido'));
    });
  });

  describe('ficha do papel', () => {
    it('nome obrigatório', () => {
      expect(() => FichaDePapel.criar({ nome: ' ' })).toThrow(new ErroValidacao('Nome obrigatório'));
    });
    it('permissões sem repetição; ausente vira lista vazia; descrição vazia vira null', () => {
      const f = FichaDePapel.criar({ nome: ' Apoio ', descricao: '  ', permissoes: ['fila.ver', 'fila.ver', 'painel.ver'] });
      expect(f).toEqual({ nome: 'Apoio', descricao: null, codigo: 'APOIO', permissoes: ['fila.ver', 'painel.ver'] });
      expect(FichaDePapel.criar({ nome: 'X' }).permissoes).toEqual([]);
    });
    it('usa o código informado (normalizado) em vez do nome', () => {
      expect(FichaDePapel.criar({ nome: 'Apoio', codigo: 'apoio adm' }).codigo).toBe('APOIO_ADM');
    });
    it('primeira permissão inexistente aparece na mensagem', () => {
      const f = FichaDePapel.criar({ nome: 'X', permissoes: ['fila.ver', 'voar', 'nadar'] });
      expect(() => f.exigirPermissoesExistentes(['fila.ver'])).toThrow(new ErroValidacao('Permissão inexistente: voar'));
      expect(() => f.exigirPermissoesExistentes(['fila.ver', 'voar', 'nadar'])).not.toThrow();
    });
  });

  it('o próprio papel não perde a gestão de papéis', () => {
    expect(() => exigirQueNaoPercaAGestao(true, ['fila.ver'])).toThrow(
      new ErroConflito('Seu próprio papel não pode perder a permissão de gerenciar papéis'),
    );
    expect(() => exigirQueNaoPercaAGestao(true, ['papel.gerenciar'])).not.toThrow();
    expect(() => exigirQueNaoPercaAGestao(false, [])).not.toThrow();
  });

  it('exclusão: papel do sistema e papel em uso não podem', () => {
    expect(() => exigirQuePossaExcluir({ sistema: true, usuarios: 0 })).toThrow(
      new ErroConflito('Papéis padrão do sistema não podem ser excluídos'),
    );
    expect(() => exigirQuePossaExcluir({ sistema: false, usuarios: 3 })).toThrow(
      new ErroConflito('Papel em uso por 3 usuário(s): troque o papel deles antes'),
    );
    expect(() => exigirQuePossaExcluir({ sistema: false, usuarios: 0 })).not.toThrow();
  });
});
