import { Injectable } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Configuracao } from '../../../../shared/infrastructure/config/configuracao';
import { CredenciaisDaIa } from '../../application/portas/servidor-de-ia';

const sha256 = (t: string) => createHash('sha256').update(t, 'utf8').digest();

/** Compara pelos hashes (mesmo tamanho sempre): o tempo não revela nem o conteúdo nem o comprimento do segredo. */
function iguais(recebido: string, esperadoHash: Buffer): boolean {
  return esperadoHash.length === 32 && timingSafeEqual(sha256(recebido), esperadoHash);
}

@Injectable()
export class CredenciaisDaIaConfig extends CredenciaisDaIa {
  readonly urlPublica: string;
  private readonly hashDoTokenDaIa: Buffer | null;

  constructor(cfg: Configuracao) {
    super();
    this.urlPublica = (cfg.v.PUBLIC_URL ?? `http://localhost:${cfg.v.PORT}`).replace(/\/+$/, '');
    this.hashDoTokenDaIa = cfg.v.IA_TOKEN ? sha256(cfg.v.IA_TOKEN) : null;
  }

  tokenDaIaConfere(recebido: string | null): boolean {
    return !!this.hashDoTokenDaIa && !!recebido && iguais(recebido, this.hashDoTokenDaIa);
  }

  novoTokenDeRetorno(): { token: string; hash: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: sha256(token).toString('hex') };
  }

  tokenDeRetornoConfere(recebido: string | null, hash: string | null): boolean {
    if (!recebido || !hash || !/^[0-9a-f]{64}$/.test(hash)) return false;
    return iguais(recebido, Buffer.from(hash, 'hex'));
  }
}
