import postgres from 'postgres';
import { config } from './config';
import { verificar } from './llm';
import { processar } from './processar';
import { fontesDoBanco } from './fontes';

/**
 * Extrator de guias (roda na DGX Spark). Busca a fila no Supabase por conexão de SAÍDA — sem porta aberta nem túnel —,
 * lê com o Gemma local e grava o resultado para revisão humana. Nunca cria guia: isso só acontece quando o digitador
 * confirma no sistema. Não registra dados de paciente em log.
 */

const sql = postgres(config.databaseUrl(), { prepare: false, max: config.concorrencia + 1, connect_timeout: 15, idle_timeout: 60 });
const principal = config.principal();
const reserva = config.reserva();
let parando = false;
const emAndamento = new Set<string>();

const fontes = fontesDoBanco(sql);

async function umJob(): Promise<boolean> {
  const [job] = await sql<{ id: string; mime: string; dados: Buffer; tentativas: number }[]>`
    SELECT id, mime, dados, tentativas FROM extrator_pegar(${principal.modelo}, ${config.maxTentativas})`;
  if (!job) return false;
  emAndamento.add(job.id);
  const t0 = Date.now();
  try {
    const r = await processar(job.mime, job.dados, fontes, principal, reserva);
    await sql`SELECT extrator_concluir(${job.id}, ${r.status}, ${r.dados ? sql.json(r.dados as never) : null}, ${r.modelo}, ${r.erro ?? null})`;
    console.log(`${job.id} ${r.status} ${Object.keys(r.dados?.campos ?? {}).length} campos ` +
      `${r.dados?.avisos.length ?? 0} avisos ${r.dados?.usouReserva ? '(reserva) ' : ''}${Date.now() - t0} ms`);
  } catch (e) {
    // Falha de infraestrutura (modelo fora, timeout): volta para a fila até esgotar as tentativas.
    const fim = job.tentativas >= config.maxTentativas;
    const msg = (e as Error).message;
    await sql`SELECT extrator_concluir(${job.id}, ${fim ? 'FALHA' : 'PENDENTE'}, ${null}, ${principal.modelo},
      ${fim ? `Leitura falhou: ${msg}` : msg})`.catch(() => undefined);
    console.error(`${job.id} erro (tentativa ${job.tentativas}/${config.maxTentativas}): ${msg}`);
    if (!fim) await espera(10_000);
  } finally {
    emAndamento.delete(job.id);
  }
  return true;
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function laco(n: number) {
  await espera(n * 500);
  while (!parando) {
    let teveJob = false;
    try {
      teveJob = await umJob();
    } catch (e) {
      console.error(`laço ${n}: ${(e as Error).message}`);
      await espera(10_000);
    }
    if (!teveJob) await espera(config.intervaloMs);
  }
}

async function main() {
  console.log(`extrator: principal ${principal.modelo} → ${await verificar(principal)}`);
  if (reserva) console.log(`extrator: reserva ${reserva.modelo} → ${await verificar(reserva)}`);
  await sql`SELECT extrator_batimento(${principal.modelo})`;
  const batimento = setInterval(() => { sql`SELECT extrator_batimento(${principal.modelo})`.catch(() => undefined); }, 30_000);

  const parar = async () => {
    if (parando) return;
    parando = true;
    console.log('extrator: encerrando…');
    // Devolve para a fila o que estava sendo lido (outro extrator ou o próximo start pega).
    const limite = Date.now() + 20_000;
    while (emAndamento.size && Date.now() < limite) await espera(500);
    for (const id of emAndamento) await sql`SELECT extrator_concluir(${id}, 'PENDENTE', ${null}, ${principal.modelo}, ${'interrompido'})`.catch(() => undefined);
    clearInterval(batimento);
    await sql.end({ timeout: 5 });
    process.exit(0);
  };
  process.on('SIGTERM', parar);
  process.on('SIGINT', parar);

  console.log(`extrator: ${config.concorrencia} leitura(s) em paralelo, consultando a fila a cada ${config.intervaloMs} ms`);
  await Promise.all(Array.from({ length: config.concorrencia }, (_, i) => laco(i)));
}

main().catch((e) => { console.error(e); process.exit(1); });
