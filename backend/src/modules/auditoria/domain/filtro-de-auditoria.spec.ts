import { ErroValidacao } from '../../../shared/domain/erros';
import { FiltroDeAuditoria } from './filtro-de-auditoria';

describe('filtro da auditoria (regras puras)', () => {
  it('sem nada: página 1, 50 por página, sem condições', () => {
    expect(FiltroDeAuditoria.criar({})).toEqual({
      usuarioId: null, acao: null, entidade: null, entidadeId: null, de: null, ate: null, q: null, page: 1, size: 50,
    });
  });

  it('paginação: página mínima 1, tamanho entre 1 e 200', () => {
    expect(FiltroDeAuditoria.criar({ page: '0', size: '500' })).toMatchObject({ page: 1, size: 200 });
    expect(FiltroDeAuditoria.criar({ page: '3', size: '0' })).toMatchObject({ page: 3, size: 1 });
    expect(FiltroDeAuditoria.criar({ page: 'x', size: 'y' })).toMatchObject({ page: 1, size: 50 });
    expect(FiltroDeAuditoria.criar({ page: '2.7', size: '10' }).deslocamento).toBe(10);
  });

  it('usuário 0 ou inválido é ignorado; textos aparados, vazios ignorados', () => {
    expect(FiltroDeAuditoria.criar({ usuarioId: '0' }).usuarioId).toBeNull();
    expect(FiltroDeAuditoria.criar({ usuarioId: 'abc' }).usuarioId).toBeNull();
    expect(FiltroDeAuditoria.criar({ usuarioId: '12' }).usuarioId).toBe(12);
    expect(FiltroDeAuditoria.criar({ q: '   ', acao: '', entidade: 'guia', entidadeId: 'abc' })).toMatchObject({
      q: null, acao: null, entidade: 'guia', entidadeId: 'abc',
    });
    expect(FiltroDeAuditoria.criar({ q: '  maria ' }).q).toBe('maria');
  });

  it('datas no formato AAAA-MM-DD; inválida é erro de validação', () => {
    expect(FiltroDeAuditoria.criar({ de: '2026-12-01', ate: '2026-12-14' })).toMatchObject({ de: '2026-12-01', ate: '2026-12-14' });
    expect(() => FiltroDeAuditoria.criar({ de: '01/12/2026' })).toThrow(new ErroValidacao('Data inválida (use AAAA-MM-DD)'));
    expect(() => FiltroDeAuditoria.criar({ ate: '2026-02-30' })).toThrow(ErroValidacao);
  });
});
