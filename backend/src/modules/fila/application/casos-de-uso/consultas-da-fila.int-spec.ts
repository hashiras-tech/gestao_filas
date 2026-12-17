import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { cns as gerarCns, cpf as gerarCpf } from '../../../../../test/support/documentos';
import { AssinadorDeAnexos } from '../../../../shared/application/portas/anexos';
import { ErroNaoEncontrado, ErroSemPermissao } from '../../../../shared/domain/erros';
import { Permissao } from '../../../../shared/domain/permissoes';
import { CadastrarGuia } from '../../../guias/application/casos-de-uso/cadastrar-guia';
import { AdicionarLinkDeExame } from '../../../guias/application/casos-de-uso/links-de-exame';
import { MudarStatusGuia } from '../../../guias/application/casos-de-uso/mudar-status-guia';
import { RegularGuia } from '../../../guias/application/casos-de-uso/regular-guia';
import { AbrirFichaDoPaciente } from './abrir-ficha-do-paciente';
import { AbrirGuia } from './abrir-guia';
import { BuscarPacientes } from './buscar-pacientes';
import { ConsultarPainel } from './consultar-painel';
import { ExportarFila } from './exportar-fila';
import { ListarFila } from './listar-fila';
import { PacientePorDocumento } from './paciente-por-documento';

type Situacao = 'AGUARDANDO_ANALISE' | 'AGUARDANDO_VAGA' | 'DEVOLVIDO' | 'INDEFERIDO' | 'AGENDADO' | 'ENCERRADO';

interface NovaGuia {
  unidadeId: number;
  procedimentoId: number;
  dataEntrada?: string;
  nome?: string;
  cpf?: string;
  cns?: string;
  nascimento?: string;
  cid?: string;
  caixa?: string;
  prestadorId?: number;
  medico?: string;
  prioridade?: number;
  status?: Situacao;
  anexo?: boolean;
}

/**
 * Consultas da fila (lado de leitura). Os dados são criados pelos casos de uso de escrita do módulo de guias,
 * dentro da transação revertida de cada teste. Datas relativas ao relógio fixo (2026-12-14).
 */
describe('Consultas da fila (integração)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  const todos = (): Permissao[] => ['fila.ver', 'paciente.ver', 'guia.cadastrar', 'guia.regular', 'relatorio.exportar', 'painel.ver'];
  const gestor = () => amb.fx.usuario(todos());
  const daUnidade = (unidadeId: number | null, p: Permissao[] = todos()) => amb.fx.usuario([...p, 'escopo.unidade'], { unidadeId });

  /** Cadastra e leva a guia até a situação pedida, pelo fluxo real (regulação/agenda). */
  async function guia(o: NovaGuia): Promise<{ id: string; numero: string; pacienteId: string; cpf: string }> {
    const cpf = o.cpf ?? gerarCpf();
    const campos: Record<string, unknown> = {
      nome: o.nome ?? 'Paciente de Teste',
      cpf,
      nascimento: o.nascimento ?? '1960-05-10',
      unidadeId: String(o.unidadeId),
      procedimentoId: String(o.procedimentoId),
      dataSolicitacao: o.dataEntrada ?? '2026-12-10',
      dataEntrada: o.dataEntrada ?? '2026-12-10',
    };
    if (o.cns) campos.cns = o.cns;
    if (o.cid) campos.cid = o.cid;
    if (o.caixa) campos.caixa = o.caixa;
    if (o.prestadorId) campos.prestadorId = String(o.prestadorId);
    if (o.medico) campos.medico = o.medico;
    const anexo = o.anexo ? { mime: 'application/pdf', bytes: new Uint8Array(Buffer.from('%PDF-1.4 fila')) } : null;
    const { id } = await amb.get(CadastrarGuia).executar(amb.fx.usuario(['guia.cadastrar'], { nome: 'Digitador' }), { campos, anexo });
    const reg = amb.fx.usuario(['guia.regular'], { nome: 'Dr. Regulador' });
    const agenda = amb.fx.usuario(['guia.agendar'], { nome: 'Agenda' });
    const status = o.status ?? 'AGUARDANDO_ANALISE';
    const prioridade = o.prioridade ?? (['AGUARDANDO_VAGA', 'AGENDADO', 'ENCERRADO'].includes(status) ? 3 : undefined);
    if (prioridade) await amb.get(RegularGuia).executar(reg, id, { acao: 'PRIORIDADE', prioridade });
    if (status === 'DEVOLVIDO') await amb.get(RegularGuia).executar(reg, id, { acao: 'DEVOLVER', justificativa: 'Falta laudo' });
    if (status === 'INDEFERIDO') await amb.get(RegularGuia).executar(reg, id, { acao: 'INDEFERIR', justificativa: 'Fora do protocolo' });
    if (['AGUARDANDO_VAGA', 'AGENDADO', 'ENCERRADO'].includes(status)) await amb.get(RegularGuia).executar(reg, id, { acao: 'APROVAR' });
    if (['AGENDADO', 'ENCERRADO'].includes(status)) await amb.get(MudarStatusGuia).executar(agenda, id, { status: 'AGENDADO' });
    if (status === 'ENCERRADO') await amb.get(MudarStatusGuia).executar(agenda, id, { status: 'ENCERRADO' });
    const g = await amb.fx.guia(id);
    return { id, numero: g.numero, pacienteId: g.pacienteId, cpf };
  }

  const listar = (f: Record<string, unknown>, u = gestor()) => amb.get(ListarFila).executar(u, f);
  const ids = async (f: Record<string, unknown>, u = gestor()) => (await listar(f, u)).items.map((g) => g.id).sort();

  describe('ListarFila: posição na fila', () => {
    it('prioridade vence a data; DEVOLVIDO mantém o lugar; guias fechadas ficam sem posição e no fim', () =>
      amb.isolado(async () => {
        const u1 = await amb.fx.unidade();
        const u2 = await amb.fx.unidade();
        const p = await amb.fx.procedimento({ nome: 'Fila Catarata' });
        const outro = await amb.fx.procedimento({ nome: 'Fila Outro' });
        const semPrioridade = await guia({ unidadeId: u1.id, procedimentoId: p.id, dataEntrada: '2026-12-01' });
        const urgente = await guia({ unidadeId: u2.id, procedimentoId: p.id, dataEntrada: '2026-12-05', prioridade: 1, status: 'AGUARDANDO_VAGA' });
        const devolvida = await guia({ unidadeId: u1.id, procedimentoId: p.id, dataEntrada: '2026-11-20', status: 'DEVOLVIDO' });
        const indeferida = await guia({ unidadeId: u1.id, procedimentoId: p.id, dataEntrada: '2026-11-01', status: 'INDEFERIDO' });
        const agendada = await guia({ unidadeId: u1.id, procedimentoId: p.id, dataEntrada: '2026-10-01', prioridade: 1, status: 'AGENDADO' });
        const deOutroProcedimento = await guia({ unidadeId: u1.id, procedimentoId: outro.id, dataEntrada: '2026-12-10' });

        const r = await listar({ procedimentoId: String(p.id) });
        expect(r.items.map((g) => [g.id, g.posicao, g.totalFila])).toEqual([
          [urgente.id, 1, 3],
          [devolvida.id, 2, 3],
          [semPrioridade.id, 3, 3],
          [agendada.id, null, null],
          [indeferida.id, null, null],
        ]);
        expect(r.total).toBe(5);

        // A posição é a da fila inteira do procedimento, mesmo filtrando por unidade.
        const daU1 = await listar({ procedimentoId: String(p.id), unidadeId: String(u1.id), status: 'ABERTOS' });
        expect(daU1.items.map((g) => [g.id, g.posicao])).toEqual([[devolvida.id, 2], [semPrioridade.id, 3]]);

        // Cada procedimento tem sua fila.
        const [o] = (await listar({ procedimentoId: String(outro.id) })).items;
        expect(o).toMatchObject({ id: deOutroProcedimento.id, posicao: 1, totalFila: 1 });
      }));

    it('mesma prioridade e data: desempata pela ordem de cadastro (número)', () =>
      amb.isolado(async () => {
        const u = await amb.fx.unidade();
        const p = await amb.fx.procedimento();
        const a = await guia({ unidadeId: u.id, procedimentoId: p.id, dataEntrada: '2026-12-01' });
        const b = await guia({ unidadeId: u.id, procedimentoId: p.id, dataEntrada: '2026-12-01' });
        expect((await listar({ procedimentoId: String(p.id) })).items.map((g) => [g.id, g.posicao])).toEqual([[a.id, 1], [b.id, 2]]);
      }));

    it('devolve o resumo com os nomes de campo do contrato', () =>
      amb.isolado(async () => {
        const regiao = await amb.fx.regiao();
        const u = await amb.fx.unidade({ regiaoId: regiao.id });
        const p = await amb.fx.procedimento({ tipo: 'CIRURGIA', sigtapCodigo: '0405050372' });
        const pt = await amb.fx.prestador();
        await amb.fx.cid('H259', 'Catarata não especificada');
        const g = await guia({
          unidadeId: u.id, procedimentoId: p.id, dataEntrada: '2026-11-01', nome: 'João Ávila', nascimento: '1950-01-01',
          cid: 'H25.9', caixa: 'CX-01', prestadorId: pt.id, prioridade: 1, status: 'AGUARDANDO_VAGA',
        });
        const [item] = (await listar({ procedimentoId: String(p.id) })).items;
        expect(item).toEqual({
          id: g.id, numero: g.numero, pacienteId: g.pacienteId, pacienteNome: 'João Ávila', cpf: g.cpf, nascimento: '1950-01-01',
          procedimento: p.nome, tipo: 'CIRURGIA', sigtapCodigo: '0405050372', unidade: u.nome, regiao: regiao.nome, prestador: pt.nome,
          prioridade: 1, status: 'AGUARDANDO_VAGA', cid: 'H259', origem: 'ACERVO', regulador: 'Dr. Regulador', duplicada: false,
          dataEntrada: '2026-11-01', dias: 43, diasSituacao: expect.any(Number), posicao: 1, totalFila: 1, caixa: 'CX-01',
        });
      }));
  });

  describe('ListarFila: escopo e permissão', () => {
    it('usuário da unidade só vê a própria unidade, mesmo pedindo outra; sem unidade não vê nada', () =>
      amb.isolado(async () => {
        const a = await amb.fx.unidade();
        const b = await amb.fx.unidade();
        const p = await amb.fx.procedimento();
        const ga = await guia({ unidadeId: a.id, procedimentoId: p.id });
        await guia({ unidadeId: b.id, procedimentoId: p.id });
        const f = { procedimentoId: String(p.id) };
        expect(await ids(f, daUnidade(a.id))).toEqual([ga.id]);
        expect(await ids({ ...f, unidadeId: String(b.id) }, daUnidade(a.id))).toEqual([ga.id]);
        expect((await listar(f, daUnidade(null))).total).toBe(0);
        expect(await ids(f)).toHaveLength(2);
      }));

    it('exige fila.ver ou paciente.ver', () =>
      amb.isolado(async () => {
        await expect(listar({}, amb.fx.usuario(['painel.ver']))).rejects.toBeInstanceOf(ErroSemPermissao);
        await expect(listar({}, amb.fx.usuario(['paciente.ver']))).resolves.toMatchObject({ page: 1, size: 25 });
      }));
  });

  describe('ListarFila: filtros', () => {
    it('cada filtro restringe como no sistema antigo', () =>
      amb.isolado(async () => {
        const regiao = await amb.fx.regiao();
        const u = await amb.fx.unidade({ regiaoId: regiao.id });
        const esp1 = await amb.fx.especialidade();
        const p1 = await amb.fx.procedimento({ tipo: 'CIRURGIA', especialidadeId: esp1.id });
        const sig = await amb.fx.sigtap({ instrumentos: ['BPA-I', 'APAC'] });
        const p2 = await amb.fx.procedimento({ tipo: 'EXAME', sigtapCodigo: sig.codigo });
        const pt = await amb.fx.prestador();
        await amb.fx.cid('H259', 'Catarata');
        await amb.fx.cid('H33', 'Descolamento da retina');
        const cnsB = gerarCns();
        const a = await guia({
          unidadeId: u.id, procedimentoId: p1.id, nome: 'João Ávila', nascimento: '1950-01-01', dataEntrada: '2026-11-01',
          cid: 'H259', caixa: 'CX-01', prestadorId: pt.id, prioridade: 1, status: 'AGUARDANDO_VAGA',
        });
        const b = await guia({ unidadeId: u.id, procedimentoId: p2.id, nome: 'Maria Souza', nascimento: '2000-06-15', dataEntrada: '2026-12-10', cns: cnsB });
        const c = await guia({
          unidadeId: u.id, procedimentoId: p1.id, nome: 'Ana Lima', nascimento: '1990-01-01', dataEntrada: '2026-12-14',
          cid: 'H33', prioridade: 2, status: 'AGENDADO',
        });
        const base = { unidadeId: String(u.id) };
        const so = (...g: { id: string }[]) => g.map((x) => x.id).sort();
        const casos: [Record<string, string>, string[]][] = [
          [{}, so(a, b, c)],
          [{ q: 'avila' }, so(a)],
          [{ q: 'MARIA souza' }, so(b)],
          [{ q: b.numero.slice(-6) }, so(b)],
          [{ q: c.cpf.slice(0, 9) }, so(c)],
          [{ q: cnsB.slice(0, 12) }, so(b)],
          [{ procedimentoId: String(p2.id) }, so(b)],
          [{ especialidadeId: String(esp1.id) }, so(a, c)],
          [{ tipo: 'EXAME' }, so(b)],
          [{ prestadorId: String(pt.id) }, so(a)],
          [{ prioridade: 'sem' }, so(b)],
          [{ prioridade: '1' }, so(a)],
          [{ cid: 'h25.9' }, so(a)],
          [{ cid: 'H' }, so(a, c)],
          [{ instrumento: 'APAC' }, so(b)],
          [{ origem: 'ACERVO' }, so(a)],
          [{ status: 'AGENDADO' }, so(c)],
          [{ status: 'ABERTOS' }, so(a, b)],
          [{ status: 'AGENDADO,AGUARDANDO_ANALISE' }, so(b, c)],
          [{ dias: '10' }, so(b, c)],
          [{ de: '2026-12-01' }, so(b, c)],
          [{ ate: '2026-12-10' }, so(a, b)],
          [{ de: '2026-12-01', ate: '2026-12-10' }, so(b)],
          [{ caixa: 'cx-0' }, so(a)],
          [{ idadeMin: '70' }, so(a)],
          [{ idadeMax: '30' }, so(b)],
          [{ idadeMin: '30', idadeMax: '40' }, so(c)],
          [{ esperaMin: '4' }, so(a, b)],
        ];
        for (const [f, esperado] of casos) {
          expect([f, await ids({ ...base, ...f })]).toEqual([f, esperado]);
        }
        expect(await ids({ regiaoId: String(regiao.id) })).toEqual(so(a, b, c));
      }));

    it('status inválido: 400 com a mensagem do sistema antigo', () =>
      amb.isolado(async () => {
        await expect(listar({ status: 'AGENDADO,SUMIU' })).rejects.toThrow('Status inválido');
      }));

    it('entrada do usuário nunca vira SQL', () =>
      amb.isolado(async () => {
        const u = await amb.fx.unidade();
        const p = await amb.fx.procedimento();
        await guia({ unidadeId: u.id, procedimentoId: p.id });
        const r = await listar({ procedimentoId: String(p.id), q: "x' OR 1=1 --", ordem: 'g.id; DROP TABLE guia' });
        expect(r.total).toBe(0);
        expect(await ids({ procedimentoId: String(p.id) })).toHaveLength(1);
      }));
  });

  describe('ListarFila: paginação e ordem', () => {
    it('página, tamanho e total (o total continua certo numa página além do fim)', () =>
      amb.isolado(async () => {
        const u = await amb.fx.unidade();
        const p = await amb.fx.procedimento();
        const g = [];
        for (const d of ['2026-12-01', '2026-12-02', '2026-12-03']) g.push(await guia({ unidadeId: u.id, procedimentoId: p.id, dataEntrada: d }));
        const f = { procedimentoId: String(p.id), size: '2' };
        expect(await listar({ ...f, page: '1' })).toMatchObject({ total: 3, page: 1, size: 2, items: [{ id: g[0].id }, { id: g[1].id }] });
        expect(await listar({ ...f, page: '2' })).toMatchObject({ total: 3, page: 2, size: 2, items: [{ id: g[2].id }] });
        expect(await listar({ ...f, page: '9' })).toMatchObject({ total: 3, page: 9, items: [] });
        expect(await listar({ procedimentoId: String(p.id), size: '999' })).toMatchObject({ size: 200 });
      }));

    it('ordem "recentes" (cadastro mais novo primeiro) e "situacao" (parada há mais tempo primeiro)', () =>
      amb.isolado(async () => {
        const u = await amb.fx.unidade();
        const p = await amb.fx.procedimento();
        const a = await guia({ unidadeId: u.id, procedimentoId: p.id, dataEntrada: '2026-12-01' });
        const b = await guia({ unidadeId: u.id, procedimentoId: p.id, dataEntrada: '2026-12-02' });
        const c = await guia({ unidadeId: u.id, procedimentoId: p.id, dataEntrada: '2026-12-03' });
        const ajustar = async (id: string, criado: string, status: string) =>
          amb.ctx.db.execute(sql`UPDATE guia SET criado_em = ${criado}::timestamp, status_em = ${status}::timestamptz WHERE id = ${id}`);
        await ajustar(a.id, '2026-12-01 10:00', '2026-12-05 10:00-03');
        await ajustar(b.id, '2026-12-03 10:00', '2026-12-01 10:00-03');
        await ajustar(c.id, '2026-12-02 10:00', '2026-12-03 10:00-03');
        const ordem = async (o: string) => (await listar({ procedimentoId: String(p.id), ordem: o })).items.map((g) => g.id);
        expect(await ordem('recentes')).toEqual([b.id, c.id, a.id]);
        expect(await ordem('situacao')).toEqual([b.id, c.id, a.id]);
        expect(await ordem('')).toEqual([a.id, b.id, c.id]);
      }));
  });

  describe('ExportarFila (CSV)', () => {
    it('gera o CSV dos filtros e audita a exportação com os filtros usados', () =>
      amb.isolado(async () => {
        const u = await amb.fx.unidade();
        const p = await amb.fx.procedimento({ sigtapCodigo: '0405050372' });
        const a = await guia({ unidadeId: u.id, procedimentoId: p.id, dataEntrada: '2026-12-01', nome: 'Silva; "Zé"', prioridade: 1, status: 'AGUARDANDO_VAGA' });
        const b = await guia({ unidadeId: u.id, procedimentoId: p.id, dataEntrada: '2026-12-04', caixa: 'CX 9' });
        const usuario = amb.fx.usuario(['fila.ver', 'relatorio.exportar'], { nome: 'Exportador' });
        const csv = await amb.get(ExportarFila).executar(usuario, { procedimentoId: String(p.id), size: '1', q: '' });
        expect(csv.charCodeAt(0)).toBe(0xfeff);
        const linhas = csv.slice(1).split('\r\n');
        expect(linhas).toHaveLength(3); // cabeçalho + 2 (o tamanho da página não limita a exportação)
        expect(linhas[0].split(';')).toHaveLength(17);
        expect(linhas[1]).toBe(
          `1;${a.numero};"Silva; ""Zé""";${a.cpf};${p.nome};0405050372;;${u.nome};;;Vermelho;2026-12-01;13;AGUARDANDO_VAGA;Dr. Regulador;DIGITAL;`,
        );
        expect(linhas[2]).toBe(`2;${b.numero};Paciente de Teste;${b.cpf};${p.nome};0405050372;;${u.nome};;;Sem classificação;2026-12-04;10;AGUARDANDO_ANALISE;;DIGITAL;CX 9`);

        const [aud] = (await amb.fx.auditorias('guia')).filter((x) => x.acao === 'EXPORTAR');
        expect(aud).toMatchObject({
          usuarioNome: 'Exportador', entidadeId: null, resumo: 'Exportou relatório com 2 guias',
          depois: { filtros: { procedimentoId: String(p.id), size: '1' } },
        });
      }));

    it('exige relatorio.exportar e, como a listagem, fila.ver ou paciente.ver; respeita o escopo', () =>
      amb.isolado(async () => {
        const a = await amb.fx.unidade();
        const b = await amb.fx.unidade();
        const p = await amb.fx.procedimento();
        const ga = await guia({ unidadeId: a.id, procedimentoId: p.id });
        await guia({ unidadeId: b.id, procedimentoId: p.id });
        const exportar = amb.get(ExportarFila);
        await expect(exportar.executar(amb.fx.usuario(['fila.ver']), {})).rejects.toBeInstanceOf(ErroSemPermissao);
        await expect(exportar.executar(amb.fx.usuario(['relatorio.exportar']), {})).rejects.toBeInstanceOf(ErroSemPermissao);
        const csv = await exportar.executar(daUnidade(a.id, ['fila.ver', 'relatorio.exportar']), { procedimentoId: String(p.id) });
        expect(csv.split('\r\n')).toHaveLength(2);
        expect(csv).toContain(ga.numero);
      }));
  });

  describe('Pacientes', () => {
    it('busca por documento: CPF (11) ou CNS (15); curto ou desconhecido devolve null; exige guia.cadastrar', () =>
      amb.isolado(async () => {
        const u = await amb.fx.unidade();
        const p = await amb.fx.procedimento();
        const cnsP = gerarCns();
        const g = await guia({ unidadeId: u.id, procedimentoId: p.id, nome: 'Rita Doc', cns: cnsP, nascimento: '1970-02-03' });
        const caso = amb.get(PacientePorDocumento);
        const cad = amb.fx.usuario(['guia.cadastrar']);
        const esperado = { id: g.pacienteId, nome: 'Rita Doc', cpf: g.cpf, cns: cnsP, nascimento: '1970-02-03', telefone: null, nomeMae: null };
        expect(await caso.executar(cad, `${g.cpf.slice(0, 3)}.${g.cpf.slice(3, 6)}.${g.cpf.slice(6, 9)}-${g.cpf.slice(9)}`)).toEqual(esperado);
        expect(await caso.executar(cad, cnsP)).toEqual(esperado);
        expect(await caso.executar(cad, g.cpf.slice(0, 10))).toBeNull();
        expect(await caso.executar(cad, '00000000000')).toBeNull();
        expect(await caso.executar(cad, undefined)).toBeNull();
        await expect(caso.executar(amb.fx.usuario(['paciente.ver']), g.cpf)).rejects.toBeInstanceOf(ErroSemPermissao);
      }));

    it('busca livre: mínimo 2 letras; exige paciente.ver; respeita o escopo', () =>
      amb.isolado(async () => {
        const a = await amb.fx.unidade();
        const b = await amb.fx.unidade();
        const p = await amb.fx.procedimento();
        const nome = `Zuleide Buscável ${randomUUID().slice(0, 6)}`;
        const ga = await guia({ unidadeId: a.id, procedimentoId: p.id, nome });
        const gb = await guia({ unidadeId: b.id, procedimentoId: p.id, nome });
        const buscar = amb.get(BuscarPacientes);
        expect(await buscar.executar(gestor(), ' z ')).toEqual([]);
        expect((await buscar.executar(gestor(), nome.toUpperCase())).map((g) => g.id).sort()).toEqual([ga.id, gb.id].sort());
        expect((await buscar.executar(daUnidade(a.id, ['paciente.ver']), nome)).map((g) => g.id)).toEqual([ga.id]);
        await expect(buscar.executar(amb.fx.usuario(['fila.ver']), nome)).rejects.toBeInstanceOf(ErroSemPermissao);
      }));

    it('ficha: dados, guias (abertas primeiro, mais recentes antes) e auditoria LGPD', () =>
      amb.isolado(async () => {
        const u = await amb.fx.unidade();
        const p1 = await amb.fx.procedimento();
        const p2 = await amb.fx.procedimento();
        const cpf = gerarCpf();
        const fechada = await guia({ unidadeId: u.id, procedimentoId: p1.id, cpf, nome: 'Lúcia Ficha', dataEntrada: '2026-12-12', status: 'INDEFERIDO' });
        const antiga = await guia({ unidadeId: u.id, procedimentoId: p1.id, cpf, nome: 'Lúcia Ficha', dataEntrada: '2026-11-01' });
        const nova = await guia({ unidadeId: u.id, procedimentoId: p2.id, cpf, nome: 'Lúcia Ficha', dataEntrada: '2026-12-01' });
        const leitor = amb.fx.usuario(['paciente.ver'], { nome: 'Leitora' });
        const r = await amb.get(AbrirFichaDoPaciente).executar(leitor, antiga.pacienteId);
        expect(r.paciente).toEqual({ id: antiga.pacienteId, nome: 'Lúcia Ficha', cpf, cns: null, nascimento: '1960-05-10', telefone: null, nomeMae: null });
        expect(r.guias.map((g) => g.id)).toEqual([nova.id, antiga.id, fechada.id]);
        expect(r.guias[0]).toMatchObject({ pacienteNome: 'Lúcia Ficha', posicao: 1 });
        const aud = await amb.fx.auditorias('paciente', antiga.pacienteId);
        expect(aud).toHaveLength(1);
        expect(aud[0]).toMatchObject({ acao: 'VISUALIZAR', usuarioNome: 'Leitora', resumo: 'Abriu a ficha de Lúcia Ficha' });
      }));

    it('ficha com escopo: só guias da unidade; sem guia na unidade é 404 (e não audita)', () =>
      amb.isolado(async () => {
        const a = await amb.fx.unidade();
        const b = await amb.fx.unidade();
        const c = await amb.fx.unidade();
        const p1 = await amb.fx.procedimento();
        const p2 = await amb.fx.procedimento();
        const cpf = gerarCpf();
        const ga = await guia({ unidadeId: a.id, procedimentoId: p1.id, cpf });
        await guia({ unidadeId: b.id, procedimentoId: p2.id, cpf });
        const ficha = amb.get(AbrirFichaDoPaciente);
        expect((await ficha.executar(daUnidade(a.id, ['paciente.ver']), ga.pacienteId)).guias.map((g) => g.id)).toEqual([ga.id]);
        await expect(ficha.executar(daUnidade(c.id, ['paciente.ver']), ga.pacienteId)).rejects.toThrow(new ErroNaoEncontrado('Paciente não encontrado'));
        await expect(ficha.executar(daUnidade(null, ['paciente.ver']), ga.pacienteId)).rejects.toBeInstanceOf(ErroNaoEncontrado);
        expect(await amb.fx.auditorias('paciente', ga.pacienteId)).toHaveLength(1);
      }));

    it('ficha: id inválido ou inexistente é 404; exige paciente.ver', () =>
      amb.isolado(async () => {
        const ficha = amb.get(AbrirFichaDoPaciente);
        await expect(ficha.executar(gestor(), 'abc')).rejects.toThrow(new ErroNaoEncontrado('Paciente não encontrado'));
        await expect(ficha.executar(gestor(), randomUUID())).rejects.toThrow('Paciente não encontrado');
        await expect(ficha.executar(amb.fx.usuario(['fila.ver']), randomUUID())).rejects.toBeInstanceOf(ErroSemPermissao);
      }));
  });

  describe('AbrirGuia (detalhe)', () => {
    it('detalhe completo: histórico (mais novo primeiro), links, anexo por URL assinada e auditoria LGPD', () =>
      amb.isolado(async () => {
        const u = await amb.fx.unidade();
        const esp = await amb.fx.especialidade();
        const p = await amb.fx.procedimento({ especialidadeId: esp.id });
        const pt = await amb.fx.prestador();
        await amb.fx.cid('H33', 'Descolamento e defeitos da retina');
        const cpf = gerarCpf();
        const primeira = await guia({ unidadeId: u.id, procedimentoId: p.id, cpf, dataEntrada: '2026-12-01' });
        const g = await guia({
          unidadeId: u.id, procedimentoId: p.id, cpf, nome: 'Paciente de Teste', dataEntrada: '2026-12-05', cid: 'H33', medico: 'Dra. Ana',
          prestadorId: pt.id, prioridade: 2, status: 'AGUARDANDO_VAGA', anexo: true,
        });
        await amb.get(AdicionarLinkDeExame).executar(amb.fx.usuario(['guia.anexar']), g.id, { url: 'https://lab.exemplo/rx', descricao: 'RX' });

        // Eventos da mesma transação têm o mesmo now(): espaça as datas para a ordem ser determinística.
        await amb.ctx.db.execute(sql`UPDATE guia_historico SET data = data - CASE
            WHEN tipo = 'PRIORIDADE' THEN interval '2 min' WHEN status = 'AGUARDANDO_ANALISE' THEN interval '3 min' ELSE interval '1 min' END
          WHERE guia_id = ${g.id}`);
        const leitor = amb.fx.usuario(['guia.regular'], { nome: 'Regula' });
        const d = await amb.get(AbrirGuia).executar(leitor, g.id);
        expect(d).toMatchObject({
          id: g.id, numero: g.numero, pacienteNome: 'Paciente de Teste', especialidade: esp.nome, cid: 'H33',
          cidNome: 'Descolamento e defeitos da retina', medico: 'Dra. Ana', prestadorId: pt.id, prestador: pt.nome,
          duplicadaDe: primeira.id, duplicada: true, dataEntrada: '2026-12-01', dataSolicitacao: '2026-12-05',
          status: 'AGUARDANDO_VAGA', prioridade: 2, regulador: 'Dr. Regulador', posicao: 1, totalFila: 2,
        });
        expect(d.reguladoEm).toBeInstanceOf(Date);
        expect(d.historico.map((h) => `${h.tipo}:${h.status}`)).toEqual(['STATUS:AGUARDANDO_VAGA', 'PRIORIDADE:AGUARDANDO_ANALISE', 'STATUS:AGUARDANDO_ANALISE']);
        expect(d.historico[0]).toEqual({
          tipo: 'STATUS', status: 'AGUARDANDO_VAGA', prioridade: 2, data: expect.any(Date), usuario: 'Dr. Regulador', observacao: null, justificativa: null,
        });
        expect(d.links).toEqual([{ id: expect.any(String), url: 'https://lab.exemplo/rx', descricao: 'RX', criadoEm: expect.any(Date) }]);

        const m = /^\/api\/anexos\/([^/]+)\/(.+)$/.exec(d.anexoUrl ?? '');
        expect(m).not.toBeNull();
        expect(amb.get(AssinadorDeAnexos).conferir(m![1], m![2])).toBe(true);
        expect((await amb.fx.guia(g.id)).anexoUrl).toBe(`anexo:${m![2]}`);

        const aud = (await amb.fx.auditorias('guia', g.id)).filter((a) => a.acao === 'VISUALIZAR');
        expect(aud).toHaveLength(1);
        expect(aud[0]).toMatchObject({ usuarioNome: 'Regula', resumo: `Abriu a guia ${g.numero} (Paciente de Teste)` });
      }));

    it('escopo: guia de outra unidade é 404; da própria unidade abre', () =>
      amb.isolado(async () => {
        const a = await amb.fx.unidade();
        const b = await amb.fx.unidade();
        const p = await amb.fx.procedimento();
        const g = await guia({ unidadeId: a.id, procedimentoId: p.id });
        const abrir = amb.get(AbrirGuia);
        await expect(abrir.executar(daUnidade(b.id, ['paciente.ver']), g.id)).rejects.toThrow(new ErroNaoEncontrado('Guia não encontrada'));
        expect((await abrir.executar(daUnidade(a.id, ['paciente.ver']), g.id)).anexoUrl).toBeNull();
        expect((await amb.fx.auditorias('guia', g.id)).filter((x) => x.acao === 'VISUALIZAR')).toHaveLength(1);
      }));

    it('id inválido ou inexistente é 404; exige paciente.ver ou guia.regular', () =>
      amb.isolado(async () => {
        const abrir = amb.get(AbrirGuia);
        await expect(abrir.executar(gestor(), 'nao-e-uuid')).rejects.toThrow(new ErroNaoEncontrado('Guia não encontrada'));
        await expect(abrir.executar(gestor(), randomUUID())).rejects.toThrow('Guia não encontrada');
        await expect(abrir.executar(amb.fx.usuario(['fila.ver']), randomUUID())).rejects.toBeInstanceOf(ErroSemPermissao);
      }));
  });

  describe('ConsultarPainel', () => {
    /** Unidade nova com dados conhecidos; o painel é consultado por um usuário restrito a ela. */
    async function cenarioDoPainel() {
      const regiao = await amb.fx.regiao();
      const u = await amb.fx.unidade({ regiaoId: regiao.id });
      const cir = await amb.fx.procedimento({ nome: 'Painel Cirurgia', tipo: 'CIRURGIA', valor: 1000 });
      const exa = await amb.fx.procedimento({ nome: 'Painel Exame', tipo: 'EXAME', valor: 200 });
      const con = await amb.fx.procedimento({ nome: 'Painel Consulta', tipo: 'CONSULTA', valor: 50 });
      const out = await amb.fx.procedimento({ nome: 'Painel Outro', tipo: 'OUTRO', valor: 10 });
      await amb.fx.cid('H259', 'Catarata');
      await amb.fx.cid('H33', 'Descolamento da retina');
      const em = (procedimentoId: number, o: Partial<NovaGuia> = {}) => guia({ unidadeId: u.id, procedimentoId, dataEntrada: '2026-12-04', ...o });
      await em(cir.id, { prioridade: 1, status: 'AGUARDANDO_VAGA', cid: 'H259' });
      await em(cir.id, { cid: 'H259' });
      await em(cir.id, { cid: 'H33' });
      await em(exa.id);
      await em(exa.id, { status: 'DEVOLVIDO', dataEntrada: '2026-12-12' });
      await em(con.id);
      await em(out.id);
      await em(out.id);
      const agendada = await em(cir.id, { dataEntrada: '2026-11-10', status: 'AGENDADO' });
      const encerrada = await em(exa.id, { dataEntrada: '2026-11-10', status: 'ENCERRADO' });
      // Saídas: datas fixas no histórico (o banco grava now()).
      await amb.ctx.db.execute(sql`UPDATE guia_historico SET data = '2026-11-15 12:00-03' WHERE guia_id = ${agendada.id} AND status = 'AGENDADO'`);
      await amb.ctx.db.execute(
        sql`UPDATE guia_historico SET data = '2026-12-02 12:00-03' WHERE guia_id = ${encerrada.id} AND status IN ('AGENDADO','ENCERRADO')`,
      );
      return { u, regiao, cir, exa, con, painel: (f: Record<string, unknown> = {}) => amb.get(ConsultarPainel).executar(daUnidade(u.id, ['painel.ver']), f) };
    }

    it('KPIs, distribuições e série de 12 meses num conjunto conhecido', () =>
      amb.isolado(async () => {
        const { regiao, cir, exa, con, painel } = await cenarioDoPainel();
        const r = await painel();
        expect(r).toMatchObject({ total: 8, cirurgias: 3, semClassificacao: 7, esperaMedia: 9, custo: 3470 });
        expect(r.porProcedimento).toEqual([
          { id: cir.id, nome: 'Painel Cirurgia', qtd: 3, pct: 37.5 },
          { id: con.id, nome: 'Painel Consulta', qtd: 1, pct: 12.5 },
          { id: exa.id, nome: 'Painel Exame', qtd: 2, pct: 25 },
          { id: null, nome: 'Outros procedimentos', qtd: 2, pct: 25 },
        ]);
        expect(r.porTipo).toEqual([
          { tipo: 'CIRURGIA', qtd: 3, pct: 37.5 },
          { tipo: 'CONSULTA', qtd: 1, pct: 12.5 },
          { tipo: 'EXAME', qtd: 2, pct: 25 },
          { tipo: 'OUTRO', qtd: 2, pct: 25 },
        ]);
        expect(r.porStatus).toEqual([
          { status: 'AGUARDANDO_ANALISE', qtd: 6 },
          { status: 'AGUARDANDO_VAGA', qtd: 1 },
          { status: 'DEVOLVIDO', qtd: 1 },
        ]);
        expect(r.porRegiao).toEqual([{ regiao: regiao.nome, qtd: 8 }]);
        expect(r.topCid).toEqual([
          { codigo: 'H259', nome: 'Catarata', qtd: 2 },
          { codigo: 'H33', nome: 'Descolamento da retina', qtd: 1 },
        ]);
        expect(r.serie).toHaveLength(12);
        expect(r.serie[0]).toEqual({ mes: '2026-01', entradas: 0, saidas: 0 });
        expect(r.serie.slice(10)).toEqual([
          { mes: '2026-11', entradas: 2, saidas: 1 },
          { mes: '2026-12', entradas: 8, saidas: 1 },
        ]);
      }));

    it('filtros do painel (tipo, dias) e escopo de outra unidade', () =>
      amb.isolado(async () => {
        const { painel } = await cenarioDoPainel();
        expect(await painel({ tipo: 'EXAME' })).toMatchObject({ total: 2, cirurgias: 0, custo: 400 });
        expect((await painel({ dias: '5' })).total).toBe(1);
        const outra = await amb.fx.unidade();
        const vazio = await amb.get(ConsultarPainel).executar(daUnidade(outra.id, ['painel.ver']), {});
        expect(vazio).toMatchObject({ total: 0, esperaMedia: 0, custo: 0, porProcedimento: [], porStatus: [], topCid: [] });
        expect(vazio.serie.every((m) => m.entradas === 0 && m.saidas === 0)).toBe(true);
      }));

    it('exige painel.ver', () =>
      amb.isolado(async () => {
        await expect(amb.get(ConsultarPainel).executar(amb.fx.usuario(['fila.ver']), {})).rejects.toBeInstanceOf(ErroSemPermissao);
      }));
  });
});
