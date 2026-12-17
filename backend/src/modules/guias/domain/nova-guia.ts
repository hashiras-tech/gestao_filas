import { ErroConflito, ErroValidacao } from '../../../shared/domain/erros';
import { Cns, codigoCid, Cpf } from '../../../shared/domain/valores/documentos';
import { ehDataIso, inteiro, textoOuNulo } from '../../../shared/domain/valores/texto';

export interface LinkDeExame {
  url: string;
  descricao: string | null;
}

/** Links de exames: só https (evita javascript:, http em claro, etc.). Aceita lista ou JSON (vem de multipart). */
export function validarLinks(v: unknown): LinkDeExame[] {
  let lista: unknown = v;
  if (typeof v === 'string') {
    try {
      lista = v.trim() ? JSON.parse(v) : [];
    } catch {
      throw new ErroValidacao('Links inválidos');
    }
  }
  if (!Array.isArray(lista)) return [];
  return lista.map((l: unknown) => {
    const o = (l ?? {}) as { url?: unknown; descricao?: unknown };
    const url = String(o.url ?? '').trim();
    if (!/^https:\/\/\S+$/i.test(url)) throw new ErroValidacao(`Link deve começar com https://: ${url || '(vazio)'}`);
    return { url, descricao: textoOuNulo(o.descricao) };
  });
}

const OBRIGATORIOS = ['nome', 'nascimento', 'unidadeId', 'procedimentoId', 'dataSolicitacao'] as const;

/**
 * Dados de uma guia nova, validados quanto ao formato (CPF/CNS, obrigatórios, datas, links).
 * O paciente é identificado pelo CPF OU pelo CNS: basta um dos dois (decisão da Regulação de 16/12/2026).
 */
export class SolicitacaoDeGuia {
  private constructor(
    readonly paciente: {
      nome: string;
      cpf: string | null;
      cns: string | null;
      nascimento: string;
      telefone: string | null;
      nomeMae: string | null;
    },
    readonly unidadeId: number,
    readonly procedimentoId: number,
    readonly prestadorId: number | null,
    readonly cid: string | null,
    readonly dataSolicitacao: string,
    readonly dataEntradaInformada: string,
    readonly medico: string | null,
    readonly caixa: string | null,
    readonly links: LinkDeExame[],
  ) {}

  /** `hoje` = data civil em Brasília (vem do Relógio). */
  static criar(b: Record<string, unknown>, hoje: string): SolicitacaoDeGuia {
    const cpf = Cpf.criarOpcional(b.cpf);
    const cns = Cns.criarOpcional(b.cns);
    if (!cpf && !cns) throw new ErroValidacao('Informe o CPF ou o CNS do paciente');
    for (const k of OBRIGATORIOS) {
      if (!String(b[k] ?? '').trim()) throw new ErroValidacao(`Campo obrigatório: ${k}`);
    }
    const nascimento = String(b.nascimento).trim();
    if (!ehDataIso(nascimento) || nascimento > hoje) throw new ErroValidacao('Data de nascimento inválida');
    const dataSolicitacao = String(b.dataSolicitacao).trim();
    if (!ehDataIso(dataSolicitacao)) throw new ErroValidacao('Data da solicitação inválida');
    const unidadeId = inteiro(b.unidadeId);
    const procedimentoId = inteiro(b.procedimentoId);
    if (!unidadeId || unidadeId < 1) throw new ErroValidacao('Unidade inválida');
    if (!procedimentoId || procedimentoId < 1) throw new ErroValidacao('Procedimento inválido');
    const entrada = String(b.dataEntrada ?? '').trim() || hoje;
    if (!ehDataIso(entrada) || entrada > hoje) throw new ErroValidacao('Data de entrada inválida');
    const cid = textoOuNulo(b.cid) ? codigoCid(b.cid) : null;
    return new SolicitacaoDeGuia(
      {
        nome: String(b.nome).trim(),
        cpf: cpf?.valor ?? null,
        cns: cns?.valor ?? null,
        nascimento,
        telefone: textoOuNulo(b.telefone),
        nomeMae: textoOuNulo(b.nomeMae),
      },
      unidadeId,
      procedimentoId,
      inteiro(b.prestadorId) ?? null,
      cid || null,
      dataSolicitacao,
      entrada,
      textoOuNulo(b.medico),
      textoOuNulo(b.caixa)?.slice(0, 30) ?? null,
      validarLinks(b.links),
    );
  }
}

/** Paciente já cadastrado, achado pelo CPF ou pelo CNS da guia. */
export interface PacienteCadastrado {
  id: string;
  cpf: string | null;
  cns: string | null;
}

/**
 * Qual paciente do cadastro recebe a guia (null = paciente novo).
 * CPF e CNS precisam apontar para a mesma pessoa; um CNS já ligado a outro CPF não é reaproveitado.
 */
export function pacienteDaGuia(
  cpfInformado: string | null,
  porCpf: PacienteCadastrado | null,
  porCns: PacienteCadastrado | null,
): string | null {
  if (porCpf && porCns && porCpf.id !== porCns.id) {
    throw new ErroConflito('CPF e CNS informados pertencem a pacientes diferentes');
  }
  if (cpfInformado && porCns?.cpf && porCns.cpf !== cpfInformado) throw new ErroConflito('CNS já cadastrado para outro CPF');
  return (porCpf ?? porCns)?.id ?? null;
}

/**
 * Duplicidade: se o paciente já está na fila deste procedimento, vale a data da PRIMEIRA entrada
 * (não perde o lugar por ter uma guia nova). Decisão da reunião de 28/11/2026.
 */
export function dataDeEntradaNaFila(informada: string, entradaDaGuiaAberta: string | null): string {
  return entradaDaGuiaAberta && entradaDaGuiaAberta < informada ? entradaDaGuiaAberta : informada;
}

/** Guia com entrada anterior ao corte é do acervo (papel digitalizado); depois, digital. */
export function origemDaGuia(dataEntrada: string, corteAcervo: string): 'ACERVO' | 'DIGITAL' {
  return dataEntrada < corteAcervo ? 'ACERVO' : 'DIGITAL';
}

export const CORTE_ACERVO_PADRAO = '2026-12-01';
