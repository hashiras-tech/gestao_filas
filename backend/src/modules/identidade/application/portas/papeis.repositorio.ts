/** Papel como a API devolve: permissões ordenadas e quantos usuários o usam. */
export interface PapelDetalhado {
  id: number;
  codigo: string;
  nome: string;
  descricao: string | null;
  sistema: boolean;
  permissoes: string[];
  usuarios: number;
}

export interface PermissaoDoCatalogo {
  codigo: string;
  nome: string;
  grupo: string;
  descricao: string | null;
}

/** Catálogo fixo de permissões (tabela `permissao`, migration 004). */
export abstract class CatalogoDePermissoes {
  /** Ordenado por grupo e nome. */
  abstract listar(): Promise<PermissaoDoCatalogo[]>;
  abstract codigos(): Promise<string[]>;
}

export abstract class RepositorioDePapeis {
  /** Papéis do sistema primeiro, depois por nome. */
  abstract listar(): Promise<PapelDetalhado[]>;
  abstract obter(id: number): Promise<PapelDetalhado | null>;
  /** Carrega com lock da linha (FOR UPDATE): impede corrida com alteração, exclusão ou novo usuário no papel. */
  abstract travar(id: number): Promise<PapelDetalhado | null>;
  abstract papelIdDoUsuario(usuarioId: number): Promise<number | null>;
  /** Devolve o id, ou null quando o código já existe. */
  abstract inserir(d: { codigo: string; nome: string; descricao: string | null }): Promise<number | null>;
  abstract atualizar(id: number, d: { nome: string; descricao: string | null }): Promise<void>;
  /** Substitui todas as permissões do papel. */
  abstract definirPermissoes(id: number, permissoes: readonly string[]): Promise<void>;
  abstract excluir(id: number): Promise<void>;
}
