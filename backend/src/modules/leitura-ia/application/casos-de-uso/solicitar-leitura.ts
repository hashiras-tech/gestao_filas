import { Injectable } from '@nestjs/common';
import { LeitorDeParametros } from '../../../../shared/application/portas/parametros';
import { Relogio } from '../../../../shared/application/portas/relogio';
import { leituraAtiva } from '../../domain/leitura';
import { RepositorioDeLeituras } from '../portas/leituras';

/** Cria a leitura PENDENTE de um anexo, na transação corrente. null se a leitura por IA estiver desligada. */
@Injectable()
export class SolicitarLeitura {
  constructor(
    private readonly parametros: LeitorDeParametros,
    private readonly leituras: RepositorioDeLeituras,
    private readonly relogio: Relogio,
  ) {}

  async executar(anexoId: string, capturaId: string | null, usuarioId: number | null): Promise<string | null> {
    if (!leituraAtiva(await this.parametros.todos())) return null;
    return this.leituras.criar({ anexoId, capturaId, usuarioId, criadaEm: this.relogio.agora() });
  }
}
