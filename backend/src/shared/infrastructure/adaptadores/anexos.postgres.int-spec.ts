import { eq, sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../test/support/app-de-teste';
import { ArmazenamentoDeAnexos } from '../../application/portas/anexos';
import { anexo, anexoParte, parametro } from '../database/schema';
import { TAMANHO_DA_PARTE } from './anexos.postgres';

/** Bytes de um JPEG "de mentira" com n bytes (o conteúdo não importa para o armazenamento). */
const arquivo = (n: number) => {
  const b = new Uint8Array(n);
  for (let i = 0; i < n; i++) b[i] = (i * 31 + 7) % 251;
  return b;
};

describe('Armazenamento de anexos em partes (integração)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  const anexos = () => amb.get(ArmazenamentoDeAnexos);

  it('grava o arquivo original em partes de 256 KB e devolve o mesmo conteúdo, byte a byte', () =>
    amb.isolado(async () => {
      const bytes = arquivo(TAMANHO_DA_PARTE * 2 + 123);
      const id = await anexos().salvar({ mime: 'image/jpeg', bytes, nome: 'foto.jpg' });
      expect(id).toMatch(/^[0-9a-f-]{36}\.jpg$/);

      const [linha] = await amb.ctx.db.select().from(anexo).where(eq(anexo.id, id));
      expect(linha).toMatchObject({ dados: null, tamanho: bytes.byteLength, nome: 'foto.jpg', capturaId: null });
      const partes = await amb.ctx.db.select({ ordem: anexoParte.ordem, n: sql<number>`octet_length(${anexoParte.dados})` })
        .from(anexoParte).where(eq(anexoParte.anexoId, id)).orderBy(anexoParte.ordem);
      expect(partes.map((p) => [p.ordem, Number(p.n)])).toEqual([[0, TAMANHO_DA_PARTE], [1, TAMANHO_DA_PARTE], [2, 123]]);

      const lido = await anexos().ler(id);
      expect(lido?.mime).toBe('image/jpeg');
      expect(Buffer.compare(Buffer.from(lido!.bytes), Buffer.from(bytes))).toBe(0);
    }));

  it('lê também o formato antigo (arquivo inteiro na coluna dados)', () =>
    amb.isolado(async () => {
      await amb.ctx.db.insert(anexo).values({ id: 'antigo.pdf', mime: 'application/pdf', dados: Buffer.from([37, 80, 68, 70]) });
      expect(await anexos().ler('antigo.pdf')).toEqual({ mime: 'application/pdf', bytes: Buffer.from([37, 80, 68, 70]) });
      expect(await anexos().ler('nao-existe.pdf')).toBeNull();
    }));

  it('recusa formato não aceito, arquivo vazio e arquivo acima do parâmetro anexo_max_mb', () =>
    amb.isolado(async () => {
      await expect(anexos().salvar({ mime: 'image/gif', bytes: arquivo(10) })).rejects.toThrow('Formato não aceito');
      await expect(anexos().salvar({ mime: 'image/png', bytes: new Uint8Array() })).rejects.toThrow('Arquivo vazio');
      await amb.ctx.db.update(parametro).set({ valor: '1' }).where(eq(parametro.chave, 'anexo_max_mb'));
      await expect(anexos().salvar({ mime: 'image/png', bytes: arquivo(1024 * 1024 + 1) })).rejects.toThrow('Arquivo maior que 1 MB');
      await expect(anexos().salvar({ mime: 'image/png', bytes: arquivo(1024 * 1024) })).resolves.toMatch(/\.png$/);
    }));

  it('guarda a captura que trouxe o arquivo', () =>
    amb.isolado(async () => {
      const u = await amb.fx.usuarioNoBanco();
      const [c] = await amb.ctx.db.execute<{ id: string }>(sql`
        INSERT INTO captura (token_hash, usuario_id, expira_em) VALUES ('h-' || gen_random_uuid(), ${u.id}, now() + interval '15 minutes') RETURNING id`)
        .then((r) => r.rows);
      const id = await anexos().salvar({ mime: 'image/webp', bytes: arquivo(10) }, { capturaId: c.id });
      const [linha] = await amb.ctx.db.select({ capturaId: anexo.capturaId }).from(anexo).where(eq(anexo.id, id));
      expect(linha.capturaId).toBe(c.id);
    }));
});
