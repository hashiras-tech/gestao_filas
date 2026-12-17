import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { GeradorDeId } from '../../application/portas/gerador-de-id';

@Injectable()
export class GeradorUuid extends GeradorDeId {
  uuid(): string {
    return randomUUID();
  }
}
