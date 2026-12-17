export interface CredencialDeUsuario {
  id: number;
  nome: string;
  senhaHash: string;
  ativo: boolean;
}

/** Acesso aos dados de autenticação do usuário. */
export abstract class RepositorioDeCredenciais {
  abstract porLogin(login: string): Promise<CredencialDeUsuario | null>;
  abstract registrarAcesso(usuarioId: number): Promise<void>;
}
