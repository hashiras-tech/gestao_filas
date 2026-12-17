import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { cns, cpf } from '../../../../../test/support/documentos';
import { foto, leitura } from '../../../../../test/support/leitura-ia';
import { LeituraDeFotos } from '../../../../shared/application/portas/captura-e-leitura';
import * as t from '../../../../shared/infrastructure/database/schema';
import { AplicarResultado } from './aplicar-resultado';

/** Normalização contra o banco e auditoria do resultado. */
describe('AplicarResultado (integração)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  const aplicar = async (campos: Record<string, unknown>, usuarioId: number | null = null, modelo?: string) => {
    const id = (await amb.get(LeituraDeFotos).solicitar(await foto(amb), null, usuarioId))!;
    await amb.get(AplicarResultado).executar(id, { status: 'CONCLUIDA', modelo, campos });
    const l = await leitura(amb, id);
    return { id, s: l.sugestao as Record<string, Record<string, unknown>> };
  };

  it('CPF de paciente existente: válido e pacienteExistente {id, nome}', () =>
    amb.isolado(async () => {
      const c = cpf();
      const [p] = await amb.ctx.db.insert(t.paciente).values({ nome: 'Paciente Existente', cpf: c, nascimento: '1960-01-01' }).returning();
      const { s } = await aplicar({ cpf: `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}` });
      expect(s.cpf).toEqual({ valor: c, confianca: null, valido: true });
      expect(s.pacienteExistente).toEqual({ id: p.id, nome: 'Paciente Existente' });
      expect((await aplicar({ cpf: cpf() })).s.pacienteExistente).toBeUndefined();
    }));

  it('paciente sem CPF: pacienteExistente achado pelo CNS', () =>
    amb.isolado(async () => {
      const n = cns();
      const [p] = await amb.ctx.db.insert(t.paciente).values({ nome: 'Paciente Só CNS', cpf: null, cns: n, nascimento: '1960-01-01' }).returning();
      const { s } = await aplicar({ cpf: '', cns: `${n.slice(0, 3)} ${n.slice(3, 7)} ${n.slice(7, 11)} ${n.slice(11)}` });
      expect(s.pacienteExistente).toEqual({ id: p.id, nome: 'Paciente Só CNS' });
      expect((await aplicar({ cns: cns() })).s.pacienteExistente).toBeUndefined();
    }));

  it('CID: existe na tabela cid (devolve o nome)', () =>
    amb.isolado(async () => {
      await amb.fx.cid('H259', 'Catarata senil não especificada');
      expect((await aplicar({ cid: { valor: 'h25.9', confianca: 0.83 } })).s.cid).toEqual({
        valor: 'H259', confianca: 0.83, valido: true, nome: 'Catarata senil não especificada',
      });
      expect((await aplicar({ cid: 'Z99.8' })).s.cid).toMatchObject({ valido: false, motivo: 'CID não encontrado no SIGTAP' });
    }));

  it('procedimento pelo código SIGTAP de 10 dígitos (antes do nome)', () =>
    amb.isolado(async () => {
      const p = await amb.fx.procedimento({ nome: 'Facectomia LIA-TESTE', sigtapCodigo: '0405059999' });
      await amb.fx.procedimento({ nome: 'Catarata LIA-TESTE' });
      const { s } = await aplicar({ codigoSigtap: '04.05.05.999-9', procedimento: 'Catarata LIA-TESTE' });
      expect(s.codigoSigtap).toEqual({ valor: '0405059999', confianca: null, valido: true });
      expect(s.procedimento).toEqual({ valor: 'Facectomia LIA-TESTE', confianca: null, valido: true, id: p.id });
    }));

  it('procedimento pelo nome: sem acento, por trecho, o nome mais curto; % lido não é curinga', () =>
    amb.isolado(async () => {
      const curto = await amb.fx.procedimento({ nome: 'Cirurgia de Catarata ÇLIA' });
      await amb.fx.procedimento({ nome: 'Cirurgia de Catarata ÇLIA bilateral' });
      expect((await aplicar({ procedimento: 'cirurgia de catarata clia' })).s.procedimento).toEqual({
        valor: 'Cirurgia de Catarata ÇLIA', confianca: null, valido: true, id: curto.id,
      });
      expect((await aplicar({ procedimento: 'Pedido: Cirurgia de Catarata ÇLIA olho direito' })).s.procedimento).toMatchObject({ id: curto.id });
      expect((await aplicar({ procedimento: '%' })).s.procedimento).toEqual({
        valor: '%', confianca: null, valido: false, motivo: 'Procedimento fora do catálogo: escolha manualmente',
      });
    }));

  it('procedimento pelo nome oficial do SIGTAP', () =>
    amb.isolado(async () => {
      const sig = await amb.fx.sigtap({ codigo: '0405058888', nome: 'FACOEMULSIFICACAO LIA TESTE COM IMPLANTE' });
      const p = await amb.fx.procedimento({ nome: 'Faco LIA', sigtapCodigo: sig.codigo });
      expect((await aplicar({ procedimento: 'facoemulsificação lia teste' })).s.procedimento).toMatchObject({ valor: 'Faco LIA', valido: true, id: p.id });
    }));

  it('unidade pelo nome, ignorando o prefixo UBS/PSF/ESF/USF/UPA/CS', () =>
    amb.isolado(async () => {
      const u = await amb.fx.unidade({ nome: 'UBS Maria Helena LIA' });
      for (const lido of ['PSF Maria Helena LIA', 'ubs maria helena lia', 'Maria Helena LIA']) {
        expect((await aplicar({ unidadeSolicitante: lido })).s.unidadeSolicitante).toEqual({ valor: 'UBS Maria Helena LIA', confianca: null, valido: true, id: u.id });
      }
      expect((await aplicar({ unidadeSolicitante: 'UBS Inexistente LIA' })).s.unidadeSolicitante).toEqual({
        valor: 'UBS Inexistente LIA', confianca: null, valido: false, motivo: 'Unidade não cadastrada: escolha manualmente',
      });
    }));

  it('datas: futura (pelo relógio) inválida', () =>
    amb.isolado(async () => {
      const { s } = await aplicar({ dataSolicitacao: '15/12/2026', nascimento: '14/03/61' });
      expect(s.dataSolicitacao).toEqual({ valor: '2026-12-15', confianca: null, valido: false });
      expect(s.nascimento).toEqual({ valor: '1961-03-14', confianca: null, valido: true });
    }));

  it('auditoria em nome de "IA local" para quem pediu, sem os campos lidos', () =>
    amb.isolado(async () => {
      const u = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR' });
      const { id } = await aplicar({ pacienteNome: 'Maria Sigilosa', cpf: '52998224725', cid: '' }, u.id, 'qwen:7b');
      const [aud] = await amb.fx.auditorias('extracao', id);
      expect(aud).toMatchObject({
        acao: 'CRIAR', usuarioId: u.id, usuarioNome: 'IA local', ip: null, antes: null, depois: null,
        resumo: `IA leu a guia (2 campos, modelo qwen:7b) para ${u.nome}`,
      });
      expect(JSON.stringify(aud)).not.toContain('Sigilosa');
      const semDono = await aplicar({});
      expect((await amb.fx.auditorias('extracao', semDono.id))[0]).toMatchObject({ usuarioId: 0, resumo: 'IA leu a guia (0 campos) para usuário' });
    }));
});
