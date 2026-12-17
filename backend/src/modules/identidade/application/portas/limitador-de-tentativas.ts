/** Contador de falhas de login (força bruta). Em memória por pod hoje; no EKS, trocar por Redis/ElastiCache. */
export abstract class LimitadorDeTentativas {
  /** true se a chave estourou o limite dentro da janela. */
  abstract bloqueado(chave: string, limite: number): boolean;
  abstract registrarFalha(chave: string): void;
  abstract limpar(chave: string): void;
}
