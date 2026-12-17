import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { sql } from 'drizzle-orm';
import { cns, cpf } from '../../../../../test/support/documentos';
import { ErroConflito, ErroSemPermissao, ErroValidacao } from '../../../../shared/domain/erros';
import { CadastrarGuia } from './cadastrar-guia';

describe('CadastrarGuia (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: CadastrarGuia;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(CadastrarGuia);
  });
  afterAll(() => amb.fechar());

  const digitador = () => amb.fx.usuario(['guia.cadastrar'], { nome: 'Digitadora' });

  it('cadastra em AGUARDANDO_ANALISE, sem prioridade, com histórico e auditoria', () =>
    amb.isolado(async () => {
      const campos = await amb.fx.camposDeGuia({ cns: cns(), telefone: '(31) 99999-0000', caixa: 'CX-12' });
      const r = await caso.executar(digitador(), { campos });
      const g = await amb.fx.guia(r.id);
      expect(r).toEqual({ id: g.id, duplicada: false, dataEntrada: '2026-12-14' });
      expect(g).toMatchObject({ status: 'AGUARDANDO_ANALISE', prioridade: null, origem: 'DIGITAL', caixa: 'CX-12', duplicadaDe: null });
      expect(g.numero).toMatch(/^G\d{4}-\d{6}$/);
      const [h] = await amb.fx.historico(r.id);
      expect(h).toMatchObject({ status: 'AGUARDANDO_ANALISE', usuario: 'Digitadora', observacao: 'Guia digitalizada' });
      const [a] = await amb.fx.auditorias('guia', r.id);
      expect(a).toMatchObject({ acao: 'CRIAR', resumo: 'Digitalizou guia de Maria de Teste' });
    }));

  it('exige a permissão guia.cadastrar', () =>
    amb.isolado(async () => {
      const campos = await amb.fx.camposDeGuia();
      await expect(caso.executar(amb.fx.usuario(['fila.ver']), { campos })).rejects.toBeInstanceOf(ErroSemPermissao);
    }));

  it('reaproveita o paciente pelo CPF e não apaga CNS/telefone já gravados', () =>
    amb.isolado(async () => {
      const campos = await amb.fx.camposDeGuia({ cns: cns(), telefone: '3133334444' });
      const r1 = await caso.executar(digitador(), { campos });
      const outro = await amb.fx.procedimento();
      const r2 = await caso.executar(digitador(), {
        campos: { ...campos, nome: 'Maria Corrigida', cns: '', telefone: '', procedimentoId: String(outro.id) },
      });
      const [g1, g2] = [await amb.fx.guia(r1.id), await amb.fx.guia(r2.id)];
      expect(g2.pacienteId).toBe(g1.pacienteId);
      const [p] = await amb.ctx.db.execute<{ nome: string; cns: string; telefone: string }>(
        (await import('drizzle-orm')).sql`SELECT nome, cns, telefone FROM paciente WHERE id = ${g1.pacienteId}`,
      ).then((x) => x.rows);
      expect(p).toEqual({ nome: 'Maria Corrigida', cns: campos.cns, telefone: '3133334444' });
    }));

  describe('paciente identificado pelo CPF OU pelo CNS (Regulação, 16/12/2026)', () => {
    const pacienteDaGuia = async (guiaId: string) => {
      const r = await amb.ctx.db.execute<{ id: string; cpf: string | null; cns: string | null }>(
        sql`SELECT p.id, p.cpf, p.cns FROM paciente p JOIN guia g ON g.paciente_id = p.id WHERE g.id = ${guiaId}`,
      );
      return r.rows[0];
    };

    it('só CPF: grava o paciente sem CNS', () =>
      amb.isolado(async () => {
        const campos = await amb.fx.camposDeGuia();
        const r = await caso.executar(digitador(), { campos });
        expect(await pacienteDaGuia(r.id)).toMatchObject({ cpf: campos.cpf, cns: null });
      }));

    it('só CNS: grava o paciente sem CPF', () =>
      amb.isolado(async () => {
        const campos = await amb.fx.camposDeGuia({ cpf: '', cns: cns() });
        const r = await caso.executar(digitador(), { campos });
        expect(await pacienteDaGuia(r.id)).toMatchObject({ cpf: null, cns: campos.cns });
      }));

    it('os dois: grava CPF e CNS', () =>
      amb.isolado(async () => {
        const campos = await amb.fx.camposDeGuia({ cns: cns() });
        const r = await caso.executar(digitador(), { campos });
        expect(await pacienteDaGuia(r.id)).toMatchObject({ cpf: campos.cpf, cns: campos.cns });
      }));

    it('nenhum dos dois: 400', () =>
      amb.isolado(async () => {
        const p = caso.executar(digitador(), { campos: await amb.fx.camposDeGuia({ cpf: '', cns: '' }) });
        await expect(p).rejects.toBeInstanceOf(ErroValidacao);
        await expect(p).rejects.toThrow('Informe o CPF ou o CNS do paciente');
      }));

    it('CPF inválido não passa só porque o CNS é válido: 400', () =>
      amb.isolado(async () => {
        const p = caso.executar(digitador(), { campos: await amb.fx.camposDeGuia({ cpf: '52998224724', cns: cns() }) });
        await expect(p).rejects.toBeInstanceOf(ErroValidacao);
        await expect(p).rejects.toThrow('CPF inválido');
      }));

    it('paciente achado só pelo CNS ganha o CPF na segunda guia', () =>
      amb.isolado(async () => {
        const campos = await amb.fx.camposDeGuia({ cpf: '', cns: cns(), telefone: '3133334444' });
        const r1 = await caso.executar(digitador(), { campos });
        const outro = await amb.fx.procedimento();
        const novoCpf = cpf();
        const r2 = await caso.executar(digitador(), {
          campos: { ...campos, cpf: novoCpf, nome: 'Maria Corrigida', telefone: '', procedimentoId: String(outro.id) },
        });
        const p1 = await pacienteDaGuia(r1.id);
        expect(await pacienteDaGuia(r2.id)).toEqual({ id: p1.id, cpf: novoCpf, cns: campos.cns });
        const [p] = (await amb.ctx.db.execute<{ nome: string; telefone: string }>(sql`SELECT nome, telefone FROM paciente WHERE id = ${p1.id}`)).rows;
        expect(p).toEqual({ nome: 'Maria Corrigida', telefone: '3133334444' });
      }));

    it('CPF de um paciente e CNS de outro: 409', () =>
      amb.isolado(async () => {
        const doCpf = await amb.fx.camposDeGuia();
        const doCns = await amb.fx.camposDeGuia({ cpf: '', cns: cns() });
        await caso.executar(digitador(), { campos: doCpf });
        await caso.executar(digitador(), { campos: doCns });
        const p = caso.executar(digitador(), { campos: { ...doCpf, cns: doCns.cns } });
        await expect(p).rejects.toBeInstanceOf(ErroConflito);
        await expect(p).rejects.toThrow('CPF e CNS informados pertencem a pacientes diferentes');
      }));

    it('CNS de um paciente que já tem outro CPF: 409', () =>
      amb.isolado(async () => {
        const campos = await amb.fx.camposDeGuia({ cns: cns() });
        await caso.executar(digitador(), { campos });
        const p = caso.executar(digitador(), { campos: { ...campos, cpf: cpf() } });
        await expect(p).rejects.toBeInstanceOf(ErroConflito);
        await expect(p).rejects.toThrow('CNS já cadastrado para outro CPF');
      }));

    it('CNS de paciente com CPF, informado sem CPF: reaproveita o cadastro e mantém o CPF', () =>
      amb.isolado(async () => {
        const campos = await amb.fx.camposDeGuia({ cns: cns() });
        const r1 = await caso.executar(digitador(), { campos });
        const outro = await amb.fx.procedimento();
        const r2 = await caso.executar(digitador(), { campos: { ...campos, cpf: '', procedimentoId: String(outro.id) } });
        expect(await pacienteDaGuia(r2.id)).toEqual(await pacienteDaGuia(r1.id));
        expect((await pacienteDaGuia(r2.id)).cpf).toBe(campos.cpf);
      }));

    it('duplicidade vale para paciente sem CPF: mantém a 1ª data de entrada', () =>
      amb.isolado(async () => {
        const campos = await amb.fx.camposDeGuia({ cpf: '', cns: cns(), dataEntrada: '2025-03-01' });
        const r1 = await caso.executar(digitador(), { campos });
        const r2 = await caso.executar(digitador(), { campos: { ...campos, dataEntrada: '2026-12-14' } });
        expect(r2).toMatchObject({ duplicada: true, dataEntrada: '2025-03-01' });
        expect((await amb.fx.guia(r2.id)).duplicadaDe).toBe(r1.id);
      }));
  });

  it('duplicidade: mesma pessoa e procedimento mantém a 1ª data de entrada e aponta a original', () =>
    amb.isolado(async () => {
      const campos = await amb.fx.camposDeGuia({ dataEntrada: '2025-03-01' });
      const r1 = await caso.executar(digitador(), { campos });
      const r2 = await caso.executar(digitador(), { campos: { ...campos, dataEntrada: '2026-12-14' } });
      expect(r2).toMatchObject({ duplicada: true, dataEntrada: '2025-03-01' });
      expect((await amb.fx.guia(r2.id)).duplicadaDe).toBe(r1.id);
      const [h] = await amb.fx.historico(r2.id);
      expect(h.observacao).toBe('Guia digitalizada (duplicidade: mantida a entrada de 2025-03-01)');
    }));

  it('guia encerrada não conta como duplicidade (só guias abertas)', () =>
    amb.isolado(async () => {
      const campos = await amb.fx.camposDeGuia({ dataEntrada: '2025-03-01' });
      const r1 = await caso.executar(digitador(), { campos });
      await amb.ctx.db.execute((await import('drizzle-orm')).sql`UPDATE guia SET status = 'INDEFERIDO' WHERE id = ${r1.id}`);
      const r2 = await caso.executar(digitador(), { campos: { ...campos, dataEntrada: '2026-12-14' } });
      expect(r2).toMatchObject({ duplicada: false, dataEntrada: '2026-12-14' });
    }));

  it('origem ACERVO quando a entrada é anterior ao corte configurado', () =>
    amb.isolado(async () => {
      await amb.fx.parametro('corte_acervo', '2026-12-01');
      const r = await caso.executar(digitador(), { campos: await amb.fx.camposDeGuia({ dataEntrada: '2026-11-30' }) });
      expect((await amb.fx.guia(r.id)).origem).toBe('ACERVO');
    }));

  it('usa a data de hoje de Brasília vinda do relógio', () =>
    amb.isolado(async () => {
      amb.relogio.hojeIso = '2026-12-20';
      try {
        const r = await caso.executar(digitador(), { campos: await amb.fx.camposDeGuia() });
        expect(r.dataEntrada).toBe('2026-12-20');
        await expect(
          caso.executar(digitador(), { campos: await amb.fx.camposDeGuia({ dataEntrada: '2026-12-21' }) }),
        ).rejects.toThrow('Data de entrada inválida');
      } finally {
        amb.relogio.hojeIso = '2026-12-14';
      }
    }));

  it('CID precisa existir na tabela do SIGTAP', () =>
    amb.isolado(async () => {
      await expect(caso.executar(digitador(), { campos: await amb.fx.camposDeGuia({ cid: 'Z99.9' }) })).rejects.toThrow(
        'CID não encontrado no SIGTAP',
      );
      await amb.fx.cid('H33');
      const r = await caso.executar(digitador(), { campos: await amb.fx.camposDeGuia({ cid: 'h33' }) });
      expect((await amb.fx.guia(r.id)).cid).toBe('H33');
    }));

  it('unidade, procedimento e prestador inexistentes dão erro de validação (não 500)', () =>
    amb.isolado(async () => {
      await expect(caso.executar(digitador(), { campos: await amb.fx.camposDeGuia({ unidadeId: '987654' }) })).rejects.toThrow(
        'Unidade solicitante não encontrada',
      );
      await expect(caso.executar(digitador(), { campos: await amb.fx.camposDeGuia({ procedimentoId: '987654' }) })).rejects.toThrow(
        'Procedimento não está no catálogo',
      );
      await expect(caso.executar(digitador(), { campos: await amb.fx.camposDeGuia({ prestadorId: '987654' }) })).rejects.toThrow(
        'Prestador não encontrado',
      );
    }));

  it('grava anexo e links; recusa tipo de arquivo não permitido', () =>
    amb.isolado(async () => {
      const campos = await amb.fx.camposDeGuia({ links: JSON.stringify([{ url: 'https://lab.exemplo/r/1', descricao: 'Hemograma' }]) });
      const r = await caso.executar(digitador(), { campos, anexo: { mime: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) } });
      const g = await amb.fx.guia(r.id);
      expect(g.anexoUrl).toMatch(/^anexo:[0-9a-f-]{36}\.png$/);
      await expect(
        caso.executar(digitador(), { campos: await amb.fx.camposDeGuia(), anexo: { mime: 'text/html', bytes: new Uint8Array([60]) } }),
      ).rejects.toThrow('Anexo deve ser PNG, JPG, WEBP ou PDF');
    }));

  it('é atômico: link inválido não deixa paciente nem guia gravados', () =>
    amb.isolado(async () => {
      const campos = await amb.fx.camposDeGuia({ links: [{ url: 'http://inseguro' }] });
      await expect(caso.executar(digitador(), { campos })).rejects.toThrow('https://');
      const { sql } = await import('drizzle-orm');
      const r = await amb.ctx.db.execute(sql`SELECT 1 FROM paciente WHERE cpf = ${campos.cpf as string}`);
      expect(r.rows).toHaveLength(0);
    }));
});
