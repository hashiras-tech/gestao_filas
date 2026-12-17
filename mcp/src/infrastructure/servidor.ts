import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express, { Express, NextFunction, Request, Response } from 'express';
import { CatalogoDeFerramentas, ErroDeFerramenta } from '../application/ferramentas';
import { ApiDoSistema, ErroDaApi, FabricaDeApi, Sessao } from '../application/portas/api-do-sistema';
import { PERMISSAO_MCP } from '../domain/politica';

const texto = (v: unknown) => ({ content: [{ type: 'text' as const, text: typeof v === 'string' ? v : JSON.stringify(v, null, 1) }] });
const erroJsonRpc = (res: Response, status: number, message: string) =>
  res.status(status).json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null });

function montarServidorMcp(catalogo: CatalogoDeFerramentas, api: ApiDoSistema, sessao: Sessao, cliente: string | null): McpServer {
  const s = new McpServer(
    { name: 'gestao-fila-sus', version: '1.0.0' },
    {
      instructions:
        'Ferramentas do sistema de gestão de fila e regulação do SUS (Ribeirão das Neves). Todas são somente leitura e ' +
        'respeitam as permissões do usuário. Prioridade 1 (Vermelho) é o maior risco. Não peça nem repita CPF/CNS de pacientes.',
    },
  );
  for (const f of catalogo.disponiveis(sessao)) {
    s.registerTool(
      f.nome,
      { title: f.titulo, description: f.descricao, inputSchema: f.entrada, annotations: { readOnlyHint: true, openWorldHint: false } },
      async (args: unknown) => {
        try {
          return texto(await catalogo.chamar(api, sessao, f.nome, args, cliente));
        } catch (e) {
          if (e instanceof ErroDeFerramenta || e instanceof ErroDaApi) return { ...texto(e.message), isError: true };
          console.error(`[mcp] ferramenta ${f.nome}:`, (e as Error)?.stack ?? e);
          return { ...texto('Erro interno'), isError: true };
        }
      },
    );
  }
  return s;
}

/**
 * Microsserviço MCP (Streamable HTTP, sem sessão): POST /mcp com o Bearer do usuário do sistema.
 * A cada requisição: confere a sessão no backend, exige `mcp.usar` e monta o servidor só com as ferramentas permitidas.
 */
export function criarApp(catalogo: CatalogoDeFerramentas, fabrica: FabricaDeApi): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.get('/saude', (_req, res) => {
    res.json({ ok: true, perfil: catalogo.perfil });
  });

  app.post('/mcp', async (req: Request, res: Response, next: NextFunction) => {
    try {
      const [tipo, token] = (req.get('authorization') ?? '').split(' ');
      if (tipo !== 'Bearer' || !token) {
        res.set('WWW-Authenticate', 'Bearer');
        return erroJsonRpc(res, 401, 'Não autenticado');
      }
      const cliente = req.get('user-agent')?.slice(0, 80) ?? null;
      const api = fabrica(token, cliente);
      let sessao: Sessao;
      try {
        sessao = await api.sessao();
      } catch (e) {
        const status = e instanceof ErroDaApi ? e.status : 502;
        if (status === 401) res.set('WWW-Authenticate', 'Bearer error="invalid_token"');
        return erroJsonRpc(res, status === 401 ? 401 : 502, e instanceof ErroDaApi ? e.message : 'Sistema indisponível');
      }
      if (!sessao.permissoes.includes(PERMISSAO_MCP)) return erroJsonRpc(res, 403, 'Sem permissão para usar o assistente de IA (mcp.usar)');

      const servidor = montarServidorMcp(catalogo, api, sessao, cliente);
      const transporte = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on('close', () => {
        void transporte.close();
        void servidor.close();
      });
      await servidor.connect(transporte);
      await transporte.handleRequest(req, res, req.body);
    } catch (e) {
      next(e);
    }
  });

  // Sem sessão: não há stream GET nem DELETE.
  app.all('/mcp', (_req, res) => {
    res.set('Allow', 'POST');
    erroJsonRpc(res, 405, 'Método não permitido: use POST');
  });

  app.use((e: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[mcp] erro:', (e as Error)?.stack ?? e);
    if (!res.headersSent) erroJsonRpc(res, 500, 'Erro interno');
  });
  return app;
}
