import { Injectable } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { AssinadorDeAnexos } from '../../application/portas/anexos';
import { Relogio } from '../../application/portas/relogio';
import { Configuracao } from '../config/configuracao';

const VALIDADE_SEG = 3600;

/**
 * URL `/api/anexos/<exp>.<hmac>/<anexoId>` com HMAC-SHA256 de `<exp>/<anexoId>`.
 * Mesmo formato do Worker, então links emitidos por um continuam válidos no outro durante a migração.
 */
@Injectable()
export class AssinadorHmac extends AssinadorDeAnexos {
  constructor(
    private readonly cfg: Configuracao,
    private readonly relogio: Relogio,
  ) {
    super();
  }

  private hmac(msg: string): string {
    return createHmac('sha256', this.cfg.v.JWT_SECRET).update(msg).digest('hex');
  }

  assinar(anexoId: string): string {
    const exp = Math.floor(this.relogio.agora().getTime() / 1000) + VALIDADE_SEG;
    return `/api/anexos/${exp}.${this.hmac(`${exp}/${anexoId}`)}/${anexoId}`;
  }

  conferir(assinatura: string, anexoId: string): boolean {
    const [exp, sig] = assinatura.split('.');
    if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < this.relogio.agora().getTime() / 1000) return false;
    const esperado = Buffer.from(this.hmac(`${exp}/${anexoId}`), 'hex');
    const recebido = Buffer.from(sig, 'hex');
    return recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
  }
}
