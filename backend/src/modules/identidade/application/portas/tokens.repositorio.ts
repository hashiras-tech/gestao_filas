export interface TokenGravado {
  id: string;
  usuarioId: number;
  nome: string;
  prefixo: string;
  criadoEm: Date;
  expiraEm: Date;
  ultimoUsoEm: Date | null;
  revogadoEm: Date | null;
}

/** Tokens de integração: só hash e metadados (o segredo é mostrado uma única vez, na criação). */
export abstract class RepositorioDeTokens {
  abstract inserir(t: { usuarioId: number; nome: string; prefixo: string; hash: string; expiraEm: Date; criadoPor: number }): Promise<TokenGravado>;
  abstract listar(usuarioId: number): Promise<TokenGravado[]>;
  abstract obter(id: string): Promise<TokenGravado | null>;
  abstract revogar(id: string): Promise<void>;
  /** Dono de um token válido (não revogado, não expirado, usuário ativo) pelo hash; marca o último uso. */
  abstract donoValido(hash: string, agora: Date): Promise<number | null>;
  abstract usuarioAtivo(id: number): Promise<{ id: number; nome: string } | null>;
}

/** Gera o segredo e calcula o hash (adaptador com crypto do Node). */
export abstract class GeradorDeSegredo {
  abstract novo(): { token: string; prefixo: string; hash: string };
  abstract hash(token: string): string;
}
