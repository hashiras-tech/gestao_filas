import { ErroValidacao } from '../../../shared/domain/erros';
import { inteiro, textoOuNulo } from '../../../shared/domain/valores/texto';

/** Prefixo que identifica um token de integração (o resto é segredo aleatório). Distingue de um JWT de sessão. */
export const PREFIXO_TOKEN_INTEGRACAO = 'gf_';
export const ehTokenDeIntegracao = (t: string) => t.startsWith(PREFIXO_TOKEN_INTEGRACAO);

export const VALIDADE_PADRAO_DIAS = 90;
export const VALIDADE_MAXIMA_DIAS = 365;

/** Pedido de criação já validado: nome para reconhecer depois e validade limitada (nada de token eterno). */
export class PedidoDeToken {
  private constructor(
    readonly nome: string,
    readonly validadeDias: number,
  ) {}

  static criar(e: { nome?: unknown; validadeDias?: unknown }): PedidoDeToken {
    const nome = textoOuNulo(e.nome)?.slice(0, 80);
    if (!nome) throw new ErroValidacao('Dê um nome ao token (ex.: "Open WebUI da DGX")');
    const dias = e.validadeDias === undefined || e.validadeDias === null || e.validadeDias === '' ? VALIDADE_PADRAO_DIAS : inteiro(e.validadeDias);
    if (!dias || dias < 1 || dias > VALIDADE_MAXIMA_DIAS) throw new ErroValidacao(`Validade deve ser de 1 a ${VALIDADE_MAXIMA_DIAS} dias`);
    return new PedidoDeToken(nome, dias);
  }

  expiraEm(agora: Date): Date {
    return new Date(agora.getTime() + this.validadeDias * 86_400_000);
  }
}

/**
 * O que um token de integração pode fazer na API: só consultas (GET) e registrar o uso de ferramentas de IA.
 * Um token vazado não serve para cadastrar, regular nem alterar nada.
 */
export function integracaoPode(metodo: string, caminho: string): boolean {
  const m = metodo.toUpperCase();
  if (m === 'GET' || m === 'HEAD') return true;
  return m === 'POST' && caminho.split('?')[0].replace(/\/+$/, '') === '/api/auditoria/ferramentas-ia';
}
