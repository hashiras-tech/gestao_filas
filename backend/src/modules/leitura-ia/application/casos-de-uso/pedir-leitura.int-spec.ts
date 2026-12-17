import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { foto, fotoDeCaptura, leitura, ServidorDeIaFalso } from '../../../../../test/support/leitura-ia';
import { LeituraDeFotos } from '../../../../shared/application/portas/captura-e-leitura';
import { ErroConflito, ErroNaoEncontrado, ErroSemPermissao } from '../../../../shared/domain/erros';
import { ServidorDeIa } from '../portas/servidor-de-ia';
import { PedirLeitura } from './pedir-leitura';

describe('Solicitar e pedir leitura por IA (integração)', () => {
  let amb: AmbienteDeTeste;
  const ia = new ServidorDeIaFalso();
  beforeAll(async () => (amb = await criarAmbiente([{ porta: ServidorDeIa, por: ia }])));
  afterAll(() => amb.fechar());
  // Sem IA_URL: o despacho em segundo plano não faz nada (não corre contra a transação do teste).
  beforeEach(() => ia.reiniciar(false));

  const digitador = async () => {
    const db = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR' });
    return amb.fx.usuario(['guia.cadastrar'], { id: db.id, nome: db.nome });
  };

  describe('solicitar (porta LeituraDeFotos, usada pela captura)', () => {
    it('ligada (padrão): cria a leitura PENDENTE do anexo', () =>
      amb.isolado(async () => {
        const u = await digitador();
        const { capturaId, anexoId } = await fotoDeCaptura(amb, u.id);
        const id = await amb.get(LeituraDeFotos).solicitar(anexoId, capturaId, u.id);
        expect(await leitura(amb, id!)).toMatchObject({
          anexo_id: anexoId, captura_id: capturaId, usuario_id: u.id, status: 'PENDENTE', tentativas: 0, callback_hash: null,
          criada_em: amb.relogio.agora(),
        });
      }));

    it("desligada (ia_leitura_ativa != '1'): null e nada gravado", () =>
      amb.isolado(async () => {
        await amb.fx.parametro('ia_leitura_ativa', '0');
        expect(await amb.get(LeituraDeFotos).solicitar(await foto(amb), null, null)).toBeNull();
      }));
  });

  describe('pedirLeitura (POST /leituras)', () => {
    it('foto de captura do próprio usuário: cria a leitura e audita', () =>
      amb.isolado(async () => {
        const u = await digitador();
        const { capturaId, anexoId } = await fotoDeCaptura(amb, u.id);
        const r = await amb.get(PedirLeitura).executar(u, anexoId);
        expect(r).toEqual({ id: expect.any(String) });
        expect(await leitura(amb, r.id)).toMatchObject({ anexo_id: anexoId, captura_id: capturaId, usuario_id: u.id, status: 'PENDENTE' });
        const [aud] = await amb.fx.auditorias('extracao', r.id);
        expect(aud).toMatchObject({ acao: 'CRIAR', usuarioId: u.id, resumo: 'Pediu a leitura da foto da guia pela IA' });
      }));

    it('foto de captura de outro usuário, sem captura ou inexistente: 404', () =>
      amb.isolado(async () => {
        const dono = await digitador();
        const outro = await digitador();
        const { anexoId } = await fotoDeCaptura(amb, dono.id);
        const caso = amb.get(PedirLeitura);
        const erro = new ErroNaoEncontrado('Imagem não encontrada');
        await expect(caso.executar(outro, anexoId)).rejects.toThrow(erro);
        await expect(caso.executar(dono, await foto(amb))).rejects.toThrow(erro);
        await expect(caso.executar(dono, 'nao-existe.png')).rejects.toThrow(erro);
        await expect(caso.executar(dono, '')).rejects.toThrow(erro);
      }));

    it('leitura desligada: 409', () =>
      amb.isolado(async () => {
        const u = await digitador();
        const { anexoId } = await fotoDeCaptura(amb, u.id);
        await amb.fx.parametro('ia_leitura_ativa', '0');
        await expect(amb.get(PedirLeitura).executar(u, anexoId)).rejects.toThrow(new ErroConflito('Leitura por IA está desligada nos parâmetros'));
      }));

    it('sem guia.cadastrar nem guia.anexar: 403', () =>
      amb.isolado(async () => {
        await expect(amb.get(PedirLeitura).executar(amb.fx.usuario(['guia.regular']), 'x.png')).rejects.toThrow(ErroSemPermissao);
      }));
  });

  it('situacaoPorAnexo: a última leitura de cada anexo', () =>
    amb.isolado(async () => {
      const porta = amb.get(LeituraDeFotos);
      const a = await foto(amb);
      const b = await foto(amb);
      const antiga = (await porta.solicitar(a, null, null))!;
      amb.relogio.instante = new Date('2026-12-14T15:05:00Z');
      try {
        const nova = (await porta.solicitar(a, null, null))!;
        const deB = (await porta.solicitar(b, null, null))!;
        const m = await porta.situacaoPorAnexo([a, b, 'sem-leitura.png']);
        expect(m.size).toBe(2);
        expect(m.get(a)).toEqual({ id: nova, status: 'PENDENTE', sugestao: null, erro: null, modelo: null });
        expect(m.get(b)?.id).toBe(deB);
        expect(antiga).not.toBe(nova);
        expect(await porta.situacaoPorAnexo([])).toEqual(new Map());
      } finally {
        amb.relogio.instante = new Date('2026-12-14T15:00:00Z');
      }
    }));
});
