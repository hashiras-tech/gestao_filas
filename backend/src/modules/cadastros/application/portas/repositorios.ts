import { DadosDeEspecialidade, DadosDePrestador, DadosDeRegiao, DadosDeUnidade } from '../../domain/cadastros';

export interface Unidade {
  id: number;
  nome: string;
  tipo: string;
  regiaoId: number | null;
}

export interface Regiao {
  id: number;
  nome: string;
}

export interface Prestador {
  id: number;
  nome: string;
  razaoSocial: string | null;
  cnpj: string | null;
  servicos: string | null;
}

export interface Especialidade {
  id: number;
  nome: string;
}

/** Operações de um cadastro simples (linhas no formato devolvido ao front e gravado na auditoria). */
export abstract class RepositorioDeCadastro<T extends { id: number; nome: string }, D> {
  /** Lê para alterar ou excluir, travando a linha (FOR UPDATE). */
  abstract obterParaAlterar(id: number): Promise<T | null>;
  abstract inserir(dados: D): Promise<T>;
  abstract atualizar(id: number, dados: D): Promise<T>;
  /**
   * Exclui. Devolve `false` (sem abortar a transação corrente) quando outros registros dependem dele
   * (chave estrangeira).
   */
  abstract excluir(id: number): Promise<boolean>;
}

export abstract class RepositorioDeUnidades extends RepositorioDeCadastro<Unidade, DadosDeUnidade> {
  abstract regiaoExiste(id: number): Promise<boolean>;
}

export abstract class RepositorioDeRegioes extends RepositorioDeCadastro<Regiao, DadosDeRegiao> {}

export abstract class RepositorioDePrestadores extends RepositorioDeCadastro<Prestador, DadosDePrestador> {}

export abstract class RepositorioDeEspecialidades extends RepositorioDeCadastro<Especialidade, DadosDeEspecialidade> {
  /** Outra especialidade com o mesmo nome, sem diferenciar maiúsculas/minúsculas. */
  abstract mesmoNome(nome: string, excetoId: number | null): Promise<Especialidade | null>;
}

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

export interface DadosDeReferencia {
  unidades: Unidade[];
  especialidades: Especialidade[];
  procedimentos: ProcedimentoDoCatalogo[];
  regioes: Regiao[];
  prestadores: Prestador[];
}

/** Listas que o front carrega ao abrir (selects de cadastro, filtros e catálogo). */
export abstract class ConsultaDeReferencias {
  abstract listar(): Promise<DadosDeReferencia>;
}
