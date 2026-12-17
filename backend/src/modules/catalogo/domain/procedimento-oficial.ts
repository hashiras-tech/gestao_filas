/** Procedimento como o web service oficial do SIGTAP (DATASUS) devolve, na competência vigente. */
export interface ProcedimentoOficial {
  codigo: string;
  nome: string;
  grupo: { codigo: string; nome: string } | null;
  subgrupo: { codigo: string; nome: string } | null;
  forma: { codigo: string; nome: string } | null;
  competenciaInicial: string | null;
  complexidade: string | null;
  financiamento: string | null;
  instrumentos: string[];
  valorSH: number;
  valorSA: number;
  valorSP: number;
  valorAmbulatorial: number;
  valorHospitalar: number;
  /** Valor de referência: ambulatorial (SA) quando houver, senão hospitalar (SH + SP). */
  valor: number;
  /** Primeiros CIDs vinculados (o serviço pagina em no máximo 20 por chamada). */
  cids: { codigo: string; nome: string }[];
}
