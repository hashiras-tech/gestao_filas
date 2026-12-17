import { Injectable } from '@nestjs/common';
import { Relogio } from '../../application/portas/relogio';

@Injectable()
export class RelogioDoSistema extends Relogio {
  agora(): Date {
    return new Date();
  }
  hoje(): string {
    // sv-SE formata como AAAA-MM-DD.
    return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
  }
}
