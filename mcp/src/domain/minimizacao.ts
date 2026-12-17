/**
 * Minimização (LGPD art. 6º, III): o agente recebe só o necessário para responder sobre a fila.
 * Nunca saem CPF, CNS, telefone, nome da mãe nem o link do anexo (a imagem da guia).
 */
const NOME_PRIORIDADE = ['Sem classificação', 'Vermelho', 'Amarelo', 'Verde', 'Azul'];
const prioridade = (p: unknown) => (typeof p === 'number' && NOME_PRIORIDADE[p] ? NOME_PRIORIDADE[p] : 'Sem classificação');

export interface GuiaParaAgente {
  id: string;
  numero: string;
  paciente: string;
  procedimento: string;
  status: string;
  prioridade: string;
  posicaoNaFila: number | null;
  totalNaFila: number | null;
  dataEntrada: string;
  diasDeEspera: number;
  unidade: string;
}

export function guiaParaAgente(g: Record<string, unknown>): GuiaParaAgente {
  return {
    id: String(g.id),
    numero: String(g.numero),
    paciente: String(g.pacienteNome ?? ''),
    procedimento: String(g.procedimento ?? ''),
    status: String(g.status),
    prioridade: prioridade(g.prioridade),
    posicaoNaFila: (g.posicao as number | null) ?? null,
    totalNaFila: (g.totalFila as number | null) ?? null,
    dataEntrada: String(g.dataEntrada),
    diasDeEspera: Number(g.dias ?? 0),
    unidade: String(g.unidade ?? ''),
  };
}

export function detalheParaAgente(g: Record<string, unknown>) {
  const historico = Array.isArray(g.historico) ? (g.historico as Record<string, unknown>[]) : [];
  const links = Array.isArray(g.links) ? (g.links as Record<string, unknown>[]) : [];
  return {
    ...guiaParaAgente(g),
    cid: g.cid ?? null,
    especialidade: g.especialidade ?? null,
    regulador: g.regulador ?? null,
    origem: g.origem ?? null,
    duplicada: !!g.duplicada,
    historico: historico.map((h) => ({
      data: h.data,
      tipo: h.tipo,
      status: h.status,
      prioridade: h.prioridade === null || h.prioridade === undefined ? null : prioridade(h.prioridade),
      usuario: h.usuario,
      observacao: h.observacao ?? null,
      justificativa: h.justificativa ?? null,
    })),
    exames: links.map((l) => l.descricao ?? 'link de exame'),
  };
}
