import { Rascunho, StatusRascunho } from '../../domain/rascunho';

export interface RascunhoParaInserir {
  loteId: string | null;
  anexoId: string;
  nomeArquivo: string | null;
  caixa: string | null;
  criadoPor: number;
}

/** Escrita: o agregado é carregado travado (FOR UPDATE) e salvo na mesma transação. */
export abstract class RepositorioDeRascunhos {
  abstract inserir(r: RascunhoParaInserir): Promise<{ id: string; loteId: string | null; status: StatusRascunho }>;
  /** Carrega para alteração, com lock da linha (o extrator e outro digitador esperam). */
  abstract travar(id: string): Promise<Rascunho | null>;
  /** Persiste a mudança pendente do agregado (confirmar, descartar ou reler). */
  abstract salvar(r: Rascunho): Promise<void>;
}

/** Linha da lista de rascunhos (mesmos nomes de campo do Worker). */
export interface ResumoDoRascunho {
  id: string;
  loteId: string | null;
  nomeArquivo: string | null;
  caixa: string | null;
  status: string;
  tentativas: number;
  erro: string | null;
  modelo: string | null;
  criadoEm: Date;
  processadoEm: Date | null;
  guiaId: string | null;
  guiaNumero: string | null;
  /** Nome de quem enviou. */
  criadoPor: string | null;
  /** Nome do paciente lido pela IA (dados.campos.nome.valor). */
  pacienteNome: string | null;
}

export interface DetalheDoRascunho extends ResumoDoRascunho {
  dados: Record<string, unknown> | null;
  anexoId: string;
  mime: string;
  /** Pendentes mais antigos que este (posição na fila de leitura). */
  naFrente: number;
}

export interface FiltroDeRascunhos {
  loteId?: string;
  /** Lista vazia = sem filtro de status. */
  status: StatusRascunho[];
}

export interface EstadoDoExtrator {
  vistoEm: Date | null;
  modelo: string | null;
  online: boolean;
  pendentes: number;
  lendo: number;
  aRevisar: number;
}

/** Leitura (telas de lote, revisão e o indicador do leitor de IA). */
export abstract class ConsultaDeRascunhos {
  /** Ordem de chegada, no máximo 500. */
  abstract listar(f: FiltroDeRascunhos): Promise<ResumoDoRascunho[]>;
  abstract obter(id: string): Promise<DetalheDoRascunho | null>;
  /** Online = batimento mais novo que `onlineSeg` pelo relógio do banco. null se não houver a linha de estado. */
  abstract estadoDoExtrator(onlineSeg: number): Promise<EstadoDoExtrator | null>;
}
