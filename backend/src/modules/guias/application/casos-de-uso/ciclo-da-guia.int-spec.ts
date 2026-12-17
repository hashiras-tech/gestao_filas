import { randomUUID } from 'node:crypto';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroNaoEncontrado, ErroSemPermissao } from '../../../../shared/domain/erros';
import { CadastrarGuia } from './cadastrar-guia';
import { AdicionarLinkDeExame, RemoverLinkDeExame } from './links-de-exame';
import { MudarStatusGuia } from './mudar-status-guia';
import { RegularGuia } from './regular-guia';

describe('Ciclo da guia: regulação, situação e links (integração)', () => {
  let amb: AmbienteDeTeste;
  let regular: RegularGuia;
  let mudar: MudarStatusGuia;
  beforeAll(async () => {
    amb = await criarAmbiente();
    regular = amb.get(RegularGuia);
    mudar = amb.get(MudarStatusGuia);
  });
  afterAll(() => amb.fechar());

  const regulador = () => amb.fx.usuario(['guia.regular'], { nome: 'Dr. Regulador' });
  const novaGuia = async () =>
    (await amb.get(CadastrarGuia).executar(amb.fx.usuario(['guia.cadastrar']), { campos: await amb.fx.camposDeGuia() })).id;

  describe('RegularGuia', () => {
    it('classifica, aprova e grava regulador, histórico e auditoria', () =>
      amb.isolado(async () => {
        const id = await novaGuia();
        expect(await regular.executar(regulador(), id, { acao: 'APROVAR', prioridade: 1 })).toEqual({
          ok: true, status: 'AGUARDANDO_VAGA', prioridade: 1,
        });
        const g = await amb.fx.guia(id);
        expect(g).toMatchObject({ status: 'AGUARDANDO_VAGA', prioridade: 1, regulador: 'Dr. Regulador' });
        expect(g.reguladoEm).toBeInstanceOf(Date);
        const tipos = (await amb.fx.historico(id)).map((h) => `${h.tipo}:${h.status}`);
        expect(tipos).toEqual(expect.arrayContaining(['PRIORIDADE:AGUARDANDO_ANALISE', 'STATUS:AGUARDANDO_VAGA']));
        const a = (await amb.fx.auditorias('guia', id)).find((x) => x.acao === 'REGULAR');
        expect(a).toMatchObject({ resumo: 'Aprovou guia', antes: { status: 'AGUARDANDO_ANALISE', prioridade: null } });
      }));

    it('reclassificação sem justificativa não altera a guia', () =>
      amb.isolado(async () => {
        const id = await novaGuia();
        await regular.executar(regulador(), id, { acao: 'PRIORIDADE', prioridade: 3 });
        await expect(regular.executar(regulador(), id, { acao: 'PRIORIDADE', prioridade: 1 })).rejects.toThrow(
          'Justificativa obrigatória para reclassificar',
        );
        expect((await amb.fx.guia(id)).prioridade).toBe(3);
      }));

    it('devolver mantém a posição: a data de entrada não muda e o status continua "aberto"', () =>
      amb.isolado(async () => {
        const id = await novaGuia();
        const antes = await amb.fx.guia(id);
        await regular.executar(regulador(), id, { acao: 'DEVOLVER', justificativa: 'Falta laudo' });
        const depois = await amb.fx.guia(id);
        expect(depois).toMatchObject({ status: 'DEVOLVIDO', dataEntrada: antes.dataEntrada });
      }));

    it('permissão, id inválido e guia inexistente', () =>
      amb.isolado(async () => {
        const id = await novaGuia();
        await expect(regular.executar(amb.fx.usuario(['fila.ver']), id, { acao: 'APROVAR' })).rejects.toBeInstanceOf(ErroSemPermissao);
        await expect(regular.executar(regulador(), 'abc', { acao: 'APROVAR' })).rejects.toBeInstanceOf(ErroNaoEncontrado);
        await expect(regular.executar(regulador(), randomUUID(), { acao: 'APROVAR' })).rejects.toThrow('Guia não encontrada');
      }));
  });

  describe('MudarStatusGuia', () => {
    it('fluxo completo: aprovar -> agendar -> remarcar -> agendar -> encerrar', () =>
      amb.isolado(async () => {
        const id = await novaGuia();
        await regular.executar(regulador(), id, { acao: 'APROVAR', prioridade: 2 });
        const agendador = amb.fx.usuario(['guia.agendar'], { nome: 'Agenda' });
        for (const s of ['AGENDADO', 'AGUARDANDO_VAGA', 'AGENDADO', 'ENCERRADO']) {
          await mudar.executar(agendador, id, { status: s, observacao: `para ${s}` });
        }
        expect((await amb.fx.guia(id)).status).toBe('ENCERRADO');
        expect((await amb.fx.auditorias('guia', id)).filter((a) => a.acao === 'STATUS')).toHaveLength(4);
      }));

    it('reenviar pendência exige guia.reenviar', () =>
      amb.isolado(async () => {
        const id = await novaGuia();
        await regular.executar(regulador(), id, { acao: 'DEVOLVER', justificativa: 'Falta exame' });
        await expect(mudar.executar(amb.fx.usuario(['guia.agendar']), id, { status: 'AGUARDANDO_ANALISE' })).rejects.toBeInstanceOf(
          ErroSemPermissao,
        );
        await mudar.executar(amb.fx.usuario(['guia.reenviar']), id, { status: 'AGUARDANDO_ANALISE' });
        expect((await amb.fx.guia(id)).status).toBe('AGUARDANDO_ANALISE');
      }));

    it('transição proibida e status inválido', () =>
      amb.isolado(async () => {
        const id = await novaGuia();
        await expect(mudar.executar(amb.fx.usuario(), id, { status: 'AGENDADO' })).rejects.toThrow('não permitida');
        await expect(mudar.executar(amb.fx.usuario(), id, { status: 'SUMIU' })).rejects.toThrow('Status inválido');
      }));

    it('mesmo status é idempotente e não grava histórico', () =>
      amb.isolado(async () => {
        const id = await novaGuia();
        expect(await mudar.executar(amb.fx.usuario([]), id, { status: 'AGUARDANDO_ANALISE' })).toEqual({ ok: true });
        expect(await amb.fx.historico(id)).toHaveLength(1);
      }));
  });

  describe('Links de exame', () => {
    it('adiciona, remove e audita; remover de novo é ok', () =>
      amb.isolado(async () => {
        const id = await novaGuia();
        const u = amb.fx.usuario(['guia.anexar']);
        const l = await amb.get(AdicionarLinkDeExame).executar(u, id, { url: 'https://lab/x', descricao: 'RX' });
        expect(l).toMatchObject({ url: 'https://lab/x', descricao: 'RX' });
        await amb.get(RemoverLinkDeExame).executar(u, id, l.id);
        expect(await amb.get(RemoverLinkDeExame).executar(u, id, l.id)).toEqual({ ok: true });
        expect((await amb.fx.auditorias('guia_link', id)).map((a) => a.acao)).toEqual(['CRIAR', 'EXCLUIR']);
      }));

    it('guia inexistente e link http', () =>
      amb.isolado(async () => {
        const u = amb.fx.usuario(['guia.anexar']);
        await expect(amb.get(AdicionarLinkDeExame).executar(u, randomUUID(), { url: 'https://a' })).rejects.toThrow('Guia não encontrada');
        await expect(amb.get(AdicionarLinkDeExame).executar(u, await novaGuia(), { url: 'http://a' })).rejects.toThrow('https://');
      }));
  });
});
