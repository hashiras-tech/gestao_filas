import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, lt } from 'drizzle-orm';
import { LeituraIaResumo, StatusDaLeituraIa } from '../../../../shared/application/portas/captura-e-leitura';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { anexo, captura, extracaoIa, usuario } from '../../../../shared/infrastructure/database/schema';
import { LeituraTravada, NovaLeitura, RepositorioDeLeituras } from '../../application/portas/leituras';
import { SituacaoDaLeitura, StatusDaLeitura } from '../../domain/leitura';
import { Sugestao } from '../../domain/normalizacao';

const travada = {
  id: extracaoIa.id,
  anexoId: extracaoIa.anexoId,
  status: extracaoIa.status,
  tentativas: extracaoIa.tentativas,
  erro: extracaoIa.erro,
  callbackHash: extracaoIa.callbackHash,
};
type Linha = Pick<typeof extracaoIa.$inferSelect, keyof typeof travada>;
const comStatus = (r: Linha): LeituraTravada => ({ ...r, status: r.status as StatusDaLeitura });

@Injectable()
export class LeiturasDrizzle extends RepositorioDeLeituras {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async criar(l: NovaLeitura): Promise<string> {
    const [r] = await this.ctx.db.insert(extracaoIa).values(l).returning({ id: extracaoIa.id });
    return r.id;
  }

  async travar(id: string): Promise<LeituraTravada | null> {
    const [r] = await this.ctx.db.select(travada).from(extracaoIa).where(eq(extracaoIa.id, id)).for('update');
    return r ? comStatus(r) : null;
  }

  async travarProximaPendente(): Promise<LeituraTravada | null> {
    const [r] = await this.ctx.db
      .select(travada)
      .from(extracaoIa)
      .where(eq(extracaoIa.status, 'PENDENTE'))
      .orderBy(asc(extracaoIa.criadaEm))
      .limit(1)
      .for('update', { skipLocked: true });
    return r ? comStatus(r) : null;
  }

  async travarEnviadasAntesDe(limite: Date): Promise<LeituraTravada[]> {
    const rs = await this.ctx.db
      .select(travada)
      .from(extracaoIa)
      .where(and(eq(extracaoIa.status, 'ENVIADA'), lt(extracaoIa.enviadaEm, limite)))
      .for('update', { skipLocked: true });
    return rs.map(comStatus);
  }

  async pendentesCriadasAntesDe(limite: Date, quantas: number): Promise<string[]> {
    const rs = await this.ctx.db
      .select({ id: extracaoIa.id })
      .from(extracaoIa)
      .where(and(eq(extracaoIa.status, 'PENDENTE'), lt(extracaoIa.criadaEm, limite)))
      .orderBy(asc(extracaoIa.criadaEm))
      .limit(quantas);
    return rs.map((r) => r.id);
  }

  async mudarSituacao(id: string, s: SituacaoDaLeitura, enviadaEm?: Date): Promise<void> {
    await this.ctx.db
      .update(extracaoIa)
      .set({ status: s.status, tentativas: s.tentativas, erro: s.erro, ...(enviadaEm ? { enviadaEm } : {}) })
      .where(eq(extracaoIa.id, id));
  }

  async gravarHashDoRetorno(id: string, hash: string): Promise<void> {
    await this.ctx.db.update(extracaoIa).set({ callbackHash: hash }).where(eq(extracaoIa.id, id));
  }

  async concluir(id: string, r: { campos: Record<string, unknown>; sugestao: Sugestao; modelo: string | null; em: Date }): Promise<void> {
    await this.ctx.db
      .update(extracaoIa)
      .set({ status: 'CONCLUIDA', campos: r.campos, sugestao: r.sugestao, modelo: r.modelo, erro: null, concluidaEm: r.em })
      .where(eq(extracaoIa.id, id));
  }

  async registrarErro(id: string, r: { erro: string; modelo: string | null; em: Date }): Promise<void> {
    await this.ctx.db
      .update(extracaoIa)
      .set({ status: 'ERRO', erro: r.erro, modelo: r.modelo, concluidaEm: r.em })
      .where(eq(extracaoIa.id, id));
  }

  async dono(id: string): Promise<{ usuarioId: number | null; nome: string | null }> {
    const [r] = await this.ctx.db
      .select({ usuarioId: extracaoIa.usuarioId, nome: usuario.nome })
      .from(extracaoIa)
      .leftJoin(usuario, eq(usuario.id, extracaoIa.usuarioId))
      .where(eq(extracaoIa.id, id));
    return r ?? { usuarioId: null, nome: null };
  }

  async dadosDoAnexo(anexoId: string): Promise<{ mime: string; tamanho: number | null } | null> {
    const [r] = await this.ctx.db.select({ mime: anexo.mime, tamanho: anexo.tamanho }).from(anexo).where(eq(anexo.id, anexoId));
    return r ?? null;
  }

  async anexoDeCapturaDoUsuario(anexoId: string, usuarioId: number): Promise<{ capturaId: string } | null> {
    const [r] = await this.ctx.db
      .select({ capturaId: captura.id })
      .from(anexo)
      .innerJoin(captura, eq(captura.id, anexo.capturaId))
      .where(and(eq(anexo.id, anexoId), eq(captura.usuarioId, usuarioId)));
    return r ?? null;
  }

  async ultimasPorAnexo(anexoIds: string[]): Promise<(LeituraIaResumo & { anexoId: string })[]> {
    const rs = await this.ctx.db
      .selectDistinctOn([extracaoIa.anexoId], {
        anexoId: extracaoIa.anexoId,
        id: extracaoIa.id,
        status: extracaoIa.status,
        sugestao: extracaoIa.sugestao,
        erro: extracaoIa.erro,
        modelo: extracaoIa.modelo,
      })
      .from(extracaoIa)
      .where(inArray(extracaoIa.anexoId, anexoIds))
      .orderBy(extracaoIa.anexoId, desc(extracaoIa.criadaEm));
    return rs.map((r) => ({ ...r, status: r.status as StatusDaLeituraIa, sugestao: r.sugestao ?? null }));
  }
}
