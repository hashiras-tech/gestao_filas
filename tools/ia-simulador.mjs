// Simulador do servidor de IA local, para testar a integração (docs/ia-contrato.md).
// Não lê a imagem de verdade: baixa o arquivo (para provar que o link funciona) e devolve campos de exemplo.
//
//   pull: SISTEMA_URL=https://... IA_TOKEN=... node tools/ia-simulador.mjs pull [--uma-vez]
//   push: IA_TOKEN=... PORTA=8088 node tools/ia-simulador.mjs push
import http from 'node:http';

const modo = process.argv[2] ?? 'pull';
const umaVez = process.argv.includes('--uma-vez');
const IA_TOKEN = process.env.IA_TOKEN ?? '';
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

const EXEMPLO = {
  pacienteNome: { valor: 'Daniela Aparecida Souza', confianca: 0.96 },
  cpf: { valor: '529.982.247-25', confianca: 0.9 },
  cns: { valor: '700000000000005', confianca: 0.62 },
  nascimento: { valor: '14/03/1961', confianca: 0.91 },
  nomeMae: { valor: 'Maria das Graças Souza', confianca: 0.8 },
  telefone: { valor: '(31) 98888-1234', confianca: 0.74 },
  unidadeSolicitante: { valor: 'UBS Maria Helena', confianca: 0.85 },
  procedimento: { valor: 'Cirurgia de catarata', confianca: 0.93 },
  codigoSigtap: { valor: '04.05.05.037-2', confianca: 0.7 },
  cid: { valor: 'H25.9', confianca: 0.84 },
  dataSolicitacao: { valor: new Date().toISOString().slice(0, 10), confianca: 0.95 },
  medico: { valor: 'Dra. Cláudia Rezende', confianca: 0.66 },
};

async function processar(pedido) {
  const t0 = Date.now();
  const img = await fetch(pedido.imagem.url);
  const bytes = (await img.arrayBuffer()).byteLength;
  console.log(`[ia] ${pedido.extracaoId}: imagem ${img.status} ${(bytes / 1048576).toFixed(1)} MB em ${Date.now() - t0} ms`);
  return { status: 'CONCLUIDA', modelo: 'simulador:1', campos: EXEMPLO };
}

async function devolver(pedido, resultado) {
  const r = await fetch(pedido.callback.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pedido.callback.token}` },
    body: JSON.stringify(resultado),
  });
  console.log(`[ia] ${pedido.extracaoId}: retorno ${r.status} ${await r.text()}`);
}

if (modo === 'pull') {
  const base = (process.env.SISTEMA_URL ?? '').replace(/\/$/, '');
  if (!base || !IA_TOKEN) throw new Error('Defina SISTEMA_URL e IA_TOKEN');
  console.log(`[ia] modo pull em ${base} (Ctrl+C para sair)`);
  for (;;) {
    const r = await fetch(`${base}/api/ia/extracoes/proxima`, { headers: { Authorization: `Bearer ${IA_TOKEN}` } });
    if (r.status === 200) {
      const pedido = await r.json();
      await devolver(pedido, await processar(pedido));
      if (umaVez) break;
    } else if (r.status !== 204) {
      console.log(`[ia] erro ${r.status}: ${await r.text()}`);
      if (umaVez) break;
      await espera(10000);
    } else {
      if (umaVez) { console.log('[ia] nada pendente'); break; }
      await espera(3000);
    }
  }
} else {
  const porta = Number(process.env.PORTA ?? 8088);
  http.createServer(async (req, res) => {
    if (req.method !== 'POST') { res.writeHead(404).end(); return; }
    if (IA_TOKEN && req.headers.authorization !== `Bearer ${IA_TOKEN}`) { res.writeHead(401).end(); return; }
    let corpo = '';
    for await (const p of req) corpo += p;
    const pedido = JSON.parse(corpo);
    res.writeHead(202, { 'Content-Type': 'application/json' }).end('{"aceito":true}'); // assíncrono: responde já
    processar(pedido).then((r) => devolver(pedido, r)).catch((e) => console.error('[ia]', e.message));
  }).listen(porta, () => console.log(`[ia] modo push ouvindo em http://localhost:${porta}`));
}
