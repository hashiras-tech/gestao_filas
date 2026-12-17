import { Injectable } from '@nestjs/common';
import { asc, desc } from 'drizzle-orm';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import {
  especialidade, prestador, procedimento, regiaoSanitaria, unidadeSaude,
} from '../../../../shared/infrastructure/database/schema';
import { ConsultaDeReferencias, DadosDeReferencia } from '../../application/portas/repositorios';

@Injectable()
export class ReferenciasDrizzle extends ConsultaDeReferencias {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async listar(): Promise<DadosDeReferencia> {
    const db = this.ctx.db;
    const unidades = await db
      .select({ id: unidadeSaude.id, nome: unidadeSaude.nome, tipo: unidadeSaude.tipo, regiaoId: unidadeSaude.regiaoId })
      .from(unidadeSaude)
      .orderBy(desc(unidadeSaude.tipo), asc(unidadeSaude.nome));
    const especialidades = await db.select({ id: especialidade.id, nome: especialidade.nome }).from(especialidade).orderBy(asc(especialidade.nome));
    const procedimentos = await db
      .select({
        id: procedimento.id,
        nome: procedimento.nome,
        tipo: procedimento.tipo,
        especialidadeId: procedimento.especialidadeId,
        sigtapCodigo: procedimento.sigtapCodigo,
        valor: procedimento.valor,
        valorManual: procedimento.valorManual,
        sigtapSyncEm: procedimento.sigtapSyncEm,
        sigtapStatus: procedimento.sigtapStatus,
      })
      .from(procedimento)
      .orderBy(asc(procedimento.nome));
    const regioes = await db.select({ id: regiaoSanitaria.id, nome: regiaoSanitaria.nome }).from(regiaoSanitaria).orderBy(asc(regiaoSanitaria.nome));
    const prestadores = await db
      .select({ id: prestador.id, nome: prestador.nome, razaoSocial: prestador.razaoSocial, cnpj: prestador.cnpj, servicos: prestador.servicos })
      .from(prestador)
      .orderBy(asc(prestador.nome));
    return { unidades, especialidades, procedimentos, regioes, prestadores };
  }
}
