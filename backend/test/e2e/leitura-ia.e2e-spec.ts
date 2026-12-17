import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import request from 'supertest';
import { LeituraDeFotos } from '../../src/shared/application/portas/captura-e-leitura';
import { UnidadeDeTrabalho } from '../../src/shared/application/portas/unidade-de-trabalho';
import * as t from '../../src/shared/infrastructure/database/schema';
import { AmbienteDeTeste, criarAmbiente } from '../support/app-de-teste';
import { BYTES_DA_FOTO, definirEnv, foto, IA_TOKEN_DE_TESTE, PUBLIC_URL_DE_TESTE } from '../support/leitura-ia';

/**
 * Fluxo HTTP da leitura por IA no modo pull (docs/ia-contrato.md):
 * foto + leitura PENDENTE -> IA puxa o pedido -> baixa a imagem pela URL assinada -> manda o retorno -> sugestão gravada.
 * Fora da transação de teste: dados únicos; a leitura nasce "antiga" para ser a próxima da fila.
 */
describe('HTTP: leitura da foto pela IA local (e2e)', () => {
  let amb: AmbienteDeTeste;
  let http: ReturnType<typeof request>;
  let restaurar: () => void;
  let jwt: string;
  let usuarioId: number;

  beforeAll(async () => {
    restaurar = definirEnv({ IA_TOKEN: IA_TOKEN_DE_TESTE, PUBLIC_URL: PUBLIC_URL_DE_TESTE, IA_URL: undefined });
    amb = await criarAmbiente();
    http = request(amb.app.getHttpServer());
    const login = `e2e.leitura.ia.${randomBytes(3).toString('hex')}`;
    usuarioId = (await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR', login })).id;
    jwt = (await http.post('/api/auth/login').send({ login, senha: 'senha-forte-123' }).expect(200)).body.token;
  });
  afterAll(async () => {
    await amb.fechar();
    restaurar();
  });

  const semBase = (url: string) => {
    expect(url.startsWith(`${PUBLIC_URL_DE_TESTE}/api/`)).toBe(true);
    return url.slice(PUBLIC_URL_DE_TESTE.length);
  };
  const novaLeitura = () =>
    amb.get(UnidadeDeTrabalho).executar(async () => {
      const anexoId = await foto(amb);
      const id = (await amb.get(LeituraDeFotos).solicitar(anexoId, null, usuarioId))!;
      await amb.ctx.db.execute(sql`UPDATE extracao SET criada_em = '1970-01-01' WHERE id = ${id}`);
      return { id, anexoId };
    });

  it('IA puxa o pedido, baixa a imagem, devolve o resultado e a sugestão fica gravada', async () => {
    const { id, anexoId } = await novaLeitura();

    const r = await http.get('/api/ia/extracoes/proxima').set('Authorization', `Bearer ${IA_TOKEN_DE_TESTE}`).expect(200);
    const pedido = r.body;
    expect(pedido).toMatchObject({
      extracaoId: id,
      tipoDocumento: 'GUIA_ENCAMINHAMENTO_SUS',
      imagem: { mime: 'image/png', tamanho: BYTES_DA_FOTO.length, validaPorSegundos: 3600 },
      callback: { url: `${PUBLIC_URL_DE_TESTE}/api/ia/extracoes/${id}/resultado`, token: expect.any(String) },
    });
    expect(r.headers['cache-control']).toBe('no-store');

    // Imagem pelo link assinado, sem autenticação.
    const img = await http.get(semBase(pedido.imagem.url)).buffer(true).expect(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect([...img.body]).toEqual([...BYTES_DA_FOTO]);
    expect(pedido.imagem.url.endsWith(`/${anexoId}`)).toBe(true);

    const retorno = semBase(pedido.callback.url);
    const campos = {
      pacienteNome: { valor: 'Paciente E2E', confianca: 0.96 },
      cpf: { valor: '529.982.247-25', confianca: 0.9 },
      dataSolicitacao: { valor: '01/12/2026', confianca: 0.95 },
    };
    const err = await http.post(retorno).set('Authorization', 'Bearer token-errado').send({ campos }).expect(401);
    expect(err.body).toEqual({ statusCode: 401, message: 'Token de retorno inválido' });
    await http
      .post(retorno)
      .set('Authorization', `Bearer ${pedido.callback.token}`)
      .send({ status: 'CONCLUIDA', modelo: 'simulador:1', campos })
      .expect(200, { ok: true });
    await http.post(retorno).set('Authorization', `Bearer ${pedido.callback.token}`).send({ campos }).expect(200, { ok: true, jaConcluida: true });

    const situacao = (await amb.get(LeituraDeFotos).situacaoPorAnexo([anexoId])).get(anexoId);
    expect(situacao).toMatchObject({ id, status: 'CONCLUIDA', modelo: 'simulador:1', erro: null });
    expect(situacao?.sugestao).toMatchObject({
      pacienteNome: { valor: 'Paciente E2E', confianca: 0.96, valido: true },
      cpf: { valor: '52998224725', valido: true },
      dataSolicitacao: { valor: '2026-12-01', valido: true },
    });
    const [aud] = await amb.fx.auditorias('extracao', id);
    expect(aud).toMatchObject({ acao: 'CRIAR', usuarioNome: 'IA local', usuarioId });
  });

  it('pull só aceita o IA_TOKEN: sem token, token errado, JWT de sessão ou token gf_ = 401', async () => {
    const { id } = await novaLeitura();
    for (const auth of [undefined, 'Bearer errado', `Bearer ${jwt}`, `Bearer gf_${'a'.repeat(40)}`]) {
      const req = http.get('/api/ia/extracoes/proxima');
      const r = await (auth ? req.set('Authorization', auth) : req).expect(401);
      expect(r.body).toEqual({ statusCode: 401, message: 'Token da IA inválido' });
    }
    // Nada foi reservado; limpa para não sobrar na fila.
    const [l] = (await amb.ctx.db.execute<{ status: string }>(sql`SELECT status FROM extracao WHERE id = ${id}`)).rows;
    expect(l.status).toBe('PENDENTE');
    await amb.ctx.db.execute(sql`UPDATE extracao SET status = 'ERRO' WHERE id = ${id}`);
  });

  it('retorno: id inválido ou inexistente = 404; sem "campos" = 400', async () => {
    const r404 = await http.post('/api/ia/extracoes/abc/resultado').set('Authorization', 'Bearer x').send({}).expect(404);
    expect(r404.body).toEqual({ statusCode: 404, message: 'Extração não encontrada' });
    await http.post('/api/ia/extracoes/00000000-0000-4000-8000-000000000000/resultado').set('Authorization', 'Bearer x').send({}).expect(404);

    await novaLeitura();
    const p = (await http.get('/api/ia/extracoes/proxima').set('Authorization', `Bearer ${IA_TOKEN_DE_TESTE}`).expect(200)).body;
    const r400 = await http.post(semBase(p.callback.url)).set('Authorization', `Bearer ${p.callback.token}`).send({ status: 'CONCLUIDA' }).expect(400);
    expect(r400.body).toEqual({ statusCode: 400, message: 'Resultado sem "campos"' });
    await http.post(semBase(p.callback.url)).set('Authorization', `Bearer ${p.callback.token}`).send({ status: 'ERRO', erro: 'Imagem desfocada' }).expect(200, { ok: true });
  });

  it('POST /leituras: foto de captura do próprio usuário = 201 {id}; de outro = 404; sem login = 401', async () => {
    const outro = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR' });
    const anexoDe = (dono: number) =>
      amb.get(UnidadeDeTrabalho).executar(async () => {
        const [c] = await amb.ctx.db
          .insert(t.captura)
          .values({ tokenHash: randomBytes(16).toString('hex'), usuarioId: dono, expiraEm: new Date(Date.now() + 3600_000) })
          .returning({ id: t.captura.id });
        return foto(amb, c.id);
      });
    const meu = await anexoDe(usuarioId);
    const r = await http.post('/api/leituras').set('Authorization', `Bearer ${jwt}`).send({ anexoId: meu }).expect(201);
    expect(r.body).toEqual({ id: expect.any(String) });
    await amb.ctx.db.execute(sql`UPDATE extracao SET status = 'ERRO' WHERE id = ${r.body.id}`);

    const alheio = await http.post('/api/leituras').set('Authorization', `Bearer ${jwt}`).send({ anexoId: await anexoDe(outro.id) }).expect(404);
    expect(alheio.body).toEqual({ statusCode: 404, message: 'Imagem não encontrada' });
    await http.post('/api/leituras').send({ anexoId: meu }).expect(401);
  });
});
