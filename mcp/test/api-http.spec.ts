import { createServer, IncomingMessage, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { ErroDaApi } from '../src/application/portas/api-do-sistema';
import { fabricaHttp } from '../src/infrastructure/api-http';

/** Adaptador HTTP contra um servidor HTTP real (fake do backend). */
describe('fabricaHttp', () => {
  let srv: Server;
  let base: string;
  const recebidos: { metodo?: string; url?: string; auth?: string; corpo?: string }[] = [];
  beforeAll(async () => {
    srv = createServer((req: IncomingMessage, res) => {
      let corpo = '';
      req.on('data', (c) => (corpo += c));
      req.on('end', () => {
        recebidos.push({ metodo: req.method, url: req.url, auth: req.headers.authorization, corpo });
        res.setHeader('content-type', 'application/json');
        if (req.url?.startsWith('/api/guias/x')) return res.writeHead(404).end(JSON.stringify({ statusCode: 404, message: 'Guia não encontrada' }));
        if (req.url === '/api/auditoria/ferramentas-ia') return res.writeHead(201).end('{"ok":true}');
        res.end(JSON.stringify({ ok: true }));
      });
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}/api/`;
  });
  afterAll(() => new Promise((r) => srv.close(r)));

  it('repassa o Bearer do usuário e monta a query sem valores vazios', async () => {
    const api = fabricaHttp(base, 2000)('tok-123', 'cliente-x');
    await api.consultar('sigtap', { q: 'catarata', grupo: undefined, instrumento: '' });
    expect(recebidos.at(-1)).toMatchObject({ metodo: 'GET', url: '/api/sigtap?q=catarata', auth: 'Bearer tok-123' });
  });

  it('erro do backend vira ErroDaApi com status e mensagem', async () => {
    const api = fabricaHttp(base, 2000)('t', null);
    await expect(api.consultar('guias/x')).rejects.toEqual(new ErroDaApi(404, 'Guia não encontrada'));
  });

  it('registrarUso faz POST JSON na auditoria', async () => {
    await fabricaHttp(base, 2000)('t', null).registrarUso({ ferramenta: 'buscar_cid', argumentos: ['texto'], perfil: 'SEM_PII', dadosPessoais: false, sucesso: true, cliente: null });
    expect(recebidos.at(-1)).toMatchObject({ metodo: 'POST', url: '/api/auditoria/ferramentas-ia' });
    expect(JSON.parse(recebidos.at(-1)!.corpo!)).toMatchObject({ ferramenta: 'buscar_cid' });
  });

  it('backend fora do ar: 502 genérico (sem vazar endereço interno)', async () => {
    const api = fabricaHttp('http://127.0.0.1:1/api', 500)('t', null);
    await expect(api.consultar('meta')).rejects.toEqual(new ErroDaApi(502, 'Sistema de gestão da fila indisponível'));
  });
});
