import { ProcedimentoOficial } from '../../domain/procedimento-oficial';

/**
 * Gateway do web service oficial do SIGTAP (DATASUS, SOAP).
 * Testes sempre substituem esta porta por um falso: nunca chamar o serviço do governo em teste.
 */
export abstract class SigtapOficial {
  /**
   * Detalha o procedimento na competência vigente. `null` = código inexistente/inválido.
   * Lança ErroServicoIndisponivel quando o serviço está fora do ar ou responde erro técnico.
   */
  abstract detalhar(codigo: string): Promise<ProcedimentoOficial | null>;
}
