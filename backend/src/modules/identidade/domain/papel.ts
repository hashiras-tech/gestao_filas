import { ErroConflito, ErroValidacao } from '../../../shared/domain/erros';
import { textoOuNulo } from '../../../shared/domain/valores/texto';

const TAMANHO_DO_CODIGO = 30;

/** Código do papel a partir de um texto: sem acentos, maiúsculas, o que não for letra/número vira "_", até 30 caracteres. */
export function codigoDoPapel(base: string): string {
  const codigo = base
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .slice(0, TAMANHO_DO_CODIGO);
  if (!codigo) throw new ErroValidacao('Código inválido');
  return codigo;
}

export interface EntradaFichaDePapel {
  nome?: unknown;
  descricao?: unknown;
  codigo?: unknown;
  permissoes?: unknown;
}

/** Dados do papel, validados. O código só é usado na criação (depois não muda). */
export class FichaDePapel {
  private constructor(
    readonly nome: string,
    readonly descricao: string | null,
    readonly codigo: string,
    readonly permissoes: string[],
  ) {}

  static criar(e: EntradaFichaDePapel): FichaDePapel {
    const nome = textoOuNulo(e.nome);
    if (!nome) throw new ErroValidacao('Nome obrigatório');
    const permissoes = Array.isArray(e.permissoes) ? [...new Set(e.permissoes.map(String))] : [];
    return new FichaDePapel(nome, textoOuNulo(e.descricao), codigoDoPapel(textoOuNulo(e.codigo) ?? nome), permissoes);
  }

  /** Toda permissão do papel precisa existir no catálogo (`permissao`). */
  exigirPermissoesExistentes(catalogo: Iterable<string>): void {
    const validas = new Set(catalogo);
    const invalida = this.permissoes.find((p) => !validas.has(p));
    if (invalida) throw new ErroValidacao(`Permissão inexistente: ${invalida}`);
  }
}

/** Proteção contra ficar sem administrador: o papel do próprio usuário não pode perder `papel.gerenciar`. */
export function exigirQueNaoPercaAGestao(ehOProprioPapel: boolean, permissoes: readonly string[]): void {
  if (ehOProprioPapel && !permissoes.includes('papel.gerenciar')) {
    throw new ErroConflito('Seu próprio papel não pode perder a permissão de gerenciar papéis');
  }
}

/** Papéis do sistema e papéis com usuários não são excluídos. */
export function exigirQuePossaExcluir(p: { sistema: boolean; usuarios: number }): void {
  if (p.sistema) throw new ErroConflito('Papéis padrão do sistema não podem ser excluídos');
  if (p.usuarios > 0) throw new ErroConflito(`Papel em uso por ${p.usuarios} usuário(s): troque o papel deles antes`);
}
