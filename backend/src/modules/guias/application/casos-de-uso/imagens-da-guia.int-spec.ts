import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { foto, pdf, png } from '../../../../../test/support/captura';
import { ArmazenamentoDeAnexos } from '../../../../shared/application/portas/anexos';
import { ErroNaoEncontrado, ErroSemPermissao, ErroValidacao } from '../../../../shared/domain/erros';
import { AbrirGuia } from '../../../fila/application/casos-de-uso/abrir-guia';
import { CadastrarGuia } from './cadastrar-guia';
import { AdicionarImagemDaGuia, RemoverImagemDaGuia } from './imagens-da-guia';

describe('Imagens da guia (integração)', () => {
  let amb: AmbienteDeTeste;
  beforeAll(async () => (amb = await criarAmbiente()));
  afterAll(() => amb.fechar());

  const adicionar = () => amb.get(AdicionarImagemDaGuia);
  const remover = () => amb.get(RemoverImagemDaGuia);
  const anexador = () => amb.fx.usuario(['guia.anexar'], { nome: 'Ana Anexadora' });
  const guia = async (anexo = false) => {
    const r = await amb.get(CadastrarGuia).executar(amb.fx.usuario(['guia.cadastrar'], { nome: 'Digitadora' }), {
      campos: await amb.fx.camposDeGuia(),
      anexo: anexo ? pdf() : null,
    });
    return { id: r.id, numero: (await amb.fx.guia(r.id)).numero };
  };
  const imagens = async (guiaId: string) =>
    (
      await amb.ctx.db.execute<{ id: string; anexo_id: string; descricao: string | null; origem: string; usuario: string }>(
        sql`SELECT id, anexo_id, descricao, origem, usuario FROM guia_anexo WHERE guia_id = ${guiaId} ORDER BY criado_em, id`,
      )
    ).rows;

  describe('adicionar', () => {
    it('grava o arquivo, liga à guia (UPLOAD) e audita', () =>
      amb.isolado(async () => {
        const g = await guia();
        const r = await adicionar().executar(anexador(), g.id, { arquivo: foto('frente.jpg'), descricao: '  Laudo  ' });
        expect(r).toEqual({ id: expect.any(String), anexoId: expect.stringMatching(/\.jpg$/) });
        expect(await imagens(g.id)).toEqual([{ id: r.id, anexo_id: r.anexoId, descricao: 'Laudo', origem: 'UPLOAD', usuario: 'Ana Anexadora' }]);
        expect(await amb.get(ArmazenamentoDeAnexos).ler(r.anexoId)).toEqual({ mime: 'image/jpeg', bytes: Buffer.from(foto().bytes) });
        const [a] = await amb.fx.auditorias('guia_anexo', g.id);
        expect(a).toMatchObject({
          acao: 'CRIAR',
          resumo: `Anexou imagem à guia ${g.numero} (0 KB)`,
          depois: { anexoId: r.anexoId, mime: 'image/jpeg', tamanho: foto().bytes.byteLength, descricao: 'Laudo' },
        });
      }));

    it('exige guia.anexar ou guia.cadastrar', () =>
      amb.isolado(async () => {
        const g = await guia();
        await expect(adicionar().executar(amb.fx.usuario(['fila.ver']), g.id, { arquivo: foto() })).rejects.toBeInstanceOf(ErroSemPermissao);
        await expect(adicionar().executar(amb.fx.usuario(['guia.cadastrar']), g.id, { arquivo: png() })).resolves.toHaveProperty('anexoId');
      }));

    it('guia inexistente: 404; sem arquivo ou formato não aceito: 400 (nada gravado)', () =>
      amb.isolado(async () => {
        await expect(adicionar().executar(anexador(), randomUUID(), { arquivo: foto() })).rejects.toThrow(new ErroNaoEncontrado('Guia não encontrada'));
        await expect(adicionar().executar(anexador(), 'x', { arquivo: foto() })).rejects.toThrow(new ErroNaoEncontrado('Guia não encontrada'));
        const g = await guia();
        await expect(adicionar().executar(anexador(), g.id, { arquivo: null })).rejects.toThrow(new ErroValidacao('Envie a foto no campo "arquivo"'));
        const texto = { mime: 'application/octet-stream', bytes: new Uint8Array([60, 104]), nome: 'a.png' };
        await expect(adicionar().executar(anexador(), g.id, { arquivo: texto })).rejects.toThrow(
          new ErroValidacao('Formato não aceito: envie JPG, PNG, WEBP ou PDF'),
        );
        await amb.fx.parametro('anexo_max_mb', '1');
        const grande = { mime: 'application/pdf', bytes: new Uint8Array(Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(1024 * 1024)])) };
        await expect(adicionar().executar(anexador(), g.id, { arquivo: grande })).rejects.toThrow(new ErroValidacao('Arquivo maior que 1 MB'));
        expect(await imagens(g.id)).toEqual([]);
      }));
  });

  describe('remover', () => {
    it('tira a imagem da guia e audita EXCLUIR com o antes', () =>
      amb.isolado(async () => {
        const g = await guia();
        const r = await adicionar().executar(anexador(), g.id, { arquivo: foto(), descricao: 'Verso' });
        await expect(remover().executar(anexador(), g.id, r.id)).resolves.toEqual({ ok: true });
        expect(await imagens(g.id)).toEqual([]);
        const [, a] = await amb.fx.auditorias('guia_anexo', g.id);
        expect(a).toMatchObject({
          acao: 'EXCLUIR',
          resumo: 'Removeu imagem da guia',
          antes: { id: r.id, anexoId: r.anexoId, descricao: 'Verso', origem: 'UPLOAD' },
        });
      }));

    it('exige guia.anexar (guia.cadastrar não basta)', () =>
      amb.isolado(async () => {
        const g = await guia();
        const r = await adicionar().executar(anexador(), g.id, { arquivo: foto() });
        await expect(remover().executar(amb.fx.usuario(['guia.cadastrar']), g.id, r.id)).rejects.toBeInstanceOf(ErroSemPermissao);
      }));

    it('inexistente, de outra guia ou id inválido: 404 "Anexo não encontrado"', () =>
      amb.isolado(async () => {
        const [g, outra] = [await guia(), await guia()];
        const r = await adicionar().executar(anexador(), g.id, { arquivo: foto() });
        const erro = new ErroNaoEncontrado('Anexo não encontrado');
        await expect(remover().executar(anexador(), outra.id, r.id)).rejects.toThrow(erro);
        await expect(remover().executar(anexador(), g.id, randomUUID())).rejects.toThrow(erro);
        await expect(remover().executar(anexador(), g.id, r.anexoId)).rejects.toThrow(erro); // é o id da linha, não do arquivo
        await expect(remover().executar(anexador(), 'x', r.id)).rejects.toThrow(new ErroNaoEncontrado('Guia não encontrada'));
        expect(await imagens(g.id)).toHaveLength(1);
      }));
  });

  it('cadastrar com anexo: o arquivo vira a 1ª imagem ("Guia digitalizada", UPLOAD) além do anexo_url', () =>
    amb.isolado(async () => {
      const g = await guia(true);
      const [img] = await imagens(g.id);
      expect(img).toMatchObject({ descricao: 'Guia digitalizada', origem: 'UPLOAD', usuario: 'Digitadora' });
      expect((await amb.fx.guia(g.id)).anexoUrl).toBe(`anexo:${img.anexo_id}`);
    }));

  it('cadastrar com MIME fora da lista: 400 antes de gravar', () =>
    amb.isolado(async () => {
      const campos = await amb.fx.camposDeGuia();
      const anexo = { mime: 'application/octet-stream', bytes: new Uint8Array([1, 2]) };
      await expect(amb.get(CadastrarGuia).executar(amb.fx.usuario(['guia.cadastrar']), { campos, anexo })).rejects.toThrow(
        new ErroValidacao('Anexo deve ser PNG, JPG, WEBP ou PDF'),
      );
    }));

  it('detalhe da guia traz as imagens em ordem, com metadados e URL assinada', () =>
    amb.isolado(async () => {
      const g = await guia(true);
      await adicionar().executar(anexador(), g.id, { arquivo: foto('frente.jpg'), descricao: 'Frente' });
      await adicionar().executar(anexador(), g.id, { arquivo: png('verso.png') });
      const d = await amb.get(AbrirGuia).executar(amb.fx.usuario(['paciente.ver']), g.id);
      expect(d.anexos).toEqual([
        expect.objectContaining({ descricao: 'Guia digitalizada', origem: 'UPLOAD', usuario: 'Digitadora', mime: 'application/pdf', nome: 'guia.pdf' }),
        expect.objectContaining({ descricao: 'Frente', usuario: 'Ana Anexadora', mime: 'image/jpeg', nome: 'frente.jpg', tamanho: foto().bytes.byteLength }),
        expect.objectContaining({ descricao: null, mime: 'image/png', nome: 'verso.png' }),
      ]);
      for (const a of d.anexos) {
        expect(Object.keys(a).sort()).toEqual(['anexoId', 'criadoEm', 'descricao', 'id', 'mime', 'nome', 'origem', 'tamanho', 'url', 'usuario']);
        expect(a.url).toMatch(new RegExp(`^/api/anexos/\\d+\\.[0-9a-f]{64}/${a.anexoId.replace('.', '\\.')}$`));
        expect(a.criadoEm).toBeInstanceOf(Date);
      }
    }));

  it('detalhe de guia sem imagens: anexos vazio', () =>
    amb.isolado(async () => {
      const g = await guia();
      expect((await amb.get(AbrirGuia).executar(amb.fx.usuario(['paciente.ver']), g.id)).anexos).toEqual([]);
    }));
});
