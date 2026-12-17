import { PedidoDeLeitura } from '../../domain/pedido';

/** Resposta do push: 200 com o resultado (síncrono) ou "aguarde o callback" (202, ou 200 sem resultado). */
export type RespostaDaIa = { tipo: 'RESULTADO'; corpo: unknown } | { tipo: 'AGUARDAR' };

/** Servidor de IA local no modo push (POST <IA_URL>). */
export abstract class ServidorDeIa {
  /** false sem IA_URL: a IA só busca por pull e o push não faz nada. */
  abstract readonly configurado: boolean;
  /** Lança Error em qualquer falha (HTTP fora do contrato, timeout, rede); a mensagem vai para `extracao.erro`. */
  abstract enviar(pedido: PedidoDeLeitura): Promise<RespostaDaIa>;
}

/** Segredos da integração com a IA. Comparações em tempo constante. */
export abstract class CredenciaisDaIa {
  /** URL pública do sistema (PUBLIC_URL ou http://localhost:PORT), base dos links da imagem e do retorno. */
  abstract readonly urlPublica: string;
  /** Confere o IA_TOKEN (modo pull). Sem IA_TOKEN configurado: sempre false. */
  abstract tokenDaIaConfere(recebido: string | null): boolean;
  /** Token de retorno novo para um pedido; só o hash vai para o banco. */
  abstract novoTokenDeRetorno(): { token: string; hash: string };
  abstract tokenDeRetornoConfere(recebido: string | null, hash: string | null): boolean;
}
