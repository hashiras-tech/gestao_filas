import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { definirEnv, foto, leitura, PUBLIC_URL_DE_TESTE, ServidorDeIaFalso, soEstasPendentes } from '../../../../../test/support/leitura-ia';
import { AssinadorDeAnexos } from '../../../../shared/application/portas/anexos';
import { LeituraDeFotos } from '../../../../shared/application/portas/captura-e-leitura';
import { CAMPOS_GUIA } from '../../domain/pedido';
import { ServidorDeIa } from '../portas/servidor-de-ia';
import { DespacharLeitura } from './despachar-leitura';
import { RetentarLeituras } from './retentar-leituras';

describe('Push e rotina de retentativa (integração)', () => {
  let amb: AmbienteDeTeste;
  let restaurar: () => void;
  const ia = new ServidorDeIaFalso();
  beforeAll(async () => {
    restaurar = definirEnv({ PUBLIC_URL: PUBLIC_URL_DE_TESTE });
    amb = await criarAmbiente([{ porta: ServidorDeIa, por: ia }]);
  });
  afterAll(async () => {
    await amb.fechar();
    restaurar();
  });
  beforeEach(() => ia.reiniciar());

  const nova = async () => {
    const anexoId = await foto(amb);
    return { anexoId, id: (await amb.get(LeituraDeFotos).solicitar(anexoId, null, null))! };
  };
  const despachar = (id: string) => amb.get(DespacharLeitura).executar(id);
  const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');

  describe('despachar (push)', () => {
    it('200 com resultado (síncrono): ENVIADA com 1 tentativa e já CONCLUIDA com a sugestão', () =>
      amb.isolado(async () => {
        const { id, anexoId } = await nova();
        ia.respostas.push({ tipo: 'RESULTADO', corpo: { status: 'CONCLUIDA', modelo: 'qwen:1', campos: { pacienteNome: { valor: 'Ana  Souza', confianca: 0.9 } } } });
        await despachar(id);

        const [p] = ia.pedidos;
        expect(p).toEqual({
          extracaoId: id,
          tipoDocumento: 'GUIA_ENCAMINHAMENTO_SUS',
          imagem: { url: expect.stringMatching(new RegExp(`^${PUBLIC_URL_DE_TESTE}/api/anexos/\\d+\\.[0-9a-f]{64}/${anexoId.replace('.', '\\.')}$`)), mime: 'image/png', tamanho: 11, validaPorSegundos: 3600 },
          camposEsperados: CAMPOS_GUIA,
          callback: { url: `${PUBLIC_URL_DE_TESTE}/api/ia/extracoes/${id}/resultado`, token: expect.stringMatching(/^[\w-]{43}$/) },
        });
        // URL da imagem assinada por 1 h.
        const assinatura = p.imagem.url.split('/').at(-2)!;
        expect(Number(assinatura.split('.')[0])).toBe(amb.relogio.agora().getTime() / 1000 + 3600);
        expect(amb.get(AssinadorDeAnexos).conferir(assinatura, anexoId)).toBe(true);

        const l = await leitura(amb, id);
        expect(l).toMatchObject({ status: 'CONCLUIDA', tentativas: 1, modelo: 'qwen:1', enviada_em: amb.relogio.agora(), erro: null });
        // Só o hash do token de retorno fica no banco.
        expect(l.callback_hash).toBe(sha256(p.callback.token));
        expect(l.sugestao).toMatchObject({ pacienteNome: { valor: 'Ana Souza', confianca: 0.9, valido: true } });
      }));

    it('202: fica ENVIADA aguardando o callback', () =>
      amb.isolado(async () => {
        const { id } = await nova();
        ia.respostas.push({ tipo: 'AGUARDAR' });
        await despachar(id);
        expect(await leitura(amb, id)).toMatchObject({ status: 'ENVIADA', tentativas: 1, sugestao: null });
      }));

    it('falha: volta a PENDENTE com o erro; cada envio gera um token de retorno novo', () =>
      amb.isolado(async () => {
        const { id } = await nova();
        ia.respostas.push(new Error('IA respondeu HTTP 503'));
        await despachar(id);
        const l1 = await leitura(amb, id);
        expect(l1).toMatchObject({ status: 'PENDENTE', tentativas: 1, erro: 'IA respondeu HTTP 503' });

        ia.respostas.push({ tipo: 'AGUARDAR' });
        await despachar(id);
        const l2 = await leitura(amb, id);
        expect(l2).toMatchObject({ status: 'ENVIADA', tentativas: 2 });
        expect(l2.callback_hash).not.toBe(l1.callback_hash);
        expect(l2.callback_hash).toBe(sha256(ia.pedidos[1].callback.token));
      }));

    it('3ª falha: ERRO (erro limitado a 300 caracteres)', () =>
      amb.isolado(async () => {
        const { id } = await nova();
        for (let i = 0; i < 3; i++) ia.respostas.push(new Error(`falha ${i} `.padEnd(400, 'x')));
        for (let i = 0; i < 3; i++) await despachar(id);
        const l = await leitura(amb, id);
        expect(l).toMatchObject({ status: 'ERRO', tentativas: 3 });
        expect(l.erro).toBe('falha 2 '.padEnd(300, 'x'));
        // Não sai mais de ERRO pelo push.
        await despachar(id);
        expect(ia.pedidos).toHaveLength(3);
      }));

    it('só despacha PENDENTE (ENVIADA/CONCLUIDA/ERRO ou id inexistente: nada)', () =>
      amb.isolado(async () => {
        const { id } = await nova();
        await amb.ctx.db.execute(sql`UPDATE extracao SET status = 'ENVIADA' WHERE id = ${id}`);
        await despachar(id);
        await despachar('00000000-0000-4000-8000-000000000000');
        expect(ia.pedidos).toHaveLength(0);
        expect(await leitura(amb, id)).toMatchObject({ status: 'ENVIADA', tentativas: 0 });
      }));

    it('sem IA_URL: não envia nem gasta tentativa', () =>
      amb.isolado(async () => {
        ia.reiniciar(false);
        const { id } = await nova();
        await despachar(id);
        expect(ia.pedidos).toHaveLength(0);
        expect(await leitura(amb, id)).toMatchObject({ status: 'PENDENTE', tentativas: 0, callback_hash: null });
      }));
  });

  describe('retentar (rotina de 5 em 5 min)', () => {
    const minutosAtras = (min: number) => new Date(amb.relogio.agora().getTime() - min * 60_000);
    const enviadaHa = async (id: string, min: number, tentativas: number) =>
      amb.ctx.db.execute(sql`UPDATE extracao SET status = 'ENVIADA', tentativas = ${tentativas}, enviada_em = ${minutosAtras(min)} WHERE id = ${id}`);

    it('ENVIADA há mais de 10 min: volta a PENDENTE, ou ERRO se esgotou as tentativas', () =>
      amb.isolado(async () => {
        ia.reiniciar(false);
        const [a, b, c] = [await nova(), await nova(), await nova()];
        await soEstasPendentes(amb, a.id, b.id, c.id);
        await enviadaHa(a.id, 11, 1);
        await enviadaHa(b.id, 11, 3);
        await enviadaHa(c.id, 9, 1);
        expect(await amb.get(RetentarLeituras).executar()).toEqual({ semRetorno: 2, redespachadas: 0 });
        expect(await leitura(amb, a.id)).toMatchObject({ status: 'PENDENTE', tentativas: 1, erro: 'Sem retorno da IA em 10 minutos' });
        expect(await leitura(amb, b.id)).toMatchObject({ status: 'ERRO', tentativas: 3, erro: 'Sem retorno da IA em 10 minutos' });
        expect(await leitura(amb, c.id)).toMatchObject({ status: 'ENVIADA', erro: null });
        expect(ia.pedidos).toHaveLength(0); // sem IA_URL não redespacha
      }));

    it('com IA_URL: redespacha as PENDENTES criadas há mais de 30 s, das mais antigas', () =>
      amb.isolado(async () => {
        const [velha, media, recente] = [await nova(), await nova(), await nova()];
        await soEstasPendentes(amb, velha.id, media.id, recente.id);
        await amb.ctx.db.execute(sql`UPDATE extracao SET criada_em = ${minutosAtras(5)} WHERE id = ${velha.id}`);
        await amb.ctx.db.execute(sql`UPDATE extracao SET criada_em = ${minutosAtras(1)} WHERE id = ${media.id}`);
        await amb.ctx.db.execute(sql`UPDATE extracao SET criada_em = ${new Date(amb.relogio.agora().getTime() - 10_000)} WHERE id = ${recente.id}`);
        expect(await amb.get(RetentarLeituras).executar()).toEqual({ semRetorno: 0, redespachadas: 2 });
        expect(ia.pedidos.map((p) => p.extracaoId)).toEqual([velha.id, media.id]);
        expect(await leitura(amb, recente.id)).toMatchObject({ status: 'PENDENTE', tentativas: 0 });
      }));
  });
});
