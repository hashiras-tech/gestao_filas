import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroSemPermissao, ErroValidacao } from '../../../../shared/domain/erros';
import { auditoria } from '../../../../shared/infrastructure/database/schema';
import { ConsultarAuditoria } from './consultar-auditoria';

describe('Consultar auditoria (integração)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  const consultar = () => amb.get(ConsultarAuditoria);
  const leitor = () => amb.fx.usuario(['auditoria.ver']);

  /** Grava registros com data/hora controlada numa entidade exclusiva do teste (a tabela só aceita INSERT). */
  const semear = async () => {
    const entidade = `teste_${Math.random().toString(36).slice(2, 9)}`;
    const linhas = [
      { em: new Date('2026-12-10T02:30:00Z'), usuarioId: 1, usuarioNome: 'Ana Reguladora', acao: 'REGULAR', entidadeId: 'g1', resumo: 'Aprovou guia' },
      { em: new Date('2026-12-10T13:00:00Z'), usuarioId: 2, usuarioNome: 'Bruno', acao: 'CRIAR', entidadeId: 'g2', resumo: 'Digitalizou guia de MARIA' },
      { em: new Date('2026-12-12T12:00:00Z'), usuarioId: 1, usuarioNome: 'Ana Reguladora', acao: 'STATUS', entidadeId: 'g1', resumo: 'Agendou' },
      { em: new Date('2026-12-15T02:59:00Z'), usuarioId: 2, usuarioNome: 'Bruno', acao: 'ALTERAR', entidadeId: 'g2', resumo: 'Alterou' },
    ];
    const ids = await amb.ctx.db
      .insert(auditoria)
      .values(linhas.map((l) => ({ ...l, entidade, ip: '10.1.1.1', antes: { a: 1 }, depois: { b: 2 } })))
      .returning({ id: auditoria.id });
    return { entidade, ids: ids.map((r) => r.id) };
  };

  it('sem auditoria.ver: 403', () =>
    amb.isolado(async () => {
      await expect(consultar().executar(amb.fx.usuario(['usuario.gerenciar']), {})).rejects.toBeInstanceOf(ErroSemPermissao);
    }));

  it('itens no formato do contrato, do mais recente para o mais antigo', () =>
    amb.isolado(async () => {
      const { entidade, ids } = await semear();
      const r = await consultar().executar(leitor(), { entidade });
      expect(r).toMatchObject({ total: 4, page: 1, size: 50 });
      expect(r.items.map((i) => i.id)).toEqual([ids[3], ids[2], ids[1], ids[0]]);
      expect(r.items[0]).toEqual({
        id: ids[3], em: new Date('2026-12-15T02:59:00Z'), usuarioId: 2, usuarioNome: 'Bruno', acao: 'ALTERAR', entidade,
        entidadeId: 'g2', resumo: 'Alterou', antes: { a: 1 }, depois: { b: 2 }, ip: '10.1.1.1',
      });
    }));

  it('empate no horário: id decrescente', () =>
    amb.isolado(async () => {
      const entidade = `teste_${Math.random().toString(36).slice(2, 9)}`;
      const em = new Date('2026-12-01T12:00:00Z');
      const ids = await amb.ctx.db.insert(auditoria).values([1, 2, 3].map(() => ({ em, acao: 'CRIAR', entidade }))).returning({ id: auditoria.id });
      const r = await consultar().executar(leitor(), { entidade });
      expect(r.items.map((i) => i.id)).toEqual(ids.map((x) => x.id).reverse());
    }));

  it('filtros: usuário, ação, entidadeId e texto (ILIKE em resumo ou nome do usuário)', () =>
    amb.isolado(async () => {
      const { entidade, ids } = await semear();
      const de = async (f: Record<string, string>) => (await consultar().executar(leitor(), { entidade, ...f })).items.map((i) => i.id);
      expect(await de({ usuarioId: '1' })).toEqual([ids[2], ids[0]]);
      expect(await de({ acao: 'CRIAR' })).toEqual([ids[1]]);
      expect(await de({ entidadeId: 'g2' })).toEqual([ids[3], ids[1]]);
      expect(await de({ q: 'maria' })).toEqual([ids[1]]);
      expect(await de({ q: ' reguladora ' })).toEqual([ids[2], ids[0]]);
      expect(await de({ usuarioId: '2', q: 'alterou' })).toEqual([ids[3]]);
    }));

  it('período: "de" e "até" inclusivos, em datas de São Paulo', () =>
    amb.isolado(async () => {
      const { entidade, ids } = await semear();
      const de = async (f: Record<string, string>) => (await consultar().executar(leitor(), { entidade, ...f })).items.map((i) => i.id);
      // 2026-12-10T02:30Z é 09/12 23:30 em São Paulo; 2026-12-15T02:59Z é 14/12 23:59.
      expect(await de({ de: '2026-12-10' })).toEqual([ids[3], ids[2], ids[1]]);
      expect(await de({ ate: '2026-12-09' })).toEqual([ids[0]]);
      expect(await de({ de: '2026-12-10', ate: '2026-12-12' })).toEqual([ids[2], ids[1]]);
      expect(await de({ de: '2026-12-14', ate: '2026-12-14' })).toEqual([ids[3]]);
      await expect(consultar().executar(leitor(), { de: '14/12/2026' })).rejects.toThrow(new ErroValidacao('Data inválida (use AAAA-MM-DD)'));
    }));

  it('paginação: total de todos os filtrados; tamanho máximo 200', () =>
    amb.isolado(async () => {
      const { entidade, ids } = await semear();
      const p2 = await consultar().executar(leitor(), { entidade, page: '2', size: '3' });
      expect(p2).toMatchObject({ total: 4, page: 2, size: 3 });
      expect(p2.items.map((i) => i.id)).toEqual([ids[0]]);
      const alem = await consultar().executar(leitor(), { entidade, page: '9', size: '3' });
      expect(alem).toMatchObject({ items: [], total: 4, page: 9 });
      expect((await consultar().executar(leitor(), { entidade, size: '1000' })).size).toBe(200);
    }));
});
