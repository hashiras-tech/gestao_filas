import { ValoresDoOrcamento } from '../../domain/orcamento';

/** Grava parâmetros já existentes (a lista de chaves vem das migrations; a gerência só altera valores). */
export abstract class GravadorDeParametros {
  abstract atualizar(chave: string, valor: string): Promise<void>;
}

export interface ContagensDeAlerta {
  /** Em análise há mais de N dias (desde a última mudança de situação). */
  analise: number;
  /** Devolvidas (pendência) há mais de N dias. */
  pendencias: number;
  emAnalise: number;
  devolvidas: number;
}

export interface ReguladorInativo {
  id: number;
  nome: string;
  ultimoAcesso: Date | null;
}

export abstract class ConsultaDeAlertas {
  /** `agora` vem do Relógio (testes controlam o tempo). */
  abstract contagens(agora: Date, diasAnalise: number, diasPendencia: number): Promise<ContagensDeAlerta>;
  /** Usuários ativos cujo papel tem `guia.regular` e que não acessam há mais de N dias (ou nunca); quem nunca acessou primeiro. */
  abstract reguladoresInativos(agora: Date, dias: number): Promise<ReguladorInativo[]>;
}

export interface Orcamento extends ValoresDoOrcamento {
  id: number;
}

export interface LinhaFinanceira {
  procedimentoId: number;
  procedimento: string;
  sigtapCodigo: string;
  /** Guias abertas do procedimento. */
  pacientes: number;
  valor: number;
  /** pacientes × valor. */
  demanda: number;
}

export abstract class RepositorioFinanceiro {
  abstract orcamento(opcoes?: { travar?: boolean }): Promise<Orcamento | null>;
  /** Grava o orçamento municipal (linha única, id 1). */
  abstract salvarOrcamento(v: ValoresDoOrcamento): Promise<Orcamento>;
  /** Demanda reprimida por procedimento do catálogo (guias abertas × valor), da maior fila para a menor. */
  abstract demandaPorProcedimento(): Promise<LinhaFinanceira[]>;
}
