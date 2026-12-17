import { Relogio } from '../../src/shared/application/portas/relogio';

/** Relógio controlável: regras de data (entrada futura, acervo, expiração de link) ficam determinísticas. */
export class RelogioFixo extends Relogio {
  constructor(
    public hojeIso = '2026-12-14',
    public instante = new Date('2026-12-14T15:00:00Z'),
  ) {
    super();
  }
  agora(): Date {
    return this.instante;
  }
  hoje(): string {
    return this.hojeIso;
  }
}
