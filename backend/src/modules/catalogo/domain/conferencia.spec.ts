import { divergenciasComOficial, SigtapLocal } from './conferencia';
import { ProcedimentoOficial } from './procedimento-oficial';

const local = (o: Partial<SigtapLocal> = {}): SigtapLocal => ({
  codigo: '0405030169',
  nome: 'FACECTOMIA',
  valor: 100,
  valorAmbulatorial: 100,
  valorHospitalar: 0,
  instrumentos: ['BPA', 'APAC'],
  competencia: '202612',
  ...o,
});

const oficial = (o: Partial<ProcedimentoOficial> = {}): ProcedimentoOficial => ({
  codigo: '0405030169',
  nome: 'FACECTOMIA',
  grupo: null,
  subgrupo: null,
  forma: null,
  competenciaInicial: null,
  complexidade: null,
  financiamento: null,
  instrumentos: ['APAC', 'BPA'],
  valorSH: 0,
  valorSA: 100,
  valorSP: 0,
  valorAmbulatorial: 100,
  valorHospitalar: 0,
  valor: 100,
  cids: [],
  ...o,
});

describe('divergenciasComOficial', () => {
  it('iguais (instrumentos em outra ordem e diferença < 0,005): sem divergência', () => {
    expect(divergenciasComOficial(local(), oficial({ valorAmbulatorial: 100.004 }))).toEqual([]);
  });

  it('aponta nome, valores e instrumentos divergentes, nesta ordem', () => {
    const d = divergenciasComOficial(
      local(),
      oficial({ nome: 'FACECTOMIA C/ LIO', valorAmbulatorial: 120, valorHospitalar: 50, instrumentos: ['AIH'] }),
    );
    expect(d).toEqual(['nome', 'valor ambulatorial', 'valor hospitalar', 'instrumentos']);
  });

  it('instrumentos ausentes na base local contam como lista vazia', () => {
    expect(divergenciasComOficial(local({ instrumentos: null }), oficial({ instrumentos: [] }))).toEqual([]);
  });

  it('só no oficial: ausente na base local', () => {
    expect(divergenciasComOficial(null, oficial())).toEqual(['ausente na base local']);
  });

  it('só na base local: não existe mais no SIGTAP', () => {
    expect(divergenciasComOficial(local(), null)).toEqual(['não existe mais no SIGTAP']);
  });
});
