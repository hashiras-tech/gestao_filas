import { ArquivoEnviado } from '../../src/shared/application/portas/anexos';
import { LeituraDeFotos, LeituraIaResumo } from '../../src/shared/application/portas/captura-e-leitura';

/**
 * Arquivos de teste com os bytes iniciais reais de cada formato: o tipo é detectado pelo conteúdo
 * (shared/domain/valores/arquivo.ts), não pelo MIME que o navegador declara.
 */
export const BYTES = {
  jpeg: () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]),
  png: () => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]),
  pdf: () => Buffer.from('%PDF-1.4\n%%EOF\n'),
};

export const foto = (nome = 'foto.jpg'): ArquivoEnviado => ({ mime: 'image/jpeg', bytes: new Uint8Array(BYTES.jpeg()), nome });
export const png = (nome = 'foto.png'): ArquivoEnviado => ({ mime: 'image/png', bytes: new Uint8Array(BYTES.png()), nome });
export const pdf = (nome = 'guia.pdf'): ArquivoEnviado => ({ mime: 'application/pdf', bytes: new Uint8Array(BYTES.pdf()), nome });

/** Token do QR a partir do caminho devolvido ao abrir a captura (`/captura/<token>`). */
export const tokenDo = (caminho: string) => caminho.split('/').pop() as string;

/** LeituraDeFotos falsa: registra pedidos e despachos; a situação de cada anexo é configurável. */
export class LeituraDeFotosFalsa extends LeituraDeFotos {
  solicitados: { anexoId: string; capturaId: string | null; usuarioId: number | null }[] = [];
  despachados: string[] = [];
  situacoes = new Map<string, LeituraIaResumo>();
  /** false = leitura desligada (parâmetro `ia_leitura_ativa`): solicitar devolve null. */
  ativa = true;

  limpar() {
    this.solicitados = [];
    this.despachados = [];
    this.situacoes.clear();
    this.ativa = true;
  }

  async solicitar(anexoId: string, capturaId: string | null, usuarioId: number | null): Promise<string | null> {
    if (!this.ativa) return null;
    this.solicitados.push({ anexoId, capturaId, usuarioId });
    return `leitura-${anexoId}`;
  }

  despacharEmSegundoPlano(extracaoId: string): void {
    this.despachados.push(extracaoId);
  }

  async situacaoPorAnexo(anexoIds: string[]): Promise<Map<string, LeituraIaResumo>> {
    return new Map(anexoIds.filter((id) => this.situacoes.has(id)).map((id) => [id, this.situacoes.get(id)!]));
  }
}
