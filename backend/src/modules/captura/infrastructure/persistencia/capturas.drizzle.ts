import { Injectable } from '@nestjs/common';
import { and, asc, count, eq, isNull, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { ContextoTransacional } from '../../../../shared/infrastructure/database/contexto-transacional';
import { anexo, captura, guia, guiaAnexo, usuario } from '../../../../shared/infrastructure/database/schema';
import {
  ArquivoDaCaptura, CapturaAberta, CapturaDoUsuario, FotoParaGuia, GeradorDeTokenDeCaptura, RepositorioDeCapturas,
} from '../../application/portas/capturas';
import { Captura } from '../../domain/captura';

/** Descrição das fotos que chegam pelo celular (mesma do Worker). */
const FOTO_PELO_CELULAR = 'Foto pelo celular';

@Injectable()
export class CapturasDrizzle extends RepositorioDeCapturas {
  constructor(private readonly ctx: ContextoTransacional) {
    super();
  }

  async guiaExiste(guiaId: string): Promise<boolean> {
    const r = await this.ctx.db.select({ id: guia.id }).from(guia).where(eq(guia.id, guiaId));
    return r.length > 0;
  }

  async encerrarAbertasDoUsuario(usuarioId: number, agora: Date): Promise<void> {
    await this.ctx.db
      .update(captura)
      .set({ encerradaEm: agora })
      .where(and(eq(captura.usuarioId, usuarioId), isNull(captura.encerradaEm)));
  }

  async inserir(c: { tokenHash: string; usuarioId: number; guiaId: string | null; expiraEm: Date }): Promise<CapturaAberta> {
    const [r] = await this.ctx.db
      .insert(captura)
      .values(c)
      .returning({ id: captura.id, expiraEm: captura.expiraEm, maxArquivos: captura.maxArquivos });
    return r;
  }

  async doUsuario(id: string, usuarioId: number): Promise<CapturaDoUsuario | null> {
    const [r] = await this.ctx.db
      .select({
        id: captura.id,
        guiaId: captura.guiaId,
        expiraEm: captura.expiraEm,
        encerradaEm: captura.encerradaEm,
        maxArquivos: captura.maxArquivos,
      })
      .from(captura)
      .where(and(eq(captura.id, id), eq(captura.usuarioId, usuarioId)));
    return r ?? null;
  }

  arquivos(capturaId: string): Promise<ArquivoDaCaptura[]> {
    return this.ctx.db
      .select({ anexoId: anexo.id, mime: anexo.mime, tamanho: anexo.tamanho, nome: anexo.nome, criadoEm: anexo.criadoEm })
      .from(anexo)
      .where(eq(anexo.capturaId, capturaId))
      .orderBy(asc(anexo.criadoEm), asc(anexo.id));
  }

  async encerrar(id: string, usuarioId: number, agora: Date): Promise<boolean> {
    const r = await this.ctx.db
      .update(captura)
      .set({ encerradaEm: agora })
      .where(and(eq(captura.id, id), eq(captura.usuarioId, usuarioId), isNull(captura.encerradaEm)))
      .returning({ id: captura.id });
    return r.length > 0;
  }

  async porTokenHash(hash: string, travar: boolean): Promise<Captura | null> {
    const q = this.ctx.db
      .select({
        id: captura.id,
        usuarioId: captura.usuarioId,
        usuarioNome: usuario.nome,
        guiaId: captura.guiaId,
        guiaNumero: guia.numero,
        maxArquivos: captura.maxArquivos,
        expiraEm: captura.expiraEm,
        encerradaEm: captura.encerradaEm,
      })
      .from(captura)
      .innerJoin(usuario, eq(usuario.id, captura.usuarioId))
      .leftJoin(guia, eq(guia.id, captura.guiaId))
      .where(eq(captura.tokenHash, hash));
    const [r] = travar ? await q.for('update', { of: captura }) : await q;
    if (!r) return null;
    return new Captura(r.id, r.usuarioId, r.usuarioNome, r.guiaId, r.guiaNumero ?? null, r.maxArquivos, r.expiraEm, r.encerradaEm);
  }

  async contarArquivos(capturaId: string): Promise<number> {
    const [r] = await this.ctx.db.select({ n: count() }).from(anexo).where(eq(anexo.capturaId, capturaId));
    return r.n;
  }

  async registrarIpCelular(capturaId: string, ip: string | null): Promise<void> {
    await this.ctx.db
      .update(captura)
      .set({ ipCelular: sql`COALESCE(${captura.ipCelular}, ${ip})` })
      .where(eq(captura.id, capturaId));
  }

  async anexarFotoAGuia(f: FotoParaGuia): Promise<void> {
    // clock_timestamp(): várias imagens na mesma transação mantêm a ordem de chegada (now() seria igual para todas).
    await this.ctx.db.insert(guiaAnexo).values({
      guiaId: f.guiaId,
      anexoId: f.anexoId,
      descricao: FOTO_PELO_CELULAR,
      origem: 'CELULAR',
      usuario: f.usuario,
      criadoEm: sql`clock_timestamp()`,
    });
  }

  async travarSemGuiaDoUsuario(capturaId: string, usuarioId: number): Promise<boolean> {
    const r = await this.ctx.db
      .select({ id: captura.id })
      .from(captura)
      .where(and(eq(captura.id, capturaId), eq(captura.usuarioId, usuarioId), isNull(captura.guiaId)))
      .for('update');
    return r.length > 0;
  }

  async vincularFotos(capturaId: string, guiaId: string, nomeDoUsuario: string): Promise<number> {
    const r = await this.ctx.db.execute(sql`
      INSERT INTO guia_anexo (guia_id, anexo_id, descricao, origem, usuario, criado_em)
      SELECT ${guiaId}, x.id, ${FOTO_PELO_CELULAR}, 'CELULAR', ${nomeDoUsuario}, clock_timestamp()
      FROM (
        SELECT a.id FROM anexo a
        WHERE a.captura_id = ${capturaId} AND NOT EXISTS (SELECT 1 FROM guia_anexo ga WHERE ga.anexo_id = a.id)
        ORDER BY a.criado_em, a.id
      ) x
      RETURNING id`);
    return r.rows.length;
  }

  async marcarGuiaEEncerrar(capturaId: string, guiaId: string, agora: Date): Promise<void> {
    await this.ctx.db
      .update(captura)
      .set({ guiaId, encerradaEm: sql`COALESCE(${captura.encerradaEm}, ${agora.toISOString()}::timestamptz)` })
      .where(eq(captura.id, capturaId));
  }
}

/** 32 bytes aleatórios (256 bits) em base64url; no banco, só o SHA-256 em hex (mesmo formato do Worker). */
@Injectable()
export class GeradorDeTokenSha256 extends GeradorDeTokenDeCaptura {
  novo(): { token: string; hash: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, hash: this.hash(token) };
  }

  hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
