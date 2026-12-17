import { LeituraIaResumo } from '../../../../shared/application/portas/captura-e-leitura';
import { SituacaoDaLeitura } from '../../domain/leitura';
import { EncontradosNoCadastro, Encontrado, Sugestao } from '../../domain/normalizacao';

export interface NovaLeitura {
  anexoId: string;
  capturaId: string | null;
  usuarioId: number | null;
  criadaEm: Date;
}

/** Linha travada para mudar de estado. */
export interface LeituraTravada extends SituacaoDaLeitura {
  id: string;
  anexoId: string;
  callbackHash: string | null;
}

/** Tabela `extracao`. Os métodos `travar*` usam FOR UPDATE: chame dentro da UnidadeDeTrabalho. */
export abstract class RepositorioDeLeituras {
  abstract criar(l: NovaLeitura): Promise<string>;
  abstract travar(id: string): Promise<LeituraTravada | null>;
  /** A PENDENTE mais antiga, pulando as travadas por outro processo (FOR UPDATE SKIP LOCKED). */
  abstract travarProximaPendente(): Promise<LeituraTravada | null>;
  /** ENVIADAS antes de `limite` (sem retorno), travadas. */
  abstract travarEnviadasAntesDe(limite: Date): Promise<LeituraTravada[]>;
  /** Ids das PENDENTES criadas antes de `limite`, das mais antigas. */
  abstract pendentesCriadasAntesDe(limite: Date, quantas: number): Promise<string[]>;
  /** Grava a nova situação; `enviadaEm` quando a transição foi para ENVIADA. */
  abstract mudarSituacao(id: string, s: SituacaoDaLeitura, enviadaEm?: Date): Promise<void>;
  abstract gravarHashDoRetorno(id: string, hash: string): Promise<void>;
  abstract concluir(id: string, r: { campos: Record<string, unknown>; sugestao: Sugestao; modelo: string | null; em: Date }): Promise<void>;
  abstract registrarErro(id: string, r: { erro: string; modelo: string | null; em: Date }): Promise<void>;
  /** Quem pediu a leitura (para a auditoria). */
  abstract dono(id: string): Promise<{ usuarioId: number | null; nome: string | null }>;
  abstract dadosDoAnexo(anexoId: string): Promise<{ mime: string; tamanho: number | null } | null>;
  /** Anexo de uma captura do próprio usuário (botão "Ler com IA"). */
  abstract anexoDeCapturaDoUsuario(anexoId: string, usuarioId: number): Promise<{ capturaId: string } | null>;
  /** Última leitura de cada anexo. */
  abstract ultimasPorAnexo(anexoIds: string[]): Promise<(LeituraIaResumo & { anexoId: string })[]>;
}

/** Cruzamento do que a IA leu com o cadastro. */
export abstract class CadastrosParaConferencia {
  abstract pacientePorCpf(cpf: string): Promise<Encontrado<string> | null>;
  /** Paciente sem CPF legível: procurado pelo CNS (o paciente é identificado pelo CPF OU pelo CNS). */
  abstract pacientePorCns(cns: string): Promise<Encontrado<string> | null>;
  abstract cid(codigo: string): Promise<EncontradosNoCadastro['cid']>;
  /** `procedimento.sigtap_codigo` exato. */
  abstract procedimentoPorCodigo(codigo: string): Promise<Encontrado<number> | null>;
  /** Nome do procedimento do município ou do SIGTAP, sem acento, por trecho (o mais curto que casar). */
  abstract procedimentoPorNome(nome: string): Promise<Encontrado<number> | null>;
  abstract unidadePorNome(nome: string): Promise<Encontrado<number> | null>;
}
