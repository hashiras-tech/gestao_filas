import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { CatalogoDeFerramentas } from '../src/application/ferramentas';
import { ErroDaApi } from '../src/application/portas/api-do-sistema';
import { criarApp } from '../src/infrastructure/servidor';
import { ApiFalsa, sessao } from './api-falsa';

/** Protocolo MCP de ponta a ponta com o cliente oficial; o backend é a ApiFalsa escolhida pelo token. */
describe('servidor MCP (cliente oficial)', () => {
  let http: Server;
  let url: URL;
  const apis: Record<string, ApiFalsa> = {
    regulador: new ApiFalsa(sessao('painel.ver'), { cid: [{ codigo: 'H33' }], dashboard: { total: 6, cirurgias: 5 } }),
    semMcp: new ApiFalsa({ ...sessao(), permissoes: ['fila.ver'] }),
  };
  beforeAll(async () => {
    const app = criarApp(new CatalogoDeFerramentas('SEM_PII'), (token) => {
      const a = apis[token];
      if (a) return a;
      const invalido = new ApiFalsa(sessao());
      invalido.sessao = async () => { throw new ErroDaApi(401, 'Sessão expirada ou inválida'); };
      return invalido;
    });
    http = app.listen(0, '127.0.0.1');
    await new Promise((r) => http.once('listening', r));
    url = new URL(`http://127.0.0.1:${(http.address() as AddressInfo).port}/mcp`);
  });
  afterAll(() => new Promise((r) => http.close(r)));

  const conectar = async (token?: string) => {
    const c = new Client({ name: 'teste', version: '1' });
    await c.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: token ? { Authorization: `Bearer ${token}` } : {} } }));
    return c;
  };

  it('lista ferramentas do usuário (só leitura) e executa uma', async () => {
    const c = await conectar('regulador');
    try {
      const { tools } = await c.listTools();
      expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(['buscar_cid', 'resumo_da_fila']));
      expect(tools.map((t) => t.name)).not.toContain('listar_fila');
      expect(tools.every((t) => t.annotations?.readOnlyHint)).toBe(true);
      const r = await c.callTool({ name: 'resumo_da_fila', arguments: {} });
      expect(JSON.parse((r.content as { text: string }[])[0].text)).toEqual({ total: 6, cirurgias: 5 });
      expect(apis.regulador.usos.at(-1)).toMatchObject({ ferramenta: 'resumo_da_fila', cliente: expect.any(String) });
      const erro = await c.callTool({ name: 'validar_documento', arguments: { tipo: 'rg', numero: '1' } });
      expect(erro.isError).toBe(true);
    } finally {
      await c.close();
    }
  });

  const post = (token?: string) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });

  it('sem mcp.usar: 403 (o cliente recebe a mensagem)', async () => {
    expect((await post('semMcp')).status).toBe(403);
    await expect(conectar('semMcp')).rejects.toThrow('Sem permissão para usar o assistente de IA (mcp.usar)');
  });

  it('sem token ou token inválido: 401 com WWW-Authenticate', async () => {
    const r = await post();
    expect([r.status, r.headers.get('www-authenticate')]).toEqual([401, 'Bearer']);
    const inv = await post('lixo');
    expect([inv.status, inv.headers.get('www-authenticate')]).toEqual([401, 'Bearer error="invalid_token"']);
    await expect(conectar()).rejects.toThrow('Não autenticado');
  });

  it('GET /mcp: 405; /saude responde com o perfil', async () => {
    expect((await fetch(url)).status).toBe(405);
    expect(await (await fetch(new URL('/saude', url))).json()).toEqual({ ok: true, perfil: 'SEM_PII' });
  });
});
