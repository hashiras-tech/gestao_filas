/** Sessão do usuário (GET /auth/eu do backend). */
export interface Sessao {
  nome: string;
  papel: string;
  permissoes: string[];
  unidadeId: number | null;
}

export interface UsoDeFerramenta {
  ferramenta: string;
  argumentos: string[];
  perfil: string;
  dadosPessoais: boolean;
  sucesso: boolean;
  cliente: string | null;
}

/**
 * Porta para o backend (dono das regras). Uma instância por requisição, já com o token do usuário:
 * o MCP nunca tem credencial própria e nunca enxerga mais do que o usuário enxerga.
 */
export interface ApiDoSistema {
  sessao(): Promise<Sessao>;
  /** GET em /api/<caminho> com query; devolve o JSON. */
  consultar<T = unknown>(caminho: string, query?: Record<string, unknown>): Promise<T>;
  registrarUso(uso: UsoDeFerramenta): Promise<void>;
}

export type FabricaDeApi = (token: string, cliente: string | null) => ApiDoSistema;

/** Erro devolvido pelo backend: status HTTP + mensagem (já em português, segura para mostrar). */
export class ErroDaApi extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ErroDaApi';
  }
}
