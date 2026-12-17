export const MIMES_ACEITOS: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export interface ArquivoEnviado {
  mime: string;
  bytes: Uint8Array;
  nome?: string;
}

export interface AnexoArmazenado {
  mime: string;
  bytes: Uint8Array;
}

export interface OpcoesDeGravacao {
  /** Captura pelo celular que trouxe o arquivo. */
  capturaId?: string | null;
}

/** Padrão do parâmetro `anexo_max_mb` (o parâmetro aceita de 1 a 25). */
export const ANEXO_MAX_MB_PADRAO = 15;

/**
 * Onde ficam fotos/PDFs das guias. Hoje: Postgres, em partes de 256 KB (`anexo_parte`). Na AWS: S3 (mesma porta,
 * outro adaptador). O arquivo é guardado ORIGINAL, sem recompressão. Deve participar da transação corrente
 * quando o adaptador for o banco: o arquivo entra inteiro ou não entra.
 */
export abstract class ArmazenamentoDeAnexos {
  /**
   * Valida tipo (PNG/JPG/WEBP/PDF), arquivo vazio e tamanho (parâmetro `anexo_max_mb`), grava e devolve o id
   * (`<uuid>.<ext>`). Lança ErroValidacao.
   */
  abstract salvar(arquivo: ArquivoEnviado, opcoes?: OpcoesDeGravacao): Promise<string>;
  /** Conteúdo completo (formato antigo numa linha só ou remontado das partes). */
  abstract ler(id: string): Promise<AnexoArmazenado | null>;
}

/**
 * Links temporários para anexos: <img>/<a> não mandam o token Bearer, então a URL carrega uma assinatura com validade.
 */
export abstract class AssinadorDeAnexos {
  abstract assinar(anexoId: string): string;
  /** true se a assinatura confere e não expirou. */
  abstract conferir(assinatura: string, anexoId: string): boolean;
}
