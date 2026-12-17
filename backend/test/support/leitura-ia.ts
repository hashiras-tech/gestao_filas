import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { RespostaDaIa, ServidorDeIa } from '../../src/modules/leitura-ia/application/portas/servidor-de-ia';
import { PedidoDeLeitura } from '../../src/modules/leitura-ia/domain/pedido';
import { ArmazenamentoDeAnexos } from '../../src/shared/application/portas/anexos';
import * as t from '../../src/shared/infrastructure/database/schema';
import { AmbienteDeTeste } from './app-de-teste';

/** Helpers dos testes da leitura por IA (módulo leitura-ia). */

export const IA_TOKEN_DE_TESTE = 'token-da-ia-de-teste-0123456789';
export const PUBLIC_URL_DE_TESTE = 'https://gestao.teste';

/**
 * A Configuracao lê process.env no boot: chame ANTES de criarAmbiente e restaure no afterAll.
 * `undefined` remove a variável.
 */
export function definirEnv(vars: Record<string, string | undefined>): () => void {
  const antes = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const aplicar = (v: Record<string, string | undefined>) => {
    for (const [k, x] of Object.entries(v)) {
      if (x === undefined) delete process.env[k];
      else process.env[k] = x;
    }
  };
  aplicar(vars);
  return () => aplicar(antes);
}

/** Servidor de IA falso para o push: guarda os pedidos e devolve as respostas programadas (padrão: 202). */
export class ServidorDeIaFalso extends ServidorDeIa {
  configurado = true;
  pedidos: PedidoDeLeitura[] = [];
  respostas: (RespostaDaIa | Error)[] = [];

  async enviar(p: PedidoDeLeitura): Promise<RespostaDaIa> {
    this.pedidos.push(p);
    const r = this.respostas.shift() ?? { tipo: 'AGUARDAR' };
    if (r instanceof Error) throw r;
    return r;
  }

  reiniciar(configurado = true) {
    this.configurado = configurado;
    this.pedidos = [];
    this.respostas = [];
  }
}

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
export const BYTES_DA_FOTO = PNG;

/** Foto gravada (sem captura) na transação corrente, ou commitada fora dela. */
export function foto(amb: AmbienteDeTeste, capturaId: string | null = null): Promise<string> {
  return amb.get(ArmazenamentoDeAnexos).salvar({ mime: 'image/png', bytes: PNG, nome: 'guia.png' }, { capturaId });
}

/** Captura (QR) aberta do usuário, com uma foto. */
export async function fotoDeCaptura(amb: AmbienteDeTeste, usuarioId: number): Promise<{ capturaId: string; anexoId: string }> {
  const [c] = await amb.ctx.db
    .insert(t.captura)
    .values({ tokenHash: randomBytes(16).toString('hex'), usuarioId, expiraEm: new Date(Date.now() + 3600_000) })
    .returning({ id: t.captura.id });
  return { capturaId: c.id, anexoId: await foto(amb, c.id) };
}

/** Linha da `extracao` (colunas snake_case; datas `*_em` como Date). */
export async function leitura(amb: AmbienteDeTeste, id: string) {
  const r = (await amb.ctx.db.execute<Record<string, unknown>>(sql`SELECT * FROM extracao WHERE id = ${id}`)).rows[0];
  if (!r) return r;
  for (const [k, v] of Object.entries(r)) {
    if (k.endsWith('_em') && typeof v === 'string') r[k] = new Date(v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
  }
  return r;
}

/** Tira da fila as pendentes de outros testes (dentro de `isolado`, volta no fim). */
export async function soEstasPendentes(amb: AmbienteDeTeste, ...ids: string[]) {
  await amb.ctx.db.execute(sql`UPDATE extracao SET status = 'ERRO' WHERE status IN ('PENDENTE','ENVIADA') AND NOT (id::text = ANY(string_to_array(${ids.join(',')}, ',')))`);
}
