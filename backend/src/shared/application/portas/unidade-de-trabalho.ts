/**
 * Porta de transação. Tudo que os repositórios fizerem dentro de `executar` é atômico; chamadas aninhadas
 * viram savepoints (um caso de uso pode chamar outro sem quebrar a atomicidade).
 */
export abstract class UnidadeDeTrabalho {
  abstract executar<T>(fn: () => Promise<T>): Promise<T>;
}
