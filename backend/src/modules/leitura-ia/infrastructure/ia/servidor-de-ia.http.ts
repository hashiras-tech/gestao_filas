import { Injectable } from '@nestjs/common';
import { Configuracao } from '../../../../shared/infrastructure/config/configuracao';
import { RespostaDaIa, ServidorDeIa } from '../../application/portas/servidor-de-ia';
import { ehResultadoSincrono } from '../../domain/leitura';
import { PedidoDeLeitura } from '../../domain/pedido';

/** Teto da resposta síncrona da IA (o resultado de uma guia tem poucos KB). */
const RESPOSTA_MAX_BYTES = 256 * 1024;

/**
 * Modo PUSH por HTTP: `POST <IA_URL>` com o pedido e `Authorization: Bearer <IA_TOKEN>`, timeout de 25 s.
 * 200 com `campos` ou `status: 'ERRO'` = resultado síncrono; 202 (ou 200 sem resultado) = a IA chamará o callback;
 * qualquer outro código, timeout ou erro de rede = falha (Error com mensagem curta, sem o corpo da resposta).
 */
@Injectable()
export class ServidorDeIaHttp extends ServidorDeIa {
  /** Público para o teste do adaptador encurtar. */
  timeoutMs = 25_000;

  constructor(private readonly cfg: Configuracao) {
    super();
  }

  get configurado(): boolean {
    return !!this.cfg.v.IA_URL;
  }

  async enviar(pedido: PedidoDeLeitura): Promise<RespostaDaIa> {
    const url = this.cfg.v.IA_URL;
    if (!url) throw new Error('IA_URL não configurada');
    let r: Response;
    try {
      r = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.cfg.v.IA_TOKEN ? { Authorization: `Bearer ${this.cfg.v.IA_TOKEN}` } : {}),
        },
        body: JSON.stringify(pedido),
        signal: AbortSignal.timeout(this.timeoutMs),
        redirect: 'error', // não segue redirecionamento levando o IA_TOKEN para outro host
      });
    } catch (e) {
      const nome = (e as Error)?.name;
      if (nome === 'TimeoutError' || nome === 'AbortError') throw new Error(`IA não respondeu em ${Math.round(this.timeoutMs / 1000)} s`);
      throw new Error('IA inacessível');
    }
    if (r.status === 202) {
      await r.body?.cancel();
      return { tipo: 'AGUARDAR' };
    }
    if (r.status !== 200) {
      await r.body?.cancel();
      throw new Error(`IA respondeu HTTP ${r.status}`);
    }
    const txt = await textoLimitado(r);
    if (!txt.trim()) return { tipo: 'AGUARDAR' };
    let corpo: unknown;
    try {
      corpo = JSON.parse(txt);
    } catch {
      throw new Error('IA respondeu JSON inválido');
    }
    return ehResultadoSincrono(corpo) ? { tipo: 'RESULTADO', corpo } : { tipo: 'AGUARDAR' };
  }
}

async function textoLimitado(r: Response): Promise<string> {
  if (Number(r.headers.get('content-length') ?? 0) > RESPOSTA_MAX_BYTES) {
    await r.body?.cancel();
    throw new Error('Resposta da IA grande demais');
  }
  const leitor = r.body?.getReader();
  if (!leitor) return '';
  const partes: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > RESPOSTA_MAX_BYTES) {
      await leitor.cancel();
      throw new Error('Resposta da IA grande demais');
    }
    partes.push(value);
  }
  return Buffer.concat(partes).toString('utf8');
}
