import { Injectable } from '@nestjs/common';
import { asc, eq } from 'drizzle-orm';
import {
  ANEXO_MAX_MB_PADRAO, AnexoArmazenado, ArmazenamentoDeAnexos, ArquivoEnviado, MIMES_ACEITOS, OpcoesDeGravacao,
} from '../../application/portas/anexos';
import { GeradorDeId } from '../../application/portas/gerador-de-id';
import { LeitorDeParametros } from '../../application/portas/parametros';
import { ErroValidacao } from '../../domain/erros';
import { ContextoTransacional } from '../database/contexto-transacional';
import { anexo, anexoParte } from '../database/schema';

/**
 * Tamanho de cada parte. Escritas grandes no socket do Postgres derrubavam a conexão com o pooler do Supabase
 * (CONNECTION_CLOSED); partes de 256 KB passam com folga. Mesmo valor do Worker (api/src/core/captura.ts).
 */
export const TAMANHO_DA_PARTE = 256 * 1024;

/** Anexos no Postgres, em partes (participa da transação do caso de uso). Trocar por S3 na AWS. */
@Injectable()
export class AnexosPostgres extends ArmazenamentoDeAnexos {
  constructor(
    private readonly ctx: ContextoTransacional,
    private readonly ids: GeradorDeId,
    private readonly parametros: LeitorDeParametros,
  ) {
    super();
  }

  async salvar(a: ArquivoEnviado, opcoes: OpcoesDeGravacao = {}): Promise<string> {
    const ext = MIMES_ACEITOS[a.mime];
    if (!ext) throw new ErroValidacao('Formato não aceito: envie JPG, PNG, WEBP ou PDF');
    if (a.bytes.byteLength === 0) throw new ErroValidacao('Arquivo vazio');
    const maxMb = Number((await this.parametros.todos()).anexo_max_mb) || ANEXO_MAX_MB_PADRAO;
    if (a.bytes.byteLength > maxMb * 1024 * 1024) throw new ErroValidacao(`Arquivo maior que ${maxMb} MB`);

    const id = `${this.ids.uuid()}.${ext}`;
    await this.ctx.db.insert(anexo).values({
      id,
      mime: a.mime,
      dados: null,
      tamanho: a.bytes.byteLength,
      nome: (a.nome ?? '').slice(0, 200) || null,
      capturaId: opcoes.capturaId ?? null,
    });
    for (let i = 0, ordem = 0; i < a.bytes.byteLength; i += TAMANHO_DA_PARTE, ordem++) {
      await this.ctx.db.insert(anexoParte).values({ anexoId: id, ordem, dados: Buffer.from(a.bytes.subarray(i, i + TAMANHO_DA_PARTE)) });
    }
    return id;
  }

  async ler(id: string): Promise<AnexoArmazenado | null> {
    const [r] = await this.ctx.db.select({ mime: anexo.mime, dados: anexo.dados }).from(anexo).where(eq(anexo.id, id));
    if (!r) return null;
    if (r.dados) return { mime: r.mime, bytes: r.dados };
    const partes = await this.ctx.db
      .select({ dados: anexoParte.dados })
      .from(anexoParte)
      .where(eq(anexoParte.anexoId, id))
      .orderBy(asc(anexoParte.ordem));
    return { mime: r.mime, bytes: Buffer.concat(partes.map((p) => p.dados)) };
  }
}
