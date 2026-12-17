/** Usuário como a API devolve (nunca inclui senha nem hash). */
export interface UsuarioListado {
  id: number;
  login: string;
  nome: string;
  papel: string | null;
  papelId: number | null;
  papelNome: string | null;
  unidadeId: number | null;
  ativo: boolean;
  ultimoAcesso: Date | null;
}

/** Papel escolhido para o usuário e se ele restringe à unidade (`escopo.unidade`). */
export interface PapelEscolhido {
  id: number;
  codigo: string;
  restritoAUnidade: boolean;
}

export interface DadosGravaveisDoUsuario {
  nome: string;
  papelId: number;
  /** Código do papel, gravado também em `usuario.perfil` (legado). */
  perfil: string;
  unidadeId: number | null;
  ativo: boolean;
}

export abstract class RepositorioDeUsuarios {
  abstract listar(): Promise<UsuarioListado[]>;
  abstract obter(id: number): Promise<UsuarioListado | null>;
  /** Carrega com lock da linha (FOR UPDATE) para alterar. */
  abstract travar(id: number): Promise<UsuarioListado | null>;
  /** Pelo id; se não houver, pelo código (compatibilidade com `perfil`). */
  abstract papelPorIdOuCodigo(id: number | null, codigo: string | null): Promise<PapelEscolhido | null>;
  abstract unidadeExiste(id: number): Promise<boolean>;
  /** Devolve o id, ou null quando o login já existe. */
  abstract inserir(d: DadosGravaveisDoUsuario & { login: string; senhaHash: string }): Promise<number | null>;
  /** `senhaHash` null mantém a senha atual. */
  abstract atualizar(id: number, d: DadosGravaveisDoUsuario & { senhaHash: string | null }): Promise<void>;
}
