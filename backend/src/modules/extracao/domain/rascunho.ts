import { ErroConflito, ErroNaoEncontrado } from '../../../shared/domain/erros';
import { ehUuid, textoOuNulo } from '../../../shared/domain/valores/texto';

/**
 * Rascunho = guia fotografada/escaneada aguardando leitura pela IA (extrator na DGX) e revisão humana.
 * A guia só entra na fila quando um digitador confere e confirma; o extrator nunca cria guia.
 */
export const STATUS_RASCUNHO = ['PENDENTE', 'PROCESSANDO', 'EXTRAIDO', 'FALHA', 'CONFIRMADO', 'DESCARTADO'] as const;
export type StatusRascunho = (typeof STATUS_RASCUNHO)[number];

/** Ainda não resolvidos por um humano (aparecem na fila de leitura/revisão). */
export const STATUS_EM_ABERTO: readonly StatusRascunho[] = ['PENDENTE', 'PROCESSANDO', 'EXTRAIDO', 'FALHA'];

/**
 * Transições permitidas.
 *  - extrator: PENDENTE -> PROCESSANDO -> EXTRAIDO | FALHA (funções SQL extrator_*);
 *  - digitador: confirma ou descarta qualquer rascunho em aberto (pode digitar sem esperar a IA);
 *    pede nova leitura (-> PENDENTE) só do que já foi lido ou falhou.
 *  - CONFIRMADO e DESCARTADO são finais.
 */
const TRANSICOES: Readonly<Record<StatusRascunho, readonly StatusRascunho[]>> = {
  PENDENTE: ['PROCESSANDO', 'CONFIRMADO', 'DESCARTADO'],
  PROCESSANDO: ['EXTRAIDO', 'FALHA', 'CONFIRMADO', 'DESCARTADO'],
  EXTRAIDO: ['PENDENTE', 'CONFIRMADO', 'DESCARTADO'],
  FALHA: ['PENDENTE', 'CONFIRMADO', 'DESCARTADO'],
  CONFIRMADO: [],
  DESCARTADO: [],
};

export const podeTransitar = (de: StatusRascunho, para: StatusRascunho): boolean => TRANSICOES[de].includes(para);

/** O que a operação mudou: o repositório persiste conforme o tipo. */
export type MudancaDoRascunho =
  | { tipo: 'CONFIRMAR'; guiaId: string; confirmadoPor: number; dadosConfirmados: Record<string, string> }
  | { tipo: 'DESCARTAR'; motivo: string | null }
  | { tipo: 'RELER' };

const MOTIVO_MAX = 300;

/** Agregado Rascunho. Métodos lançam erro antes de mudar qualquer coisa. */
export class Rascunho {
  private _mudanca: MudancaDoRascunho | null = null;

  constructor(
    readonly id: string,
    private _status: StatusRascunho,
    readonly anexoId: string,
    readonly caixa: string | null,
    readonly nomeArquivo: string | null,
  ) {}

  get status() {
    return this._status;
  }
  get mudanca(): MudancaDoRascunho | null {
    return this._mudanca;
  }

  /** Checa antes de cadastrar a guia (o cadastro e a confirmação vão na mesma transação). */
  garantirConfirmavel(): void {
    if (!podeTransitar(this._status, 'CONFIRMADO')) throw new ErroConflito(`Rascunho já ${this._status.toLowerCase()}`);
  }

  /** Revisão humana concluída: a guia `guiaId` foi cadastrada a partir deste rascunho. */
  confirmar(guiaId: string, confirmadoPor: number, camposRevisados: Record<string, unknown> = {}): void {
    this.garantirConfirmavel();
    this._status = 'CONFIRMADO';
    this._mudanca = { tipo: 'CONFIRMAR', guiaId, confirmadoPor, dadosConfirmados: rotuloDeTreino(camposRevisados) };
  }

  /** Ex.: foto repetida, documento que não é guia. O arquivo fica guardado para auditoria. */
  descartar(motivo: unknown): void {
    if (!podeTransitar(this._status, 'DESCARTADO')) throw new ErroConflito('Rascunho não está mais em aberto');
    this._status = 'DESCARTADO';
    this._mudanca = { tipo: 'DESCARTAR', motivo: textoOuNulo(motivo)?.slice(0, MOTIVO_MAX) ?? null };
  }

  /** Nova leitura pela IA (ex.: trocou o modelo, ou a leitura falhou por instabilidade). */
  reprocessar(): void {
    if (!podeTransitar(this._status, 'PENDENTE')) throw new ErroConflito('Só dá para reler guias já lidas ou com falha');
    this._status = 'PENDENTE';
    this._mudanca = { tipo: 'RELER' };
  }
}

/** Metadados de um arquivo enviado para leitura (o binário é validado na aplicação). */
export interface DadosDoEnvio {
  loteId: string | null;
  caixa: string | null;
  nomeArquivo: string | null;
}

export const DadosDoEnvio = {
  /** Caixa até 30 e nome até 200 caracteres (cortados, como no sistema anterior); lote precisa ser uuid. */
  criar(b: { loteId?: unknown; caixa?: unknown; nomeArquivo?: unknown }): DadosDoEnvio {
    return {
      loteId: loteDoFiltro(b.loteId) ?? null,
      caixa: textoOuNulo(b.caixa)?.slice(0, 30) ?? null,
      nomeArquivo: textoOuNulo(b.nomeArquivo)?.slice(0, 200) ?? null,
    };
  },
};

/** Lote opcional: ausente -> undefined; presente e não uuid -> 404 'Lote inválido' (mesmo código do Worker). */
export function loteDoFiltro(v: unknown): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (!ehUuid(v)) throw new ErroNaoEncontrado('Lote inválido');
  return v;
}

/** `?status=EXTRAIDO,FALHA` -> lista só com status conhecidos. */
export const statusDoFiltro = (v: unknown): StatusRascunho[] =>
  String(v ?? '')
    .split(',')
    .filter((s): s is StatusRascunho => (STATUS_RASCUNHO as readonly string[]).includes(s));

/** Id de rascunho na rota: não uuid vira 404 (não chega ao banco). */
export function idDoRascunho(v: unknown): string {
  if (!ehUuid(v)) throw new ErroNaoEncontrado('Rascunho não encontrado');
  return v;
}

/** Campos da guia que formam o rótulo de treino do leitor de IA (o que o humano confirmou). */
export const CAMPOS_DO_ROTULO = [
  'nome', 'cpf', 'cns', 'nascimento', 'telefone', 'nomeMae', 'unidadeId', 'procedimentoId', 'prestadorId',
  'cid', 'dataSolicitacao', 'dataEntrada', 'medico', 'caixa',
] as const;

/**
 * Valores finais revisados pelo digitador, só dos campos conhecidos e como texto aparado.
 * Junto com `dados` (o que a IA leu) formam o par para medir acerto por campo e para o fine-tuning (docs/ia-mcp-e-fine-tuning.md).
 */
export function rotuloDeTreino(campos: Record<string, unknown>): Record<string, string> {
  const r: Record<string, string> = {};
  for (const k of CAMPOS_DO_ROTULO) {
    const v = campos[k];
    if (v === null || v === undefined || typeof v === 'object') continue;
    const t = String(v).trim().slice(0, 300);
    if (t) r[k] = t;
  }
  return r;
}
