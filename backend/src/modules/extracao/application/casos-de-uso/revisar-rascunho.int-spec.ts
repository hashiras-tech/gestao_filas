import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroConflito, ErroNaoEncontrado, ErroSemPermissao } from '../../../../shared/domain/erros';
import { EnviarParaExtracao } from './enviar-para-extracao';
import { DescartarRascunho, ReprocessarRascunho } from './revisar-rascunho';

describe('Descartar e reprocessar rascunho (integração)', () => {
  let amb: AmbienteDeTeste;
  let descartar: DescartarRascunho;
  let reprocessar: ReprocessarRascunho;
  beforeAll(async () => {
    amb = await criarAmbiente();
    descartar = amb.get(DescartarRascunho);
    reprocessar = amb.get(ReprocessarRascunho);
  });
  afterAll(() => amb.fechar());

  const digitador = async () => {
    const db = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR' });
    return amb.fx.usuario(['guia.cadastrar'], { id: db.id, nome: db.nome });
  };
  const rascunho = async (status: string, erro: string | null = null) => {
    const u = await digitador();
    const r = await amb.get(EnviarParaExtracao).executar(u, {
      arquivo: { mime: 'image/png', bytes: new Uint8Array([1]), nome: 'foto.png' },
    });
    await amb.ctx.db.execute(sql`UPDATE guia_rascunho SET status = ${status}, erro = ${erro}, tentativas = 3,
      iniciado_em = now(), processado_em = now() WHERE id = ${r.id}`);
    return { u, id: r.id };
  };
  const linha = async (id: string) =>
    (await amb.ctx.db.execute<Record<string, unknown>>(sql`SELECT * FROM guia_rascunho WHERE id = ${id}`)).rows[0];

  describe('DescartarRascunho', () => {
    it('em aberto: DESCARTADO, motivo em erro e auditoria EXCLUIR', () =>
      amb.isolado(async () => {
        const { u, id } = await rascunho('EXTRAIDO');
        expect(await descartar.executar(u, id, { motivo: '  foto repetida ' })).toEqual({ ok: true });
        expect(await linha(id)).toMatchObject({ status: 'DESCARTADO', erro: 'foto repetida' });
        const a = (await amb.fx.auditorias('guia_rascunho', id)).find((x) => x.acao === 'EXCLUIR');
        expect(a).toMatchObject({ usuarioId: u.id, resumo: 'Descartou guia lida por IA (foto.png)', depois: { motivo: 'foto repetida' } });
      }));

    it('sem motivo mantém o erro anterior da leitura', () =>
      amb.isolado(async () => {
        const { u, id } = await rascunho('FALHA', 'Imagem ilegível');
        await descartar.executar(u, id, {});
        expect(await linha(id)).toMatchObject({ status: 'DESCARTADO', erro: 'Imagem ilegível' });
      }));

    it.each(['CONFIRMADO', 'DESCARTADO'])('%s: 409 sem mudar nada', (status) =>
      amb.isolado(async () => {
        const { u, id } = await rascunho(status, 'antes');
        await expect(descartar.executar(u, id, { motivo: 'x' })).rejects.toThrow(new ErroConflito('Rascunho não está mais em aberto'));
        expect(await linha(id)).toMatchObject({ status, erro: 'antes' });
      }));

    it('id inválido ou inexistente: 404; sem permissão: 403', () =>
      amb.isolado(async () => {
        const u = await digitador();
        await expect(descartar.executar(u, 'x', {})).rejects.toThrow(new ErroNaoEncontrado('Rascunho não encontrado'));
        await expect(descartar.executar(u, '00000000-0000-4000-8000-000000000000', {})).rejects.toBeInstanceOf(ErroNaoEncontrado);
        await expect(descartar.executar(amb.fx.usuario(['fila.ver']), 'x', {})).rejects.toBeInstanceOf(ErroSemPermissao);
      }));
  });

  describe('ReprocessarRascunho', () => {
    it.each(['EXTRAIDO', 'FALHA'])('%s volta para PENDENTE zerando tentativas, erro e datas', (status) =>
      amb.isolado(async () => {
        const { u, id } = await rascunho(status, 'Modelo não respondeu');
        expect(await reprocessar.executar(u, id)).toEqual({ ok: true });
        expect(await linha(id)).toMatchObject({ status: 'PENDENTE', tentativas: 0, erro: null, iniciado_em: null, processado_em: null });
        const a = (await amb.fx.auditorias('guia_rascunho', id)).find((x) => x.acao === 'ALTERAR');
        expect(a).toMatchObject({ usuarioId: u.id, resumo: 'Pediu nova leitura por IA' });
      }));

    it.each(['PENDENTE', 'PROCESSANDO', 'CONFIRMADO', 'DESCARTADO'])('%s: 409', (status) =>
      amb.isolado(async () => {
        const { u, id } = await rascunho(status);
        await expect(reprocessar.executar(u, id)).rejects.toThrow(new ErroConflito('Só dá para reler guias já lidas ou com falha'));
        expect((await linha(id)).status).toBe(status);
      }));

    it('id inválido: 404; sem permissão: 403', () =>
      amb.isolado(async () => {
        await expect(reprocessar.executar(await digitador(), 'x')).rejects.toThrow(new ErroNaoEncontrado('Rascunho não encontrado'));
        await expect(reprocessar.executar(amb.fx.usuario(['fila.ver']), 'x')).rejects.toBeInstanceOf(ErroSemPermissao);
      }));
  });
});
