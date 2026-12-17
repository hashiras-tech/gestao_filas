import { UsuarioAutenticado } from '../../domain/usuario-autenticado';

/** O que o JWT de sessão carrega: o usuário (`sub`) e a sessão no servidor (`sid`). */
export interface AcessoDoToken {
  usuarioId: number;
  /** `sid` como veio no token (null se ausente); quem valida o formato é a sessão. */
  sessaoId: string | null;
}

/** Emite e confere a assinatura do token de acesso (JWT). Se a sessão ainda vale, quem decide é o ProvedorDeSessao. */
export abstract class EmissorDeToken {
  abstract emitir(acesso: { usuarioId: number; sessaoId: string }): Promise<string>;
  /** `sub` e `sid` do token, ou null se a assinatura for inválida ou o token estiver expirado. */
  abstract verificar(token: string): Promise<AcessoDoToken | null>;
}

/** Recarrega papel e permissões do banco a cada requisição (revogação imediata). */
export abstract class ProvedorDeSessao {
  /**
   * JWT de sessão: confere a sessão no servidor (encerrada, vencida em 8 h ou parada além do limite de inatividade)
   * e renova a atividade. Lança ErroNaoAutenticado com a mensagem do motivo.
   */
  abstract validar(acesso: AcessoDoToken, ip: string | null): Promise<UsuarioAutenticado>;
  /** Sem sessão (tokens de integração). Lança ErroNaoAutenticado se o usuário não existir ou estiver inativo. */
  abstract carregar(usuarioId: number, ip: string | null): Promise<UsuarioAutenticado>;
}

/**
 * Tokens de integração (longa duração, revogáveis, só consulta) usados por sistemas como o MCP no Open WebUI.
 * O token é opaco (`gf_...`); só o hash fica no banco.
 */
export abstract class VerificadorDeTokenDeIntegracao {
  /** true se o texto tem o formato de token de integração (para a guarda escolher o caminho). */
  abstract reconhece(token: string): boolean;
  /** id do usuário dono, ou null se inválido, expirado ou revogado. */
  abstract verificar(token: string): Promise<number | null>;
  /** Pode fazer esta requisição? (só consultas) */
  abstract permite(metodo: string, caminho: string): boolean;
}
