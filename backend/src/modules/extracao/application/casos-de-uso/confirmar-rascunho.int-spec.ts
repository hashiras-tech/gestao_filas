import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroConflito, ErroNaoEncontrado, ErroSemPermissao, ErroValidacao } from '../../../../shared/domain/erros';
import { foto } from '../../../../../test/support/captura';
import { cns } from '../../../../../test/support/documentos';
import { AbrirCaptura } from '../../../captura/application/casos-de-uso/abrir-captura';
import { ReceberFotoDoCelular } from '../../../captura/application/casos-de-uso/celular';
import { ConfirmarRascunho } from './confirmar-rascunho';
import { EnviarParaExtracao } from './enviar-para-extracao';

describe('ConfirmarRascunho (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: ConfirmarRascunho;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(ConfirmarRascunho);
  });
  afterAll(() => amb.fechar());

  const digitador = async () => {
    const db = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR' });
    return amb.fx.usuario(['guia.cadastrar'], { id: db.id, nome: 'Digitadora' });
  };
  /** Rascunho já lido pela IA (simula o extrator). */
  const rascunhoLido = async (u: Awaited<ReturnType<typeof digitador>>, caixa = 'CX-7') => {
    const r = await amb.get(EnviarParaExtracao).executar(u, {
      arquivo: { mime: 'image/png', bytes: new Uint8Array([1, 2, 3]), nome: 'g.png' },
      caixa,
    });
    const dados = { campos: { nome: { valor: 'MARIA DE TESTE', confianca: 0.9 } } };
    await amb.ctx.db.execute(
      sql`UPDATE guia_rascunho SET status = 'EXTRAIDO', dados = ${JSON.stringify(dados)}::jsonb, processado_em = now() WHERE id = ${r.id}`,
    );
    return r.id;
  };
  const linha = async (id: string) =>
    (await amb.ctx.db.execute<Record<string, unknown>>(sql`SELECT * FROM guia_rascunho WHERE id = ${id}`)).rows[0];
  const anexos = async () => (await amb.ctx.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM anexo`)).rows[0].n;

  it('cadastra a guia com o mesmo anexo, a caixa do rascunho e marca CONFIRMADO na mesma transação', () =>
    amb.isolado(async () => {
      const u = await digitador();
      const id = await rascunhoLido(u);
      const antes = await linha(id);
      const nAnexos = await anexos();

      const r = await caso.executar(u, id, await amb.fx.camposDeGuia());
      expect(r).toEqual({ id: expect.any(String), duplicada: false, dataEntrada: '2026-12-14' });

      const g = await amb.fx.guia(r.id);
      expect(g).toMatchObject({ status: 'AGUARDANDO_ANALISE', caixa: 'CX-7', anexoUrl: `anexo:${antes.anexo_id}` });
      expect(await anexos()).toBe(nAnexos); // binário não duplicado

      const [h] = await amb.fx.historico(r.id);
      expect(h).toMatchObject({ usuario: 'Digitadora', observacao: 'Guia lida por IA e conferida' });

      const depois = await linha(id);
      expect(depois).toMatchObject({ status: 'CONFIRMADO', guia_id: r.id, confirmado_por: u.id });
      expect(depois.confirmado_em).not.toBeNull();
      // rótulo de treino: o que o humano confirmou fica ao lado do que a IA leu (dados)
      expect(depois.dados_confirmados).toMatchObject({ nome: 'Maria de Teste', caixa: 'CX-7', nascimento: '1960-05-10' });
      expect(depois.dados).toEqual({ campos: { nome: { valor: 'MARIA DE TESTE', confianca: 0.9 } } });

      const [ag] = await amb.fx.auditorias('guia', r.id);
      expect(ag).toMatchObject({ acao: 'CRIAR', resumo: 'Conferiu e cadastrou guia de Maria de Teste', depois: expect.objectContaining({ rascunhoId: id, anexo: true }) });
      const ar = (await amb.fx.auditorias('guia_rascunho', id)).find((a) => a.acao === 'ALTERAR');
      expect(ar).toMatchObject({ usuarioId: u.id, resumo: 'Confirmou guia lida por IA', depois: { status: 'CONFIRMADO', guiaId: r.id } });
    }));

  it('paciente só com CNS (sem CPF): confirma e o rótulo de treino fica sem CPF', () =>
    amb.isolado(async () => {
      const u = await digitador();
      const id = await rascunhoLido(u);
      const n = cns();
      const r = await caso.executar(u, id, await amb.fx.camposDeGuia({ cpf: '', cns: n }));
      const [p] = (await amb.ctx.db.execute<{ cpf: string | null; cns: string }>(
        sql`SELECT p.cpf, p.cns FROM paciente p JOIN guia g ON g.paciente_id = p.id WHERE g.id = ${r.id}`,
      )).rows;
      expect(p).toEqual({ cpf: null, cns: n });
      const rotulo = (await linha(id)).dados_confirmados as Record<string, unknown>;
      expect(rotulo).toMatchObject({ cns: n });
      expect(rotulo).not.toHaveProperty('cpf');
    }));

  it('caixa informada na revisão prevalece sobre a do rascunho', () =>
    amb.isolado(async () => {
      const u = await digitador();
      const id = await rascunhoLido(u);
      const r = await caso.executar(u, id, await amb.fx.camposDeGuia({ caixa: 'CX-99' }));
      expect((await amb.fx.guia(r.id)).caixa).toBe('CX-99');
    }));

  it('pode confirmar antes da IA terminar (digitação manual de um PENDENTE)', () =>
    amb.isolado(async () => {
      const u = await digitador();
      const { id } = await amb.get(EnviarParaExtracao).executar(u, { arquivo: { mime: 'image/png', bytes: new Uint8Array([1]) } });
      const r = await caso.executar(u, id, await amb.fx.camposDeGuia());
      expect(await linha(id)).toMatchObject({ status: 'CONFIRMADO', guia_id: r.id });
    }));

  it('atômico: erro de validação do cadastro deixa o rascunho EXTRAIDO e não cria guia', () =>
    amb.isolado(async () => {
      const u = await digitador();
      const id = await rascunhoLido(u);
      const { anexo_id } = await linha(id);
      await expect(caso.executar(u, id, { ...(await amb.fx.camposDeGuia()), cpf: '123' })).rejects.toThrow(new ErroValidacao('CPF inválido'));
      await expect(caso.executar(u, id, await amb.fx.camposDeGuia({ cid: 'Z999' }))).rejects.toThrow('CID não encontrado no SIGTAP');
      expect(await linha(id)).toMatchObject({ status: 'EXTRAIDO', guia_id: null, confirmado_por: null, confirmado_em: null });
      const [{ n }] = (await amb.ctx.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM guia WHERE anexo_url = ${`anexo:${anexo_id}`}`)).rows;
      expect(n).toBe(0);
    }));

  it('atômico: falha ao marcar o rascunho (depois de inserir a guia) desfaz a guia também', () =>
    amb.isolado(async () => {
      const id = await rascunhoLido(await digitador());
      const { anexo_id } = await linha(id);
      // Usuário só em memória: confirmado_por (FK para usuario) quebra no UPDATE do rascunho, após o INSERT da guia.
      const semLinhaNoBanco = amb.fx.usuario(['guia.cadastrar']);
      await expect(caso.executar(semLinhaNoBanco, id, await amb.fx.camposDeGuia())).rejects.toThrow();
      expect(await linha(id)).toMatchObject({ status: 'EXTRAIDO', guia_id: null });
      const [{ n }] = (await amb.ctx.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM guia WHERE anexo_url = ${`anexo:${anexo_id}`}`)).rows;
      expect(n).toBe(0);
    }));

  it('confirmação dupla: 409 e uma guia só', () =>
    amb.isolado(async () => {
      const u = await digitador();
      const id = await rascunhoLido(u);
      const campos = await amb.fx.camposDeGuia();
      await caso.executar(u, id, campos);
      await expect(caso.executar(u, id, campos)).rejects.toThrow(new ErroConflito('Rascunho já confirmado'));
      const { anexo_id } = await linha(id);
      const [{ n }] = (await amb.ctx.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM guia WHERE anexo_url = ${`anexo:${anexo_id}`}`)).rows;
      expect(n).toBe(1);
    }));

  it('rascunho descartado: 409', () =>
    amb.isolado(async () => {
      const u = await digitador();
      const id = await rascunhoLido(u);
      await amb.ctx.db.execute(sql`UPDATE guia_rascunho SET status = 'DESCARTADO' WHERE id = ${id}`);
      await expect(caso.executar(u, id, await amb.fx.camposDeGuia())).rejects.toThrow(new ErroConflito('Rascunho já descartado'));
    }));

  it('rascunho inexistente ou id inválido: 404', () =>
    amb.isolado(async () => {
      const u = await digitador();
      await expect(caso.executar(u, 'abc', {})).rejects.toThrow(new ErroNaoEncontrado('Rascunho não encontrado'));
      await expect(caso.executar(u, '00000000-0000-4000-8000-000000000000', {})).rejects.toThrow(new ErroNaoEncontrado('Rascunho não encontrado'));
    }));

  it('imagens: o arquivo lido vira "Guia lida por IA" e as fotos da captura (capturaId) entram na guia', () =>
    amb.isolado(async () => {
      const u = await digitador();
      const id = await rascunhoLido(u);
      const c = await amb.get(AbrirCaptura).executar(u, {});
      await amb.get(ReceberFotoDoCelular).executar(c.caminho.split('/').pop() as string, foto(), null);

      const r = await caso.executar(u, id, await amb.fx.camposDeGuia(), c.id);
      const imgs = (
        await amb.ctx.db.execute<{ anexo_id: string; descricao: string; origem: string }>(
          sql`SELECT anexo_id, descricao, origem FROM guia_anexo WHERE guia_id = ${r.id} ORDER BY criado_em, id`,
        )
      ).rows;
      expect(imgs).toEqual([
        { anexo_id: (await linha(id)).anexo_id, descricao: 'Guia lida por IA', origem: 'UPLOAD' },
        { anexo_id: expect.stringMatching(/\.jpg$/), descricao: 'Foto pelo celular', origem: 'CELULAR' },
      ]);
      expect((await amb.fx.auditorias('guia', r.id))[0].depois).toMatchObject({ fotosCelular: 1 });
    }));

  it('capturaId de outro usuário: 404 e o rascunho continua em aberto', () =>
    amb.isolado(async () => {
      const u = await digitador();
      const id = await rascunhoLido(u);
      const c = await amb.get(AbrirCaptura).executar(await digitador(), {});
      await expect(caso.executar(u, id, await amb.fx.camposDeGuia(), c.id)).rejects.toThrow(new ErroNaoEncontrado('Captura não encontrada'));
      expect(await linha(id)).toMatchObject({ status: 'EXTRAIDO', guia_id: null });
    }));

  it('exige guia.cadastrar antes de qualquer consulta', () =>
    amb.isolado(async () => {
      await expect(caso.executar(amb.fx.usuario(['fila.ver']), 'abc', {})).rejects.toBeInstanceOf(ErroSemPermissao);
    }));
});
