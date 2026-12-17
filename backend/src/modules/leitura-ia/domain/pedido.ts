/** Campos que a IA deve tentar ler da guia de encaminhamento (docs/ia-contrato.md). */
export const CAMPOS_GUIA = [
  'pacienteNome', 'cpf', 'cns', 'nascimento', 'nomeMae', 'telefone',
  'unidadeSolicitante', 'procedimento', 'codigoSigtap', 'cid', 'dataSolicitacao', 'medico', 'crm', 'observacoes',
] as const;

export const TIPO_DOCUMENTO = 'GUIA_ENCAMINHAMENTO_SUS';
/** Validade do link assinado da imagem (o AssinadorDeAnexos emite com 1 h). */
export const VALIDADE_DA_IMAGEM_SEG = 3600;

/** Pedido de leitura: igual nos modos push e pull. */
export interface PedidoDeLeitura {
  extracaoId: string;
  tipoDocumento: typeof TIPO_DOCUMENTO;
  imagem: { url: string; mime: string | null; tamanho: number | null; validaPorSegundos: number };
  camposEsperados: readonly string[];
  callback: { url: string; token: string };
}

export interface DadosDoPedido {
  extracaoId: string;
  /** URL pública do sistema, sem barra no fim. */
  urlPublica: string;
  /** Caminho assinado da imagem (`/api/anexos/<exp>.<hmac>/<id>`). */
  caminhoDaImagem: string;
  mime: string | null;
  tamanho: number | null;
  /** Token de retorno em claro (só a IA recebe; o banco guarda o hash). */
  tokenDeRetorno: string;
}

export function montarPedido(d: DadosDoPedido): PedidoDeLeitura {
  const base = d.urlPublica.replace(/\/+$/, '');
  return {
    extracaoId: d.extracaoId,
    tipoDocumento: TIPO_DOCUMENTO,
    imagem: { url: base + d.caminhoDaImagem, mime: d.mime, tamanho: d.tamanho, validaPorSegundos: VALIDADE_DA_IMAGEM_SEG },
    camposEsperados: CAMPOS_GUIA,
    callback: { url: `${base}/api/ia/extracoes/${d.extracaoId}/resultado`, token: d.tokenDeRetorno },
  };
}
