/** Tempo do sistema. Abstraído para os testes controlarem "hoje" (regras dependem de datas). */
export abstract class Relogio {
  abstract agora(): Date;
  /** Data civil de hoje em America/Sao_Paulo, AAAA-MM-DD (o servidor roda em UTC). */
  abstract hoje(): string;
}
