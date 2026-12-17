import { Conclusao } from './processar';
import { Catalogo } from './resolver';

/**
 * Tradução entre o resultado do extrator e o contrato HTTP de leitura (docs/ia-contrato.md).
 * O extrator trabalha com os campos do formulário (ids do catálogo); o contrato fala em textos
 * (nome da unidade, nome do procedimento, código SIGTAP), que o backend valida e casa com o cadastro de novo.
 */

export interface CampoContrato { valor: string | null; confianca?: number }
export type ResultadoContrato =
  | { status: 'CONCLUIDA'; modelo: string; campos: Record<string, CampoContrato> }
  | { status: 'ERRO'; modelo: string; erro: string };

export function paraContrato(c: Conclusao, cat: Pick<Catalogo, 'unidades' | 'procedimentos'>): ResultadoContrato {
  if (c.status === 'FALHA' || !c.dados) return { status: 'ERRO', modelo: c.modelo, erro: (c.erro ?? 'A IA não conseguiu ler a imagem').slice(0, 300) };
  const k = c.dados.campos;
  const campos: Record<string, CampoContrato> = {};
  const por = (destino: string, v: { valor: string; confianca: number } | undefined, valor = v?.valor) => {
    if (v && valor) campos[destino] = { valor, confianca: v.confianca };
  };
  por('pacienteNome', k.nome);
  for (const x of ['cpf', 'cns', 'nascimento', 'telefone', 'nomeMae', 'cid', 'dataSolicitacao', 'medico'] as const) por(x, k[x]);

  const uni = cat.unidades.find((u) => k.unidadeId && String(u.id) === k.unidadeId.valor);
  por('unidadeSolicitante', k.unidadeId, uni ? uni.nome : k.unidadeId?.lido);

  const proc = cat.procedimentos.find((p) => k.procedimentoId && String(p.id) === k.procedimentoId.valor);
  por('procedimento', k.procedimentoId, proc ? proc.nome : k.procedimentoId?.lido);
  const sig = c.dados.procedimentoSigtap;
  if (proc) campos.codigoSigtap = { valor: proc.sigtapCodigo, confianca: k.procedimentoId!.confianca };
  else if (sig) campos.codigoSigtap = { valor: sig.codigo, confianca: sig.confianca };
  return { status: 'CONCLUIDA', modelo: c.modelo, campos };
}
