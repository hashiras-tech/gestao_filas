import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { definirEnv, foto, IA_TOKEN_DE_TESTE, leitura, PUBLIC_URL_DE_TESTE, soEstasPendentes } from '../../../../../test/support/leitura-ia';
import { LeituraDeFotos } from '../../../../shared/application/portas/captura-e-leitura';
import { UnidadeDeTrabalho } from '../../../../shared/application/portas/unidade-de-trabalho';
import { ErroNaoAutenticado, ErroNaoEncontrado, ErroValidacao } from '../../../../shared/domain/erros';
import { ConexaoBanco } from '../../../../shared/infrastructure/database/conexao';
import { ReceberResultado } from './receber-resultado';
import { ReservarProximaLeitura } from './reservar-proxima-leitura';

describe('Pull e retorno da IA (integração)', () => {
  let amb: AmbienteDeTeste;
  let restaurar: () => void;
  beforeAll(async () => {
    restaurar = definirEnv({ IA_TOKEN: IA_TOKEN_DE_TESTE, PUBLIC_URL: PUBLIC_URL_DE_TESTE });
    amb = await criarAmbiente();
  });
  afterAll(async () => {
    await amb.fechar();
    restaurar();
  });

  const BEARER = `Bearer ${IA_TOKEN_DE_TESTE}`;
  const nova = async () => (await amb.get(LeituraDeFotos).solicitar(await foto(amb), null, null))!;
  const reservar = (...auth: [string | undefined] | []) => amb.get(ReservarProximaLeitura).executar(auth.length ? auth[0] : BEARER);
  const receber = (id: string, auth: string | undefined, corpo: unknown) => amb.get(ReceberResultado).executar(id, auth, corpo);
  /** Leitura reservada pela IA: devolve o id e o token de retorno do pedido. */
  const reservada = async () => {
    const id = await nova();
    await soEstasPendentes(amb, id);
    const p = (await reservar())!;
    return { id, auth: `Bearer ${p.callback.token}` };
  };

  describe('pull: GET /ia/extracoes/proxima', () => {
    it('200: a PENDENTE mais antiga vira ENVIADA (1 tentativa) e volta o pedido', () =>
      amb.isolado(async () => {
        const velha = await nova();
        const outra = await nova();
        await soEstasPendentes(amb, velha, outra);
        await amb.ctx.db.execute(sql`UPDATE extracao SET criada_em = criada_em - interval '1 minute' WHERE id = ${velha}`);
        const p = await reservar();
        expect(p).toMatchObject({ extracaoId: velha, callback: { url: `${PUBLIC_URL_DE_TESTE}/api/ia/extracoes/${velha}/resultado` } });
        expect(await leitura(amb, velha)).toMatchObject({ status: 'ENVIADA', tentativas: 1, enviada_em: amb.relogio.agora() });
        expect((await reservar())?.extracaoId).toBe(outra);
      }));

    it('204: nada pendente', () =>
      amb.isolado(async () => {
        await soEstasPendentes(amb);
        await expect(reservar()).resolves.toBeNull();
      }));

    it('401 com token errado, ausente ou de outro tipo (nada é reservado)', () =>
      amb.isolado(async () => {
        const id = await nova();
        await soEstasPendentes(amb, id);
        const erro = new ErroNaoAutenticado('Token da IA inválido');
        for (const auth of [undefined, '', `Bearer ${IA_TOKEN_DE_TESTE}x`, `Bearer ${IA_TOKEN_DE_TESTE.slice(0, -1)}`, IA_TOKEN_DE_TESTE, `Basic ${IA_TOKEN_DE_TESTE}`]) {
          await expect(reservar(auth)).rejects.toThrow(erro);
        }
        expect(await leitura(amb, id)).toMatchObject({ status: 'PENDENTE', tentativas: 0 });
      }));

    it('FOR UPDATE SKIP LOCKED: uma leitura travada por outro processo é pulada', async () => {
      // Fora da transação de teste: duas conexões de verdade. Dados únicos, apagados no fim.
      const pool = amb.get(ConexaoBanco).db;
      const ids = await amb.get(UnidadeDeTrabalho).executar(async () => [await nova(), await nova()]);
      await pool.execute(sql`UPDATE extracao SET criada_em = '1970-01-01' WHERE id = ${ids[0]}`);
      await pool.execute(sql`UPDATE extracao SET criada_em = '1970-01-01 00:00:01' WHERE id = ${ids[1]}`);
      let liberar!: () => void;
      const segurando = new Promise<void>((ok) => (liberar = ok));
      let travou!: () => void;
      const travada = new Promise<void>((ok) => (travou = ok));
      const outro = pool.transaction(async (tx) => {
        await tx.execute(sql`SELECT id FROM extracao WHERE id = ${ids[0]} FOR UPDATE`);
        travou();
        await segurando;
      });
      try {
        await travada;
        const p = await reservar();
        expect(p?.extracaoId).toBe(ids[1]);
      } finally {
        liberar();
        await outro;
        const anexos = (await pool.execute<{ anexo_id: string }>(sql`DELETE FROM extracao WHERE id IN (${ids[0]}, ${ids[1]}) RETURNING anexo_id`)).rows;
        for (const a of anexos) await pool.execute(sql`DELETE FROM anexo WHERE id = ${a.anexo_id}`);
      }
    });
  });

  describe('retorno: POST /ia/extracoes/:id/resultado', () => {
    it('ok: aplica o resultado (CONCLUIDA, campos brutos e sugestão)', () =>
      amb.isolado(async () => {
        const { id, auth } = await reservada();
        const campos = { pacienteNome: { valor: 'Maria', confianca: 0.97 }, cns: '7000' };
        await expect(receber(id, auth, { status: 'CONCLUIDA', modelo: 'qwen2.5-vl:7b', campos })).resolves.toEqual({ ok: true });
        const l = await leitura(amb, id);
        expect(l).toMatchObject({ status: 'CONCLUIDA', modelo: 'qwen2.5-vl:7b', campos, erro: null, concluida_em: amb.relogio.agora() });
        expect(l.sugestao).toMatchObject({
          pacienteNome: { valor: 'Maria', confianca: 0.97, valido: true },
          cns: { valor: '7000', valido: false, motivo: 'CNS deve ter 15 dígitos' },
        });
      }));

    it('token de retorno errado, ausente, o IA_TOKEN ou de um pedido anterior: 401', () =>
      amb.isolado(async () => {
        const { id, auth } = await reservada();
        const erro = new ErroNaoAutenticado('Token de retorno inválido');
        for (const a of [undefined, 'Bearer x', BEARER, auth.replace('Bearer ', '')]) await expect(receber(id, a, { campos: {} })).rejects.toThrow(erro);
        // Novo pedido (retentativa) invalida o token anterior.
        await amb.ctx.db.execute(sql`UPDATE extracao SET status = 'PENDENTE' WHERE id = ${id}`);
        const novo = (await reservar())!;
        await expect(receber(id, auth, { campos: {} })).rejects.toThrow(erro);
        await expect(receber(id, `Bearer ${novo.callback.token}`, { campos: {} })).resolves.toEqual({ ok: true });
      }));

    it('id que não é uuid ou não existe: 404', () =>
      amb.isolado(async () => {
        const erro = new ErroNaoEncontrado('Extração não encontrada');
        await expect(receber('1 OR 1=1', BEARER, { campos: {} })).rejects.toThrow(erro);
        await expect(receber('00000000-0000-4000-8000-000000000000', BEARER, { campos: {} })).rejects.toThrow(erro);
      }));

    it('já CONCLUIDA: { ok, jaConcluida } sem mudar nada', () =>
      amb.isolado(async () => {
        const { id, auth } = await reservada();
        await receber(id, auth, { modelo: 'm1', campos: { crm: 'CRM 1' } });
        await expect(receber(id, auth, { modelo: 'm2', campos: { crm: 'CRM 2' } })).resolves.toEqual({ ok: true, jaConcluida: true });
        expect(await leitura(amb, id)).toMatchObject({ modelo: 'm1', campos: { crm: 'CRM 1' } });
      }));

    it('status ERRO: grava o erro (até 300 caracteres) e o modelo', () =>
      amb.isolado(async () => {
        const { id, auth } = await reservada();
        await expect(receber(id, auth, { status: 'ERRO', erro: 'Imagem desfocada', modelo: 'qwen' })).resolves.toEqual({ ok: true });
        expect(await leitura(amb, id)).toMatchObject({ status: 'ERRO', erro: 'Imagem desfocada', modelo: 'qwen', concluida_em: amb.relogio.agora() });
        const outra = await reservada();
        await receber(outra.id, outra.auth, { status: 'ERRO' });
        expect(await leitura(amb, outra.id)).toMatchObject({ status: 'ERRO', erro: 'A IA não conseguiu ler a imagem' });
      }));

    it('sem "campos": 400 e a leitura continua ENVIADA', () =>
      amb.isolado(async () => {
        const { id, auth } = await reservada();
        await expect(receber(id, auth, { status: 'CONCLUIDA' })).rejects.toThrow(new ErroValidacao('Resultado sem "campos"'));
        await expect(receber(id, auth, { campos: { observacoes: 'x'.repeat(70_000) } })).rejects.toThrow(new ErroValidacao('Resultado grande demais'));
        expect(await leitura(amb, id)).toMatchObject({ status: 'ENVIADA', sugestao: null });
      }));
  });
});
