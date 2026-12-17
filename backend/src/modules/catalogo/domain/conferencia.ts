import { ProcedimentoOficial } from './procedimento-oficial';
import { valoresDiferem } from './valor';

/** Procedimento na tabela SIGTAP local (carga mensal). */
export interface SigtapLocal {
  codigo: string;
  nome: string;
  valor: number;
  valorAmbulatorial: number;
  valorHospitalar: number;
  instrumentos: string[] | null;
  competencia: string | null;
}

const mesmosInstrumentos = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join();

/** O que difere entre a base local e o SIGTAP oficial (instrumentos sem considerar a ordem; valores com tolerância). */
export function divergenciasComOficial(local: SigtapLocal | null, oficial: ProcedimentoOficial | null): string[] {
  if (!local || !oficial) return [oficial ? 'ausente na base local' : 'não existe mais no SIGTAP'];
  const d: string[] = [];
  if (oficial.nome !== local.nome) d.push('nome');
  if (valoresDiferem(oficial.valorAmbulatorial, local.valorAmbulatorial)) d.push('valor ambulatorial');
  if (valoresDiferem(oficial.valorHospitalar, local.valorHospitalar)) d.push('valor hospitalar');
  if (!mesmosInstrumentos(oficial.instrumentos, local.instrumentos ?? [])) d.push('instrumentos');
  return d;
}
