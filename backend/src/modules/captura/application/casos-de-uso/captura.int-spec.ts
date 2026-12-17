import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { foto, LeituraDeFotosFalsa, pdf, png } from '../../../../../test/support/captura';
import { FotosDaCaptura, LeituraDeFotos } from '../../../../shared/application/portas/captura-e-leitura';
import { ErroConflito, ErroNaoEncontrado, ErroSemPermissao, ErroValidacao } from '../../../../shared/domain/erros';
import { Permissao } from '../../../../shared/domain/permissoes';
import { CadastrarGuia } from '../../../guias/application/casos-de-uso/cadastrar-guia';
import { AbrirCaptura } from './abrir-captura';
import { ConsultarCaptura, EncerrarCaptura } from './acompanhar-captura';
import { InformarCapturaAoCelular, ReceberFotoDoCelular } from './celular';

const EXPIROU = 'Este link expirou ou foi encerrado. Gere um novo QR code no computador.';

describe('Captura de foto pelo celular (integração)', () => {
  let amb: AmbienteDeTeste;
  const leitura = new LeituraDeFotosFalsa();
  beforeAll(async () => (amb = await criarAmbiente([{ porta: LeituraDeFotos, por: leitura }])));
  afterAll(() => amb.fechar());
  beforeEach(() => leitura.limpar());

  const abrir = () => amb.get(AbrirCaptura);
  const receber = () => amb.get(ReceberFotoDoCelular);

  /** Usuário gravado (a captura tem FK para usuario) com as permissões dadas. */
  const usuario = async (p: Permissao[] = ['guia.cadastrar', 'guia.anexar']) => {
    const db = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR' });
    return amb.fx.usuario(p, { id: db.id, nome: db.nome });
  };
  /** Linha crua da captura (SQL cru devolve timestamp como texto: encerrada_em vira Date). */
  const linha = async (id: string): Promise<Record<string, unknown>> => {
    const [l] = (await amb.ctx.db.execute<Record<string, unknown>>(sql`SELECT * FROM captura WHERE id = ${id}`)).rows;
    return { ...l, encerrada_em: l.encerrada_em ? new Date(String(l.encerrada_em)) : null };
  };
  const imagensDaGuia = async (guiaId: string) =>
    (
      await amb.ctx.db.execute<{ anexo_id: string; descricao: string; origem: string; usuario: string }>(
        sql`SELECT anexo_id, descricao, origem, usuario FROM guia_anexo WHERE guia_id = ${guiaId} ORDER BY criado_em, id`,
      )
    ).rows;
  const guiaCadastrada = async () => {
    const r = await amb.get(CadastrarGuia).executar(amb.fx.usuario(['guia.cadastrar']), { campos: await amb.fx.camposDeGuia() });
    return { id: r.id, numero: (await amb.fx.guia(r.id)).numero };
  };
  /** Avança o relógio fixo durante `fn` (expiração de link). */
  const depoisDe = async (minutos: number, fn: () => Promise<void>) => {
    const antes = amb.relogio.instante;
    amb.relogio.instante = new Date(antes.getTime() + minutos * 60_000);
    try {
      await fn();
    } finally {
      amb.relogio.instante = antes;
    }
  };

  describe('abrir captura', () => {
    it('exige guia.cadastrar ou guia.anexar', () =>
      amb.isolado(async () => {
        await expect(abrir().executar(await usuario(['fila.ver']), {})).rejects.toBeInstanceOf(ErroSemPermissao);
        await expect(abrir().executar(await usuario(['guia.anexar']), {})).resolves.toMatchObject({ maxArquivos: 10 });
        await expect(abrir().executar(await usuario(['guia.cadastrar']), {})).resolves.toMatchObject({ maxArquivos: 10 });
      }));

    it('guia inexistente (ou id inválido): 404', () =>
      amb.isolado(async () => {
        const u = await usuario();
        await expect(abrir().executar(u, { guiaId: randomUUID() })).rejects.toThrow(new ErroNaoEncontrado('Guia não encontrada'));
        await expect(abrir().executar(u, { guiaId: 'abc' })).rejects.toThrow(new ErroNaoEncontrado('Guia não encontrada'));
      }));

    it('token de 256 bits em base64url; no banco só o hash SHA-256; validade pelo parâmetro; auditada', () =>
      amb.isolado(async () => {
        await amb.fx.parametro('captura_validade_min', '30');
        const u = await usuario();
        const c = await abrir().executar(u, {});
        expect(c).toEqual({
          id: expect.any(String),
          token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
          caminho: `/captura/${c.token}`,
          expiraEm: new Date('2026-12-14T15:30:00Z'),
          maxArquivos: 10,
        });
        const l = await linha(c.id);
        expect(l.token_hash).toBe(createHash('sha256').update(c.token).digest('hex'));
        expect(JSON.stringify(l)).not.toContain(c.token);
        expect(l).toMatchObject({ usuario_id: u.id, guia_id: null, encerrada_em: null });
        const [a] = await amb.fx.auditorias('captura', c.id);
        expect(a).toMatchObject({ acao: 'CRIAR', usuarioId: u.id, resumo: 'Abriu captura de foto pelo celular' });
      }));

    it('para guia existente; validade padrão de 15 minutos', () =>
      amb.isolado(async () => {
        const g = await guiaCadastrada();
        const c = await abrir().executar(await usuario(), { guiaId: g.id });
        expect(c.expiraEm).toEqual(new Date('2026-12-14T15:15:00Z'));
        expect((await linha(c.id)).guia_id).toBe(g.id);
        const [a] = await amb.fx.auditorias('captura', c.id);
        expect(a.resumo).toBe('Abriu captura de foto pelo celular para guia existente');
      }));

    it('uma aberta por usuário: abrir outra encerra as anteriores dele (e não as de outros)', () =>
      amb.isolado(async () => {
        const [u, outro] = [await usuario(), await usuario()];
        const c1 = await abrir().executar(u, {});
        const deOutro = await abrir().executar(outro, {});
        const c2 = await abrir().executar(u, {});
        expect((await linha(c1.id)).encerrada_em).toEqual(amb.relogio.agora());
        expect((await linha(c2.id)).encerrada_em).toBeNull();
        expect((await linha(deOutro.id)).encerrada_em).toBeNull();
        await expect(receber().executar(c1.token, foto(), null)).rejects.toThrow(new ErroConflito(EXPIROU));
      }));
  });

  describe('situação no computador', () => {
    it('só o dono vê; arquivos com URL assinada e a leitura da IA', () =>
      amb.isolado(async () => {
        const u = await usuario();
        const c = await abrir().executar(u, {});
        await receber().executar(c.token, foto('a.jpg'), null);
        const s0 = await amb.get(ConsultarCaptura).executar(u, c.id);
        const anexoId = s0.arquivos[0].anexoId;
        leitura.situacoes.set(anexoId, { id: 'l1', status: 'CONCLUIDA', sugestao: { nome: 'MARIA' }, erro: null, modelo: 'gemma' });

        const s = await amb.get(ConsultarCaptura).executar(u, c.id);
        expect(s).toEqual({
          id: c.id,
          guiaId: null,
          expiraEm: c.expiraEm,
          encerradaEm: null,
          maxArquivos: 10,
          ativa: true,
          arquivos: [
            {
              anexoId,
              mime: 'image/jpeg',
              tamanho: foto().bytes.byteLength,
              nome: 'a.jpg',
              criadoEm: expect.any(Date),
              url: expect.stringMatching(new RegExp(`^/api/anexos/\\d+\\.[0-9a-f]{64}/${anexoId.replace('.', '\\.')}$`)),
              leituraIa: { id: 'l1', status: 'CONCLUIDA', sugestao: { nome: 'MARIA' }, erro: null, modelo: 'gemma' },
            },
          ],
        });

        const outro = await usuario();
        await expect(amb.get(ConsultarCaptura).executar(outro, c.id)).rejects.toThrow(new ErroNaoEncontrado('Captura não encontrada'));
        await expect(amb.get(ConsultarCaptura).executar(u, 'x')).rejects.toThrow(new ErroNaoEncontrado('Captura não encontrada'));
        await expect(amb.get(ConsultarCaptura).executar(u, randomUUID())).rejects.toThrow(new ErroNaoEncontrado('Captura não encontrada'));
      }));

    it('deixa de estar ativa quando expira (relógio)', () =>
      amb.isolado(async () => {
        const u = await usuario();
        const c = await abrir().executar(u, {});
        await depoisDe(15, async () => {
          expect((await amb.get(ConsultarCaptura).executar(u, c.id)).ativa).toBe(false);
        });
      }));

    it('encerrar: só o dono; o link deixa de valer; idempotente', () =>
      amb.isolado(async () => {
        const u = await usuario();
        const c = await abrir().executar(u, {});
        await expect(amb.get(EncerrarCaptura).executar(await usuario(), c.id)).resolves.toEqual({ ok: true });
        expect((await linha(c.id)).encerrada_em).toBeNull();

        await expect(amb.get(EncerrarCaptura).executar(u, c.id)).resolves.toEqual({ ok: true });
        expect((await amb.get(ConsultarCaptura).executar(u, c.id)).ativa).toBe(false);
        await expect(amb.get(EncerrarCaptura).executar(u, c.id)).resolves.toEqual({ ok: true });
        expect((await amb.fx.auditorias('captura', c.id)).map((a) => a.resumo)).toEqual([
          'Abriu captura de foto pelo celular',
          'Encerrou captura de foto pelo celular',
        ]);
        await expect(amb.get(EncerrarCaptura).executar(u, 'x')).rejects.toThrow(new ErroNaoEncontrado('Captura não encontrada'));
      }));
  });

  describe('página pública do celular', () => {
    it('mostra validade, quem enviou, a guia e quantas fotos cabem', () =>
      amb.isolado(async () => {
        await amb.fx.parametro('anexo_max_mb', '20');
        const u = await usuario();
        const g = await guiaCadastrada();
        const c = await abrir().executar(u, { guiaId: g.id });
        await receber().executar(c.token, foto(), null);
        await expect(amb.get(InformarCapturaAoCelular).executar(c.token)).resolves.toEqual({
          ativa: true,
          expiraEm: c.expiraEm,
          enviadoPor: u.nome,
          guiaNumero: g.numero,
          recebidos: 1,
          restantes: 9,
          maxMb: 20,
        });
        await depoisDe(16, async () => {
          expect((await amb.get(InformarCapturaAoCelular).executar(c.token)).ativa).toBe(false);
        });
      }));

    it('link inválido: formato errado ou token desconhecido', () =>
      amb.isolado(async () => {
        const info = amb.get(InformarCapturaAoCelular);
        await expect(info.executar('curto')).rejects.toThrow(new ErroNaoEncontrado('Link inválido'));
        await expect(info.executar('a'.repeat(43))).rejects.toThrow(new ErroNaoEncontrado('Link inválido'));
      }));
  });

  describe('receber foto do celular', () => {
    it('grava o arquivo original ligado à captura, conta e guarda o IP do celular', () =>
      amb.isolado(async () => {
        const c = await abrir().executar(await usuario(), {});
        await expect(receber().executar(c.token, foto(), '200.1.2.3')).resolves.toEqual({ ok: true, recebidos: 1, restantes: 9 });
        await expect(receber().executar(c.token, png(), '200.9.9.9')).resolves.toEqual({ ok: true, recebidos: 2, restantes: 8 });
        const anexos = (
          await amb.ctx.db.execute<{ mime: string; tamanho: number }>(sql`SELECT mime, tamanho FROM anexo WHERE captura_id = ${c.id} ORDER BY mime`)
        ).rows;
        expect(anexos).toEqual([
          { mime: 'image/jpeg', tamanho: foto().bytes.byteLength },
          { mime: 'image/png', tamanho: png().bytes.byteLength },
        ]);
        expect((await linha(c.id)).ip_celular).toBe('200.1.2.3'); // o primeiro que enviou
      }));

    it('expirada (relógio avançado): 409', () =>
      amb.isolado(async () => {
        const c = await abrir().executar(await usuario(), {});
        await depoisDe(15, async () => {
          await expect(receber().executar(c.token, foto(), null)).rejects.toThrow(new ErroConflito(EXPIROU));
        });
        await expect(receber().executar(c.token, foto(), null)).resolves.toMatchObject({ recebidos: 1 });
      }));

    it('encerrada no computador: 409', () =>
      amb.isolado(async () => {
        const u = await usuario();
        const c = await abrir().executar(u, {});
        await amb.get(EncerrarCaptura).executar(u, c.id);
        await expect(receber().executar(c.token, foto(), null)).rejects.toThrow(new ErroConflito(EXPIROU));
      }));

    it('limite de arquivos por captura: 409 e nada gravado', () =>
      amb.isolado(async () => {
        const c = await abrir().executar(await usuario(), {});
        await amb.ctx.db.execute(sql`UPDATE captura SET max_arquivos = 2 WHERE id = ${c.id}`);
        await receber().executar(c.token, foto(), null);
        await expect(receber().executar(c.token, foto(), null)).resolves.toEqual({ ok: true, recebidos: 2, restantes: 0 });
        await expect(receber().executar(c.token, foto(), null)).rejects.toThrow(new ErroConflito('Limite de 2 arquivos por captura atingido'));
        const [{ n }] = (await amb.ctx.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM anexo WHERE captura_id = ${c.id}`)).rows;
        expect(n).toBe(2);
      }));

    it('token inválido ou desconhecido: 404 "Link inválido"; sem arquivo: 400', () =>
      amb.isolado(async () => {
        await expect(receber().executar('nao-e-token', foto(), null)).rejects.toThrow(new ErroNaoEncontrado('Link inválido'));
        await expect(receber().executar('A'.repeat(43), foto(), null)).rejects.toThrow(new ErroNaoEncontrado('Link inválido'));
        const c = await abrir().executar(await usuario(), {});
        await expect(receber().executar(c.token, null, null)).rejects.toThrow(new ErroValidacao('Envie a foto no campo "arquivo"'));
      }));

    it('formato não aceito: 400 e nada gravado', () =>
      amb.isolado(async () => {
        const c = await abrir().executar(await usuario(), {});
        const html = { mime: 'application/octet-stream', bytes: new Uint8Array(Buffer.from('<html>')), nome: 'x.png' };
        await expect(receber().executar(c.token, html, null)).rejects.toThrow(new ErroValidacao('Formato não aceito: envie JPG, PNG, WEBP ou PDF'));
        expect((await amb.get(InformarCapturaAoCelular).executar(c.token)).recebidos).toBe(0);
        expect(await amb.fx.auditorias('captura', c.id)).toHaveLength(1);
      }));

    it('captura com guia: a foto vira imagem da guia (CELULAR) e não vai para a leitura da IA', () =>
      amb.isolado(async () => {
        const u = await usuario();
        const g = await guiaCadastrada();
        const c = await abrir().executar(u, { guiaId: g.id });
        await receber().executar(c.token, foto(), null);
        const [img] = await imagensDaGuia(g.id);
        expect(img).toEqual({ anexo_id: expect.stringMatching(/\.jpg$/), descricao: 'Foto pelo celular', origem: 'CELULAR', usuario: u.nome });
        expect(leitura.solicitados).toEqual([]);
        expect(leitura.despachados).toEqual([]);
      }));

    it('captura sem guia: imagem vai para a leitura da IA, despachada depois do commit', () =>
      amb.isolado(async () => {
        const u = await usuario();
        const c = await abrir().executar(u, {});
        await receber().executar(c.token, foto(), null);
        const [{ anexoId }] = (await amb.get(ConsultarCaptura).executar(u, c.id)).arquivos;
        expect(leitura.solicitados).toEqual([{ anexoId, capturaId: c.id, usuarioId: u.id }]);
        expect(leitura.despachados).toEqual([`leitura-${anexoId}`]);
      }));

    it('PDF não dispara leitura; leitura desligada não despacha', () =>
      amb.isolado(async () => {
        const c = await abrir().executar(await usuario(), {});
        await receber().executar(c.token, pdf(), null);
        expect(leitura.solicitados).toEqual([]);
        leitura.ativa = false;
        await receber().executar(c.token, foto(), null);
        expect(leitura.despachados).toEqual([]);
      }));

    it('falha ao gravar: nada é despachado para a IA', () =>
      amb.isolado(async () => {
        const c = await abrir().executar(await usuario(), {});
        await amb.ctx.db.execute(sql`UPDATE captura SET max_arquivos = 0 WHERE id = ${c.id}`);
        await expect(receber().executar(c.token, foto(), null)).rejects.toBeInstanceOf(ErroConflito);
        expect(leitura.despachados).toEqual([]);
      }));

    it('auditada em nome do dono da captura, com o IP do celular', () =>
      amb.isolado(async () => {
        const u = await usuario();
        const g = await guiaCadastrada();
        const c = await abrir().executar(u, { guiaId: g.id });
        await receber().executar(c.token, foto(), '200.1.2.3');
        const [, a] = await amb.fx.auditorias('captura', c.id);
        expect(a).toMatchObject({
          acao: 'CRIAR',
          usuarioId: u.id,
          usuarioNome: u.nome,
          ip: '200.1.2.3',
          resumo: `Foto recebida pelo celular (0 KB, guia ${g.numero})`,
          depois: { anexoId: expect.stringMatching(/\.jpg$/), mime: 'image/jpeg', tamanho: foto().bytes.byteLength },
        });
      }));
  });

  describe('fotos entram na guia ao cadastrar (capturaId)', () => {
    it('liga as fotos à guia nova, depois da guia digitalizada; marca a guia e encerra a captura', () =>
      amb.isolado(async () => {
        const u = await usuario();
        const c = await abrir().executar(u, {});
        await receber().executar(c.token, foto('1.jpg'), null);
        await receber().executar(c.token, png('2.png'), null);

        const r = await amb.get(CadastrarGuia).executar(u, { campos: await amb.fx.camposDeGuia(), anexo: pdf(), capturaId: c.id });
        const imgs = await imagensDaGuia(r.id);
        expect(imgs.map((i) => [i.descricao, i.origem, i.usuario])).toEqual([
          ['Guia digitalizada', 'UPLOAD', u.nome],
          ['Foto pelo celular', 'CELULAR', u.nome],
          ['Foto pelo celular', 'CELULAR', u.nome],
        ]);
        expect((await linha(c.id)).guia_id).toBe(r.id);
        expect((await linha(c.id)).encerrada_em).toEqual(amb.relogio.agora());
        const [a] = await amb.fx.auditorias('guia', r.id);
        expect(a.depois).toMatchObject({ anexo: true, fotosCelular: 2 });
        await expect(receber().executar(c.token, foto(), null)).rejects.toThrow(new ErroConflito(EXPIROU));
      }));

    it('captura de outro usuário: 404 e o cadastro inteiro é desfeito', () =>
      amb.isolado(async () => {
        const [u, outro] = [await usuario(), await usuario()];
        const c = await abrir().executar(outro, {});
        await receber().executar(c.token, foto(), null);
        const campos = await amb.fx.camposDeGuia();

        await expect(amb.get(CadastrarGuia).executar(u, { campos, anexo: pdf(), capturaId: c.id })).rejects.toThrow(
          new ErroNaoEncontrado('Captura não encontrada'),
        );
        const [{ n }] = (
          await amb.ctx.db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM guia g JOIN paciente p ON p.id = g.paciente_id WHERE p.cpf = ${campos.cpf}`)
        ).rows;
        expect(n).toBe(0);
        expect(await linha(c.id)).toMatchObject({ guia_id: null, encerrada_em: null });
      }));

    it('captura que já tem guia ou id inválido: 404', () =>
      amb.isolado(async () => {
        const u = await usuario();
        const g = await guiaCadastrada();
        const c = await abrir().executar(u, { guiaId: g.id });
        const cadastrar = async (capturaId: string) =>
          amb.get(CadastrarGuia).executar(u, { campos: await amb.fx.camposDeGuia(), capturaId });
        await expect(cadastrar(c.id)).rejects.toThrow(new ErroNaoEncontrado('Captura não encontrada'));
        await expect(cadastrar('nao-e-uuid')).rejects.toThrow(new ErroNaoEncontrado('Captura não encontrada'));
      }));

    it('sem fotos: guia cadastrada com fotosCelular 0 e captura encerrada', () =>
      amb.isolado(async () => {
        const u = await usuario();
        const c = await abrir().executar(u, {});
        const r = await amb.get(CadastrarGuia).executar(u, { campos: await amb.fx.camposDeGuia(), capturaId: c.id });
        expect(await imagensDaGuia(r.id)).toEqual([]);
        expect((await amb.fx.auditorias('guia', r.id))[0].depois).toMatchObject({ anexo: false, fotosCelular: 0 });
        expect((await linha(c.id)).guia_id).toBe(r.id);
      }));
  });

  it('encerrarDoUsuario: encerra todas as capturas abertas do usuário, e só dele', () =>
    amb.isolado(async () => {
      const [u, outro] = [await usuario(), await usuario()];
      const c = await abrir().executar(u, {});
      const deOutro = await abrir().executar(outro, {});
      await amb.get(FotosDaCaptura).encerrarDoUsuario(u.id);
      expect((await linha(c.id)).encerrada_em).toEqual(amb.relogio.agora());
      expect((await linha(deOutro.id)).encerrada_em).toBeNull();
      await expect(receber().executar(c.token, foto(), null)).rejects.toThrow(new ErroConflito(EXPIROU));
    }));
});
