import postgres from 'postgres';
import { config } from './config';
import { paraContrato, ResultadoContrato } from './contrato-http';
import { fontesDoBanco } from './fontes';
import { verificar } from './llm';
import { processar } from './processar';

/**
 * Ponte do extrator com o contrato HTTP de leitura (docs/ia-contrato.md, modo PULL): atende as fotos que chegam
 * pelo celular com o mesmo Gemma e as mesmas validações da leitura em lote.
 *   GET  <SISTEMA_URL>/api/ia/extracoes/proxima  (Bearer IA_TOKEN) -> pedido
 *   GET  pedido.imagem.url (link assinado)       -> foto original
 *   POST pedido.callback.url (Bearer token do pedido) -> resultado
 * Só conexões de saída. Não registra dados de paciente em log. O catálogo vem do banco pela role app_extrator.
 */

const SISTEMA = (process.env.SISTEMA_URL ?? '').replace(/\/$/, '');
const IA_TOKEN = process.env.IA_TOKEN ?? '';
if (!SISTEMA || !IA_TOKEN) throw new Error('Defina SISTEMA_URL e IA_TOKEN');

const sql = postgres(config.databaseUrl(), { prepare: false, max: 2, connect_timeout: 15, idle_timeout: 60 });
const fontes = fontesDoBanco(sql);
const principal = config.principal();
const reserva = config.reserva();
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
let parando = false;

interface Pedido {
  extracaoId: string;
  imagem: { url: string; mime: string };
  callback: { url: string; token: string };
}

async function devolver(p: Pedido, r: ResultadoContrato) {
  const resp = await fetch(p.callback.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${p.callback.token}` },
    body: JSON.stringify(r),
    signal: AbortSignal.timeout(30_000),
  });
  if (!resp.ok) throw new Error(`retorno recusado: HTTP ${resp.status}`);
}

async function umPedido(): Promise<boolean> {
  const r = await fetch(`${SISTEMA}/api/ia/extracoes/proxima`, { headers: { Authorization: `Bearer ${IA_TOKEN}` }, signal: AbortSignal.timeout(15_000) });
  if (r.status === 204) return false;
  if (r.status !== 200) throw new Error(`proxima: HTTP ${r.status}`);
  const p = (await r.json()) as Pedido;
  const t0 = Date.now();
  let resultado: ResultadoContrato;
  try {
    const img = await fetch(p.imagem.url, { signal: AbortSignal.timeout(60_000) });
    if (!img.ok) throw new Error(`imagem: HTTP ${img.status}`);
    const bytes = Buffer.from(await img.arrayBuffer());
    const c = await processar(img.headers.get('content-type')?.split(';')[0] || p.imagem.mime, bytes, fontes, principal, reserva);
    resultado = paraContrato(c, await fontes.catalogo([]));
  } catch (e) {
    // Modelo fora do ar, timeout, imagem inacessível: devolve ERRO (o digitador preenche à mão; pode pedir nova leitura).
    resultado = { status: 'ERRO', modelo: principal.modelo, erro: `Leitura falhou: ${(e as Error).message}`.slice(0, 300) };
  }
  await devolver(p, resultado);
  const n = resultado.status === 'CONCLUIDA' ? Object.keys(resultado.campos).length : 0;
  console.log(`${p.extracaoId} ${resultado.status} ${n} campos ${Date.now() - t0} ms`);
  return true;
}

async function main() {
  console.log(`ponte-http: ${SISTEMA} · principal ${principal.modelo} → ${await verificar(principal)}`);
  const parar = () => { parando = true; };
  process.on('SIGTERM', parar);
  process.on('SIGINT', parar);
  while (!parando) {
    let teve = false;
    try {
      teve = await umPedido();
    } catch (e) {
      console.error(`ponte-http: ${(e as Error).message}`);
      await espera(10_000);
    }
    if (!teve) await espera(config.intervaloMs);
  }
  await sql.end({ timeout: 5 });
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
