import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroNaoEncontrado, ErroSemPermissao, ErroServicoIndisponivel } from '../../../../shared/domain/erros';
import { ProcedimentoOficial } from '../../domain/procedimento-oficial';
import { SigtapOficial } from '../portas/sigtap-oficial';
import { ConferirSigtap } from './conferir-sigtap';

/** Gateway falso: nunca chamamos o web service do governo nos testes. */
class SigtapOficialFalso extends SigtapOficial {
  respostas = new Map<string, ProcedimentoOficial | Error>();
  chamadas: string[] = [];
  async detalhar(codigo: string) {
    this.chamadas.push(codigo);
    const r = this.respostas.get(codigo);
    if (r instanceof Error) throw r;
    return r ?? null;
  }
}

const oficial = (codigo: string, o: Partial<ProcedimentoOficial> = {}): ProcedimentoOficial => ({
  codigo,
  nome: 'PROCEDIMENTO OFICIAL',
  grupo: { codigo: codigo.slice(0, 2), nome: 'Grupo' },
  subgrupo: { codigo: codigo.slice(0, 4), nome: 'Subgrupo' },
  forma: null,
  competenciaInicial: '200801',
  complexidade: 'MC',
  financiamento: 'MAC',
  instrumentos: ['BPA'],
  valorSH: 0,
  valorSA: 100,
  valorSP: 0,
  valorAmbulatorial: 100,
  valorHospitalar: 0,
  valor: 100,
  cids: [],
  ...o,
});

describe('ConferirSigtap (integração, SIGTAP oficial falso)', () => {
  let amb: AmbienteDeTeste;
  let caso: ConferirSigtap;
  const sigtap = new SigtapOficialFalso();
  beforeAll(async () => {
    amb = await criarAmbiente([{ porta: SigtapOficial, por: sigtap }]);
    caso = amb.get(ConferirSigtap);
  });
  beforeEach(() => {
    sigtap.respostas.clear();
    sigtap.chamadas = [];
  });
  afterAll(() => amb.fechar());

  const leitor = () => amb.fx.usuario(['sigtap.ver']);
  const local = (codigo: string) =>
    amb.fx.sigtap({ codigo, nome: 'PROCEDIMENTO OFICIAL', valor: 100, valorAmbulatorial: 100, valorHospitalar: 0, instrumentos: ['BPA'], competencia: '202612' });

  it('base local igual ao oficial: sem divergências; aceita código formatado', () =>
    amb.isolado(async () => {
      await local('0405990040');
      sigtap.respostas.set('0405990040', oficial('0405990040'));
      const r = await caso.executar(leitor(), '04.05.99.004-0');
      expect(sigtap.chamadas).toEqual(['0405990040']);
      expect(r).toEqual({
        local: {
          codigo: '0405990040',
          nome: 'PROCEDIMENTO OFICIAL',
          valor: 100,
          valorAmbulatorial: 100,
          valorHospitalar: 0,
          instrumentos: ['BPA'],
          competencia: '202612',
        },
        oficial: oficial('0405990040'),
        divergencias: [],
        consultadoEm: '2026-12-14T15:00:00.000Z',
      });
    }));

  it('lista as divergências', () =>
    amb.isolado(async () => {
      await local('0405990041');
      sigtap.respostas.set('0405990041', oficial('0405990041', { nome: 'OUTRO NOME', valorHospitalar: 12, instrumentos: ['AIH', 'BPA'] }));
      const r = await caso.executar(leitor(), '0405990041');
      expect(r.divergencias).toEqual(['nome', 'valor hospitalar', 'instrumentos']);
    }));

  it('só no oficial / só na base local', () =>
    amb.isolado(async () => {
      sigtap.respostas.set('0405990042', oficial('0405990042'));
      expect(await caso.executar(leitor(), '0405990042')).toMatchObject({ local: null, divergencias: ['ausente na base local'] });
      await local('0405990043');
      expect(await caso.executar(leitor(), '0405990043')).toMatchObject({ oficial: null, divergencias: ['não existe mais no SIGTAP'] });
    }));

  it('inexistente nos dois: 404 (código inválido nem chega a consultar o serviço)', () =>
    amb.isolado(async () => {
      await expect(caso.executar(leitor(), '0405990044')).rejects.toThrow(new ErroNaoEncontrado('Procedimento não existe no SIGTAP'));
      await expect(caso.executar(leitor(), '123')).rejects.toThrow('Procedimento não existe no SIGTAP');
      expect(sigtap.chamadas).toEqual(['0405990044']);
    }));

  it('serviço fora do ar: erro de indisponibilidade (502)', () =>
    amb.isolado(async () => {
      await local('0405990045');
      sigtap.respostas.set('0405990045', new ErroServicoIndisponivel('SIGTAP fora do ar: timeout'));
      await expect(caso.executar(leitor(), '0405990045')).rejects.toThrow(new ErroServicoIndisponivel('SIGTAP fora do ar: timeout'));
    }));

  it('exige a permissão sigtap.ver', () =>
    amb.isolado(async () => {
      await expect(caso.executar(amb.fx.usuario(['fila.ver']), '0405990046')).rejects.toBeInstanceOf(ErroSemPermissao);
      expect(sigtap.chamadas).toEqual([]);
    }));
});
