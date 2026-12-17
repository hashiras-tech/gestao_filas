import { Injectable } from '@nestjs/common';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { LimitadorDeTentativas } from '../../application/portas/limitador-de-tentativas';

const JANELA_MS = 15 * 60 * 1000;
const MAX_CHAVES = 50_000; // teto de memória (ataque com logins aleatórios)

/** Janela deslizante simples por chave. Por pod: com N réplicas o limite efetivo é N×; complementar com WAF no ALB. */
@Injectable()
export class LimitadorEmMemoria extends LimitadorDeTentativas {
  private readonly falhas = new Map<string, number[]>();
  constructor(private readonly relogio: Relogio) {
    super();
  }

  private recentes(chave: string): number[] {
    const desde = this.relogio.agora().getTime() - JANELA_MS;
    const l = (this.falhas.get(chave) ?? []).filter((t) => t > desde);
    if (l.length) this.falhas.set(chave, l);
    else this.falhas.delete(chave);
    return l;
  }

  bloqueado(chave: string, limite: number): boolean {
    return this.recentes(chave).length >= limite;
  }

  registrarFalha(chave: string): void {
    if (this.falhas.size >= MAX_CHAVES) this.falhas.delete(this.falhas.keys().next().value as string);
    this.falhas.set(chave, [...this.recentes(chave), this.relogio.agora().getTime()]);
  }

  limpar(chave: string): void {
    this.falhas.delete(chave);
  }
}
