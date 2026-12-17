import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { AssinadorDeAnexos } from '../../../../shared/application/portas/anexos';
import { ErroNaoEncontrado, ErroSemPermissao } from '../../../../shared/domain/erros';
import { ConfirmarRascunho } from './confirmar-rascunho';
import { ListarRascunhos, ObterRascunho } from './consultar-rascunhos';
import { EnviarParaExtracao } from './enviar-para-extracao';

describe('Listar e obter rascunhos (integração)', () => {
  let amb: AmbienteDeTeste;
  let listar: ListarRascunhos;
  let obter: ObterRascunho;
  beforeAll(async () => {
    amb = await criarAmbiente();
    listar = amb.get(ListarRascunhos);
    obter = amb.get(ObterRascunho);
  });
  afterAll(() => amb.fechar());

  const digitador = async () => {
    const db = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR' });
    return amb.fx.usuario(['guia.cadastrar'], { id: db.id, nome: db.nome });
  };
  type U = Awaited<ReturnType<typeof digitador>>;
  /** Cria um rascunho no status dado, com `criado_em` controlado (dentro da transação now() é constante). */
  const rascunho = async (u: U, status: string, o: { loteId?: string; minutosAtras?: number; nome?: string } = {}) => {
    const r = await amb.get(EnviarParaExtracao).executar(u, {
      arquivo: { mime: 'image/webp', bytes: new Uint8Array([9, 9]), nome: 'lote.webp' },
      loteId: o.loteId,
      caixa: 'CX-1',
    });
    const dados = o.nome ? JSON.stringify({ campos: { nome: { valor: o.nome, confianca: 0.8 } } }) : null;
    await amb.ctx.db.execute(sql`UPDATE guia_rascunho SET status = ${status}, dados = ${dados}::jsonb, modelo = 'gemma-3',
      criado_em = now() - make_interval(mins => ${o.minutosAtras ?? 0}) WHERE id = ${r.id}`);
    return r.id;
  };

  describe('ListarRascunhos', () => {
    it('por lote: todos os status, em ordem de chegada, com nome do paciente lido e de quem enviou', () =>
      amb.isolado(async () => {
        const u = await digitador();
        const loteId = randomUUID();
        const c = await rascunho(u, 'CONFIRMADO', { loteId, minutosAtras: 1 });
        const a = await rascunho(u, 'EXTRAIDO', { loteId, minutosAtras: 3, nome: 'JOSE DA SILVA' });
        const b = await rascunho(u, 'PENDENTE', { loteId, minutosAtras: 2 });
        await rascunho(u, 'PENDENTE'); // outro lote

        const itens = await listar.executar(u, { loteId });
        expect(itens.map((i) => i.id)).toEqual([a, b, c]);
        expect(itens[0]).toEqual({
          id: a,
          loteId,
          nomeArquivo: 'lote.webp',
          caixa: 'CX-1',
          status: 'EXTRAIDO',
          tentativas: 0,
          erro: null,
          modelo: 'gemma-3',
          criadoEm: expect.any(Date),
          processadoEm: null,
          guiaId: null,
          guiaNumero: null,
          criadoPor: expect.stringContaining('Usuário'),
          pacienteNome: 'JOSE DA SILVA',
        });
      }));

    it('sem filtro: só os em aberto', () =>
      amb.isolado(async () => {
        const u = await digitador();
        const abertos = [await rascunho(u, 'PENDENTE'), await rascunho(u, 'PROCESSANDO'), await rascunho(u, 'EXTRAIDO'), await rascunho(u, 'FALHA')];
        const fechados = [await rascunho(u, 'CONFIRMADO'), await rascunho(u, 'DESCARTADO')];
        const ids = (await listar.executar(u, {})).map((i) => i.id);
        expect(ids).toEqual(expect.arrayContaining(abertos));
        for (const f of fechados) expect(ids).not.toContain(f);
      }));

    it('filtro por lista de status (ignora desconhecidos)', () =>
      amb.isolado(async () => {
        const u = await digitador();
        const loteId = randomUUID();
        const e = await rascunho(u, 'EXTRAIDO', { loteId });
        const f = await rascunho(u, 'FALHA', { loteId });
        await rascunho(u, 'PENDENTE', { loteId });
        const itens = await listar.executar(u, { loteId, status: 'EXTRAIDO,FALHA,XPTO' });
        expect(itens.map((i) => i.id).sort()).toEqual([e, f].sort());
        const confirmados = await listar.executar(u, { status: 'CONFIRMADO' });
        expect(confirmados.every((i) => i.status === 'CONFIRMADO')).toBe(true);
      }));

    it('mostra número da guia depois de confirmado', () =>
      amb.isolado(async () => {
        const u = await digitador();
        const loteId = randomUUID();
        const id = await rascunho(u, 'EXTRAIDO', { loteId });
        const g = await amb.get(ConfirmarRascunho).executar(u, id, await amb.fx.camposDeGuia());
        const [i] = await listar.executar(u, { loteId });
        expect(i).toMatchObject({ status: 'CONFIRMADO', guiaId: g.id, guiaNumero: (await amb.fx.guia(g.id)).numero });
      }));

    it('lote inválido: 404; sem permissão: 403', () =>
      amb.isolado(async () => {
        const u = await digitador();
        await expect(listar.executar(u, { loteId: 'x' })).rejects.toThrow(new ErroNaoEncontrado('Lote inválido'));
        await expect(listar.executar(amb.fx.usuario(['fila.ver']), {})).rejects.toBeInstanceOf(ErroSemPermissao);
      }));
  });

  describe('ObterRascunho', () => {
    it('devolve os dados lidos, URL assinada do arquivo e quantos pendentes estão na frente', () =>
      amb.isolado(async () => {
        const u = await digitador();
        const p1 = await rascunho(u, 'PENDENTE', { minutosAtras: 600 });
        await rascunho(u, 'PENDENTE', { minutosAtras: 500 });
        await rascunho(u, 'EXTRAIDO', { minutosAtras: 450 }); // não conta: não está pendente
        const id = await rascunho(u, 'PENDENTE', { minutosAtras: 400, nome: 'ANA' });
        const [{ antes }] = (await amb.ctx.db.execute<{ antes: number }>(
          sql`SELECT count(*)::int AS antes FROM guia_rascunho p, guia_rascunho r
              WHERE r.id = ${id} AND p.status = 'PENDENTE' AND p.criado_em < r.criado_em`,
        )).rows;

        const r = await obter.executar(u, id);
        expect(r).toMatchObject({
          id,
          status: 'PENDENTE',
          pacienteNome: 'ANA',
          dados: { campos: { nome: { valor: 'ANA', confianca: 0.8 } } },
          mime: 'image/webp',
          naFrente: antes,
        });
        expect(antes).toBeGreaterThanOrEqual(2);
        expect(r).not.toHaveProperty('anexoId');
        const anexoId = (await amb.ctx.db.execute<{ anexo_id: string }>(sql`SELECT anexo_id FROM guia_rascunho WHERE id = ${id}`)).rows[0].anexo_id;
        const m = /^\/api\/anexos\/([^/]+)\/(.+)$/.exec(r.anexoUrl);
        expect(m?.[2]).toBe(anexoId);
        expect(amb.get(AssinadorDeAnexos).conferir(m![1], anexoId)).toBe(true);
        expect((await obter.executar(u, p1)).naFrente).toBe(antes - 2); // os 2 pendentes criados depois do 1º não contam
      }));

    it('registra a visualização (dado pessoal) na auditoria', () =>
      amb.isolado(async () => {
        const u = await digitador();
        const id = await rascunho(u, 'EXTRAIDO', { nome: 'ANA' });
        await obter.executar(u, id);
        const a = (await amb.fx.auditorias('guia_rascunho', id)).find((x) => x.acao === 'VISUALIZAR');
        expect(a).toMatchObject({ usuarioId: u.id, resumo: 'Abriu guia lida por IA para revisão' });
      }));

    it('inexistente ou id inválido: 404; sem permissão: 403', () =>
      amb.isolado(async () => {
        const u = await digitador();
        await expect(obter.executar(u, 'x')).rejects.toThrow(new ErroNaoEncontrado('Rascunho não encontrado'));
        await expect(obter.executar(u, '00000000-0000-4000-8000-000000000000')).rejects.toThrow(new ErroNaoEncontrado('Rascunho não encontrado'));
        await expect(obter.executar(amb.fx.usuario(['fila.ver']), 'x')).rejects.toBeInstanceOf(ErroSemPermissao);
      }));
  });
});
