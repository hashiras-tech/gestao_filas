import { ApiDoSistema, ErroDaApi, FabricaDeApi, Sessao, UsoDeFerramenta } from '../application/portas/api-do-sistema';

/**
 * Adaptador HTTP da porta ApiDoSistema: repassa o token do usuário ao backend.
 * Erros do backend ({ statusCode, message }) viram ErroDaApi; rede/timeout vira 502 sem detalhes internos.
 */
export function fabricaHttp(baseUrl: string, timeoutMs: number): FabricaDeApi {
  const base = baseUrl.replace(/\/+$/, '');
  return (token: string, cliente: string | null): ApiDoSistema => {
    const pedir = async <T>(metodo: 'GET' | 'POST', caminho: string, query?: Record<string, unknown>, corpo?: unknown): Promise<T> => {
      const url = new URL(`${base}/${caminho.replace(/^\/+/, '')}`);
      for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
      let r: Response;
      try {
        r = await fetch(url, {
          method: metodo,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            ...(corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
            'User-Agent': `gestao-fila-mcp${cliente ? ` (${cliente.slice(0, 80)})` : ''}`,
          },
          body: corpo === undefined ? undefined : JSON.stringify(corpo),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        throw new ErroDaApi(502, 'Sistema de gestão da fila indisponível');
      }
      const texto = await r.text();
      const json = texto ? (JSON.parse(texto) as unknown) : null;
      if (!r.ok) {
        const msg = (json as { message?: unknown } | null)?.message;
        throw new ErroDaApi(r.status, typeof msg === 'string' ? msg : `Erro ${r.status}`);
      }
      return json as T;
    };
    return {
      sessao: () => pedir<Sessao>('GET', 'auth/eu'),
      consultar: (caminho, query) => pedir('GET', caminho, query),
      registrarUso: async (uso: UsoDeFerramenta) => {
        await pedir('POST', 'auditoria/ferramentas-ia', undefined, uso);
      },
    };
  };
}
