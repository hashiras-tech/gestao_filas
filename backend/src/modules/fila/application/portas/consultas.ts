import { LinhaDoRelatorio } from '../../domain/csv';
import { FiltrosDaFila } from '../../domain/filtros-da-fila';
import { PaginacaoDaFila } from '../../domain/paginacao';
import { ContagemPorProcedimento, IndicadoresDaFila } from '../../domain/painel';

/** Resumo de uma guia na fila (nomes de campo = contrato JSON do Worker). */
export interface ResumoDaGuia extends LinhaDoRelatorio {
  id: string;
  pacienteId: string;
  nascimento: string;
  tipo: string;
  duplicada: boolean;
  /** Dias desde a mudança de situação. */
  diasSituacao: number;
  /** Tamanho da fila do procedimento (null quando a guia já saiu da fila). */
  totalFila: number | null;
}

export interface EventoDoHistorico {
  tipo: string;
  status: string;
  prioridade: number | null;
  data: Date;
  usuario: string;
  observacao: string | null;
  justificativa: string | null;
}

export interface LinkDaGuia {
  id: string;
  url: string;
  descricao: string | null;
  criadoEm: Date;
}

/** Imagem da guia (várias por guia). `url` assinada (1 h) é preenchida pelo caso de uso. */
export interface ImagemDaGuia {
  id: string;
  anexoId: string;
  descricao: string | null;
  /** UPLOAD (computador) ou CELULAR (captura por QR). */
  origem: string;
  usuario: string | null;
  criadoEm: Date;
  mime: string;
  tamanho: number | null;
  nome: string | null;
  url?: string;
}

export interface DetalheDaGuia extends ResumoDaGuia {
  medico: string | null;
  /** Como gravado: "anexo:<id>" para arquivo guardado pelo sistema (o caso de uso troca pela URL assinada). */
  anexoUrl: string | null;
  duplicadaDe: string | null;
  dataSolicitacao: string;
  especialidade: string;
  cidNome: string | null;
  reguladoEm: Date | null;
  prestadorId: number | null;
  historico: EventoDoHistorico[];
  links: LinkDaGuia[];
  /** Todas as imagens (upload e celular), na ordem de inclusão. */
  anexos: ImagemDaGuia[];
}

export interface DadosDoPaciente {
  id: string;
  nome: string;
  cpf: string | null;
  cns: string | null;
  nascimento: string;
  telefone: string | null;
  nomeMae: string | null;
}

/** "Hoje" (AAAA-MM-DD, America/Sao_Paulo) vem do Relógio: espera, idade e série mensal são calculadas a partir dele. */
export type Hoje = string;

/** Leitura da fila: posição calculada por procedimento (risco, depois 1ª entrada). Sempre aplica os filtros recebidos. */
export abstract class ConsultaDaFila {
  abstract listar(f: FiltrosDaFila, p: PaginacaoDaFila, hoje: Hoje): Promise<{ itens: ResumoDaGuia[]; total: number }>;
  /** Guias do paciente dentro dos filtros (escopo): abertas primeiro, entrada mais recente antes. */
  abstract doPaciente(pacienteId: string, f: FiltrosDaFila, hoje: Hoje): Promise<ResumoDaGuia[]>;
  /** null se não existir ou estiver fora dos filtros (escopo). */
  abstract detalhe(guiaId: string, f: FiltrosDaFila, hoje: Hoje): Promise<DetalheDaGuia | null>;
}

export abstract class ConsultaDePacientes {
  abstract porId(id: string): Promise<DadosDoPaciente | null>;
  abstract porDocumento(campo: 'cpf' | 'cns', valor: string): Promise<DadosDoPaciente | null>;
}

export interface MesDaSerie {
  mes: string;
  entradas: number;
  saidas: number;
}

export interface DadosDoPainel {
  indicadores: IndicadoresDaFila;
  porProcedimento: ContagemPorProcedimento[];
  porTipo: { tipo: string; qtd: number }[];
  porStatus: { status: string; qtd: number }[];
  porRegiao: { regiao: string; qtd: number }[];
  topCid: { codigo: string; nome: string | null; qtd: number }[];
  serie: MesDaSerie[];
}

/** Agregações do painel. `abertas` = filtros + só guias na fila; a série mensal usa `filtros` (entradas e saídas). */
export abstract class ConsultaDoPainel {
  abstract consolidar(filtros: FiltrosDaFila, abertas: FiltrosDaFila, hoje: Hoje): Promise<DadosDoPainel>;
}
