import { ErroConflito } from '../../../shared/domain/erros';

/**
 * Captura de foto pelo celular. O computador abre uma captura e mostra um QR code com um link de uso único
 * (token de 256 bits; só o hash SHA-256 fica no banco), validade curta e no máximo N arquivos.
 * O celular envia o arquivo ORIGINAL (sem recompressão) e as fotos entram na guia (existente ou em cadastro).
 */

/** Padrão do parâmetro `captura_validade_min`. */
export const VALIDADE_PADRAO_MIN = 15;

/** Token do QR: 32 bytes em base64url (43 caracteres). Fora do formato nem consulta o banco. */
const FORMATO_DO_TOKEN = /^[A-Za-z0-9_-]{40,60}$/;
export const tokenTemFormato = (token: string): boolean => FORMATO_DO_TOKEN.test(token);

/** Minutos de validade pelo parâmetro (vazio, zero ou inválido = padrão). */
export const validadeEmMinutos = (parametro: string | undefined): number => Number(parametro ?? VALIDADE_PADRAO_MIN) || VALIDADE_PADRAO_MIN;

export const expiraEm = (agora: Date, minutos: number): Date => new Date(agora.getTime() + minutos * 60_000);

/** Caminho da página pública do celular (o front monta `location.origin + caminho` no QR). */
export const caminhoDoCelular = (token: string): string => `/captura/${token}`;

/** Captura vista pelo link do celular. */
export class Captura {
  constructor(
    readonly id: string,
    readonly usuarioId: number,
    readonly usuarioNome: string,
    readonly guiaId: string | null,
    readonly guiaNumero: string | null,
    readonly maxArquivos: number,
    readonly expiraEm: Date,
    readonly encerradaEm: Date | null,
  ) {}

  /** Aceita envio: não expirou e não foi encerrada (no computador, no logout ou ao cadastrar a guia). */
  ativa(agora: Date): boolean {
    return estaAtiva(this.expiraEm, this.encerradaEm, agora);
  }

  restantes(recebidos: number): number {
    return Math.max(0, this.maxArquivos - recebidos);
  }

  /** Regras para receber mais um arquivo. Lança ErroConflito (409). */
  garantirQueAceita(agora: Date, recebidos: number): void {
    if (!this.ativa(agora)) throw new ErroConflito('Este link expirou ou foi encerrado. Gere um novo QR code no computador.');
    if (recebidos >= this.maxArquivos) throw new ErroConflito(`Limite de ${this.maxArquivos} arquivos por captura atingido`);
  }
}

export const estaAtiva = (expira: Date, encerradaEm: Date | null, agora: Date): boolean =>
  encerradaEm === null && expira.getTime() > agora.getTime();

/** Só a leitura de imagem vai para a IA (PDF não). */
export const ehImagem = (mime: string): boolean => mime.startsWith('image/');
