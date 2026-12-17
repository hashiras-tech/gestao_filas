import { SigtapLocal } from '../../domain/conferencia';
import { ProcedimentoOficial } from '../../domain/procedimento-oficial';
import { TipoDeProcedimento } from '../../domain/procedimento';
import { ResumoDaSincronizacao } from '../../domain/sincronizacao';

export interface FiltroSigtap {
  /** Só dígitos: início do código; senão, parte do nome (sem acento). */
  texto: string;
  grupo: string | null;
  instrumento: string | null;
}

export interface ItemSigtap {
  codigo: string;
  nome: string;
  valor: number;
  valorAmbulatorial: number;
  valorHospitalar: number;
  instrumentos: string[];
  competencia: string | null;
  grupo: string | null;
  subgrupo: string | null;
  noCatalogo: boolean;
}

export interface GrupoSigtap {
  codigo: string;
  nome: string;
}

export interface CidEncontrado {
  codigo: string;
  nome: string;
  compativel: boolean;
}

/** Leituras da tabela SIGTAP/CID (carga mensal). */
export abstract class ConsultasDoSigtap {
  /** Até 100, por nome; sem exames de laboratório. */
  abstract buscar(f: FiltroSigtap): Promise<ItemSigtap[]>;
  abstract grupos(): Promise<GrupoSigtap[]>;
  /** Até 30; com `procedimentoId`, os compatíveis (sigtap_cid) primeiro. */
  abstract cids(texto: string, procedimentoId: number | null): Promise<CidEncontrado[]>;
  abstract local(codigo: string): Promise<SigtapLocal | null>;
}

/** Linha do catálogo do município, no formato que a API devolve. */
export interface ProcedimentoDoCatalogo {
  id: number;
  nome: string;
  tipo: string;
  especialidadeId: number;
  sigtapCodigo: string;
  valor: number;
  valorManual: boolean;
  sigtapSyncEm: Date | null;
  sigtapStatus: string | null;
}

export interface NovoProcedimento {
  nome: string;
  tipo: TipoDeProcedimento;
  especialidadeId: number;
  sigtapCodigo: string;
  valor: number;
}

export interface AlteracaoDoProcedimento {
  nome: string;
  tipo: string;
  especialidadeId: number;
  valor: number;
  valorManual: boolean;
}

export abstract class RepositorioDeProcedimentos {
  /** Procedimento SIGTAP que pode entrar no catálogo (existe e não é de laboratório). */
  abstract sigtapParaCatalogo(codigo: string): Promise<{ codigo: string; nome: string; valor: number } | null>;
  abstract valorOficial(codigo: string): Promise<number | null>;
  abstract especialidadeExiste(id: number): Promise<boolean>;
  abstract inserir(p: NovoProcedimento): Promise<ProcedimentoDoCatalogo>;
  /** Carrega com lock da linha (FOR UPDATE). */
  abstract obterParaAlterar(id: number): Promise<ProcedimentoDoCatalogo | null>;
  abstract alterar(id: number, a: AlteracaoDoProcedimento): Promise<ProcedimentoDoCatalogo>;
  abstract total(): Promise<number>;
}

/** Fila da sincronização com o SIGTAP oficial. */
export abstract class RepositorioDeSincronizacao {
  /** Os conferidos há mais tempo primeiro (nunca conferidos antes de todos). */
  abstract proximos(limite: number): Promise<{ id: number; nome: string; sigtapCodigo: string }[]>;
  /** Copia os dados oficiais para a tabela SIGTAP local. */
  abstract gravarOficial(of: ProcedimentoOficial): Promise<void>;
  abstract marcarConferido(id: number, valor: number, em: Date): Promise<void>;
  abstract marcarNaoEncontrado(id: number, em: Date): Promise<void>;
  abstract gravarResumo(r: ResumoDaSincronizacao): Promise<void>;
  /** `{}` quando nunca rodou. */
  abstract ultimoResumo(): Promise<ResumoDaSincronizacao | Record<string, never>>;
}
