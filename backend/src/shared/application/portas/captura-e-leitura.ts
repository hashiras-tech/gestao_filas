import { UsuarioAutenticado } from '../../domain/usuario-autenticado';

/**
 * Fotos enviadas pelo celular (módulo `captura`). Porta usada por outros contextos:
 * - `guias`/`extracao`: ao cadastrar a guia, as fotos de uma captura em andamento entram na guia nova;
 * - `identidade`: logout e queda por inatividade encerram os QR codes abertos do usuário.
 */
export abstract class FotosDaCaptura {
  /**
   * Liga à guia nova as fotos de uma captura do próprio usuário que ainda não tem guia, e encerra a captura.
   * Roda na transação corrente. Devolve quantas fotos entraram. Lança ErroNaoEncontrado ('Captura não encontrada').
   */
  abstract vincularAGuia(usuario: UsuarioAutenticado, capturaId: string, guiaId: string): Promise<number>;
  /** Encerra todas as capturas abertas do usuário (os links do QR deixam de valer na hora). */
  abstract encerrarDoUsuario(usuarioId: number): Promise<void>;
}

export type StatusDaLeituraIa = 'PENDENTE' | 'ENVIADA' | 'CONCLUIDA' | 'ERRO';

/** Situação da leitura de uma foto pela IA, para o front acompanhar e preencher o formulário. */
export interface LeituraIaResumo {
  id: string;
  status: StatusDaLeituraIa;
  /** Campos validados/normalizados (só quando CONCLUIDA). Formato em docs/ia-contrato.md. */
  sugestao: Record<string, unknown> | null;
  erro: string | null;
  modelo: string | null;
}

/**
 * Leitura de foto pelo servidor de IA local via contrato HTTP push/pull (módulo `leitura-ia`, docs/ia-contrato.md).
 * Usada pelo módulo `captura` quando chega uma foto do celular para uma guia em cadastro.
 */
export abstract class LeituraDeFotos {
  /** Cria a leitura PENDENTE do anexo na transação corrente. null se a leitura estiver desligada (parâmetro `ia_leitura_ativa`). */
  abstract solicitar(anexoId: string, capturaId: string | null, usuarioId: number | null): Promise<string | null>;
  /** Modo push: envia à IA sem segurar a resposta HTTP (chamar depois do commit). Sem IA_URL, não faz nada. */
  abstract despacharEmSegundoPlano(extracaoId: string): void;
  /** Última leitura de cada anexo. */
  abstract situacaoPorAnexo(anexoIds: string[]): Promise<Map<string, LeituraIaResumo>>;
}
