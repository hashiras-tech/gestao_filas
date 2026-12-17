import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ArmazenamentoDeAnexos } from '../../../../shared/application/portas/anexos';
import { ErroNaoEncontrado, ErroSemPermissao, ErroValidacao } from '../../../../shared/domain/erros';
import { EnviarParaExtracao } from './enviar-para-extracao';

describe('EnviarParaExtracao (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: EnviarParaExtracao;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(EnviarParaExtracao);
  });
  afterAll(() => amb.fechar());

  const PNG = { mime: 'image/png', bytes: new Uint8Array([137, 80, 78, 71, 1, 2, 3]), nome: 'guia-001.png' };
  const digitador = async () => {
    const db = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR' });
    return amb.fx.usuario(['guia.cadastrar'], { id: db.id, nome: db.nome });
  };
  const linha = async (id: string) =>
    (await amb.ctx.db.execute<Record<string, unknown>>(sql`SELECT * FROM guia_rascunho WHERE id = ${id}`)).rows[0];

  it('grava o arquivo e o rascunho PENDENTE, com auditoria (sem o binário)', () =>
    amb.isolado(async () => {
      const u = await digitador();
      const loteId = randomUUID();
      const r = await caso.executar(u, { arquivo: PNG, loteId, caixa: `  ${'C'.repeat(40)}  ` });
      expect(r).toEqual({ id: expect.any(String), loteId, status: 'PENDENTE' });

      const g = await linha(r.id);
      expect(g).toMatchObject({ lote_id: loteId, caixa: 'C'.repeat(30), nome_arquivo: 'guia-001.png', criado_por: u.id, tentativas: 0 });
      expect(g.anexo_id).toMatch(/^[0-9a-f-]{36}\.png$/);
      const a = await amb.get(ArmazenamentoDeAnexos).ler(String(g.anexo_id));
      expect(a?.mime).toBe('image/png');
      expect([...a!.bytes]).toEqual([...PNG.bytes]);

      const [aud] = await amb.fx.auditorias('guia_rascunho', r.id);
      expect(aud).toMatchObject({
        acao: 'CRIAR',
        usuarioId: u.id,
        resumo: 'Enviou guia para leitura por IA (guia-001.png)',
        depois: { loteId, caixa: 'C'.repeat(30), mime: 'image/png', bytes: 7 },
      });
    }));

  it('o extrator (função extrator_pegar) recebe o arquivo inteiro, remontado das partes de 256 KB', () =>
    amb.isolado(async () => {
      const bytes = new Uint8Array(600 * 1024);
      bytes.set([137, 80, 78, 71]);
      for (let i = 4; i < bytes.length; i++) bytes[i] = i % 253;
      const r = await caso.executar(await digitador(), { arquivo: { mime: 'image/png', bytes } });
      // Só este rascunho fica pendente: a função pega o mais antigo.
      await amb.ctx.db.execute(sql`UPDATE guia_rascunho SET status = 'DESCARTADO' WHERE status IN ('PENDENTE','PROCESSANDO') AND id <> ${r.id}`);
      const [job] = (await amb.ctx.db.execute<{ id: string; mime: string; dados: Buffer }>(sql`SELECT * FROM extrator_pegar('teste')`)).rows;
      expect(job.id).toBe(r.id);
      expect(job.mime).toBe('image/png');
      expect(Buffer.compare(job.dados, Buffer.from(bytes))).toBe(0);
    }));

  it('sem lote e sem nome: campos nulos', () =>
    amb.isolado(async () => {
      const r = await caso.executar(await digitador(), { arquivo: { mime: 'application/pdf', bytes: new Uint8Array([1]) } });
      expect(r.loteId).toBeNull();
      expect(await linha(r.id)).toMatchObject({ lote_id: null, nome_arquivo: null, caixa: null });
      const [aud] = await amb.fx.auditorias('guia_rascunho', r.id);
      expect(aud.resumo).toBe('Enviou guia para leitura por IA');
    }));

  it('exige guia.cadastrar antes de olhar o arquivo', () =>
    amb.isolado(async () => {
      await expect(caso.executar(amb.fx.usuario(['fila.ver']), { arquivo: null })).rejects.toBeInstanceOf(ErroSemPermissao);
    }));

  it('valida arquivo e lote', () =>
    amb.isolado(async () => {
      const u = await digitador();
      await expect(caso.executar(u, { arquivo: null })).rejects.toThrow(new ErroValidacao('Envie o arquivo da guia'));
      await expect(caso.executar(u, { arquivo: { mime: 'text/plain', bytes: new Uint8Array([1]) } })).rejects.toThrow(
        new ErroValidacao('Arquivo deve ser PNG, JPG, WEBP ou PDF'),
      );
      await expect(caso.executar(u, { arquivo: { mime: 'image/jpeg', bytes: new Uint8Array() } })).rejects.toThrow(
        new ErroValidacao('Arquivo vazio'),
      );
      await expect(caso.executar(u, { arquivo: PNG, loteId: 'lote-1' })).rejects.toThrow(new ErroNaoEncontrado('Lote inválido'));
      const [{ n }] = (await amb.ctx.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM guia_rascunho WHERE criado_por = ${u.id}`)).rows;
      expect(n).toBe(0);
    }));
});
