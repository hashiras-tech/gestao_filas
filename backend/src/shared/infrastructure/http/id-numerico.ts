import { PipeTransform } from '@nestjs/common';
import { ErroNaoEncontrado } from '../../domain/erros';
import { inteiro } from '../../domain/valores/texto';

const MAIOR_INT4 = 2_147_483_647;

/** `:id` numérico da rota (contrato do Worker): ausente, zero, não numérico ou fora do int4 = 404 "Não encontrado". */
export class IdNumerico implements PipeTransform<string, number> {
  transform(v: string): number {
    const n = inteiro(v);
    if (!n || Math.abs(n) > MAIOR_INT4) throw new ErroNaoEncontrado('Não encontrado');
    return n;
  }
}
