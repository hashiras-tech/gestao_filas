import { createServer, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';
import { Configuracao } from '../../../../shared/infrastructure/config/configuracao';
import { montarPedido } from '../../domain/pedido';
import { ServidorDeIaHttp } from './servidor-de-ia.http';

/** Adaptador push contra um servidor HTTP de verdade (local, do próprio teste). */
describe('ServidorDeIaHttp', () => {
  let servidor: Server;
  let url: string;
  let responder: (req: IncomingMessage, corpo: string, res: ServerResponse) => void;
  const recebidos: { metodo?: string; auth?: string; tipo?: string; corpo: unknown }[] = [];

  beforeAll(async () => {
    servidor = createServer((req, res) => {
      let corpo = '';
      req.on('data', (p: Buffer) => (corpo += p.toString()));
      req.on('end', () => {
        recebidos.push({ metodo: req.method, auth: req.headers.authorization, tipo: req.headers['content-type'], corpo: JSON.parse(corpo) });
        responder(req, corpo, res);
      });
    });
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/ler`;
  });
  afterAll(() => new Promise<void>((ok) => servidor.close(() => ok())));
  beforeEach(() => (recebidos.length = 0));

  const ia = (v: Partial<Configuracao['v']> = {}) =>
    new ServidorDeIaHttp({ v: { IA_URL: url, IA_TOKEN: 'token-da-ia-de-teste-123', ...v } } as Configuracao);
  const pedido = montarPedido({ extracaoId: 'e1', urlPublica: 'http://s', caminhoDaImagem: '/api/anexos/x/a.jpg', mime: 'image/jpeg', tamanho: 1, tokenDeRetorno: 'tk' });
  const json = (status: number, corpo: unknown) => (_: IncomingMessage, __: string, res: ServerResponse) =>
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(corpo));

  it('configurado só com IA_URL', () => {
    expect(ia().configurado).toBe(true);
    expect(ia({ IA_URL: undefined }).configurado).toBe(false);
  });

  it('POST JSON com o pedido e Authorization: Bearer IA_TOKEN; 200 com campos = resultado síncrono', async () => {
    const resultado = { status: 'CONCLUIDA', campos: { cpf: { valor: '1' } } };
    responder = json(200, resultado);
    await expect(ia().enviar(pedido)).resolves.toEqual({ tipo: 'RESULTADO', corpo: resultado });
    expect(recebidos).toEqual([{ metodo: 'POST', auth: 'Bearer token-da-ia-de-teste-123', tipo: 'application/json', corpo: pedido }]);
  });

  it('200 com status ERRO também é resultado síncrono', async () => {
    responder = json(200, { status: 'ERRO', erro: 'Imagem desfocada' });
    await expect(ia().enviar(pedido)).resolves.toEqual({ tipo: 'RESULTADO', corpo: { status: 'ERRO', erro: 'Imagem desfocada' } });
  });

  it('202 ou 200 sem resultado: aguardar o callback', async () => {
    responder = json(202, { aceito: true });
    await expect(ia().enviar(pedido)).resolves.toEqual({ tipo: 'AGUARDAR' });
    responder = json(200, { aceito: true });
    await expect(ia().enviar(pedido)).resolves.toEqual({ tipo: 'AGUARDAR' });
    responder = (_, __, res) => res.writeHead(200).end();
    await expect(ia().enviar(pedido)).resolves.toEqual({ tipo: 'AGUARDAR' });
  });

  it('qualquer outro código é falha', async () => {
    for (const status of [201, 204, 401, 500]) {
      responder = (_, __, res) => res.writeHead(status).end();
      await expect(ia().enviar(pedido)).rejects.toThrow(`IA respondeu HTTP ${status}`);
    }
  });

  it('redirecionamento não é seguido (o IA_TOKEN não vai para outro host)', async () => {
    responder = (_, __, res) => res.writeHead(307, { Location: 'http://127.0.0.1:1/' }).end();
    await expect(ia().enviar(pedido)).rejects.toThrow('IA inacessível');
    expect(recebidos).toHaveLength(1);
  });

  it('JSON inválido e resposta grande demais são falha', async () => {
    responder = (_, __, res) => res.writeHead(200).end('{nao é json');
    await expect(ia().enviar(pedido)).rejects.toThrow('IA respondeu JSON inválido');
    responder = (_, __, res) => res.writeHead(200).end(JSON.stringify({ campos: { x: 'y'.repeat(300 * 1024) } }));
    await expect(ia().enviar(pedido)).rejects.toThrow('Resposta da IA grande demais');
  });

  it('timeout (25 s em produção) é falha com mensagem curta', async () => {
    responder = (_, __, res) => setTimeout(() => res.writeHead(202).end(), 1000);
    const lento = ia();
    lento.timeoutMs = 100;
    await expect(lento.enviar(pedido)).rejects.toThrow('IA não respondeu em 0 s');
    expect(new ServidorDeIaHttp({ v: {} } as Configuracao).timeoutMs).toBe(25_000);
  });

  it('IA fora do ar é falha', async () => {
    await expect(ia({ IA_URL: 'http://127.0.0.1:1/' }).enviar(pedido)).rejects.toThrow('IA inacessível');
  });
});
