/** Parâmetros do sistema (tabela `parametro`) lidos pelas regras. */
export abstract class LeitorDeParametros {
  abstract todos(): Promise<Record<string, string>>;
}
