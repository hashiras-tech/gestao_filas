import { ErroConflito, ErroValidacao } from '../../../shared/domain/erros';
import { inteiro, textoOuNulo } from '../../../shared/domain/valores/texto';

/** Política de senha: mínimo de caracteres (o hash é bcrypt, feito pela porta HasherDeSenha). */
export const SENHA_MINIMA = 8;
const LOGIN = /^[a-z0-9._-]{3,40}$/;

/** Login de usuário novo: minúsculas, sem espaços nas pontas, 3 a 40 de [a-z0-9._-]. O login não muda depois. */
export function loginDeNovoUsuario(v: unknown): string {
  const login = String(v ?? '').trim().toLowerCase();
  if (!LOGIN.test(login)) throw new ErroValidacao('Login inválido (3 a 40 caracteres: letras, números, ponto, hífen)');
  return login;
}

export interface EntradaFichaDeUsuario {
  nome?: unknown;
  unidadeId?: unknown;
  senha?: unknown;
  ativo?: unknown;
}

/** Dados editáveis do usuário, já validados. `senha` null = manter a atual (só na edição). */
export class FichaDeUsuario {
  private constructor(
    readonly nome: string,
    readonly unidadeId: number | null,
    readonly senha: string | null,
    readonly ativo: boolean,
  ) {}

  static criar(e: EntradaFichaDeUsuario, o: { restritoAUnidade: boolean; criando: boolean }): FichaDeUsuario {
    const nome = textoOuNulo(e.nome);
    if (!nome) throw new ErroValidacao('Nome obrigatório');
    const unidadeId = inteiro(e.unidadeId) || null;
    if (o.restritoAUnidade && !unidadeId) throw new ErroValidacao('Esse papel é restrito à unidade: informe a unidade do usuário');
    const senha = String(e.senha ?? '');
    if ((o.criando || senha) && senha.length < SENHA_MINIMA) throw new ErroValidacao(`Senha com no mínimo ${SENHA_MINIMA} caracteres`);
    const ativo = e.ativo === undefined ? true : Boolean(e.ativo);
    return new FichaDeUsuario(nome, unidadeId, senha || null, ativo);
  }
}

/** Ninguém se tranca fora: o próprio usuário não pode se desativar nem trocar o próprio papel. */
export function exigirQueNaoSeBloqueie(o: { proprio: boolean; ativo: boolean; papelAtualId: number | null; papelNovoId: number }): void {
  if (o.proprio && (!o.ativo || o.papelAtualId !== o.papelNovoId)) {
    throw new ErroConflito('Você não pode desativar nem trocar o próprio papel');
  }
}
