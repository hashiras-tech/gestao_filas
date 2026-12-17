import { Injectable } from '@nestjs/common';
import { LeituraIaResumo } from '../../../../shared/application/portas/captura-e-leitura';
import { RepositorioDeLeituras } from '../portas/leituras';

/** Última leitura de cada anexo (para o front acompanhar e preencher o formulário). */
@Injectable()
export class SituacaoDasLeituras {
  constructor(private readonly leituras: RepositorioDeLeituras) {}

  async executar(anexoIds: string[]): Promise<Map<string, LeituraIaResumo>> {
    if (!anexoIds.length) return new Map();
    const rs = await this.leituras.ultimasPorAnexo(anexoIds);
    return new Map(rs.map(({ anexoId, ...r }) => [anexoId, r]));
  }
}
