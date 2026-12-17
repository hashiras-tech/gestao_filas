/** Hash de senha (bcrypt). Porta para não acoplar o caso de uso à biblioteca nem ao banco. */
export abstract class HasherDeSenha {
  abstract gerar(senha: string): Promise<string>;
  abstract conferir(senha: string, hash: string): Promise<boolean>;
}
