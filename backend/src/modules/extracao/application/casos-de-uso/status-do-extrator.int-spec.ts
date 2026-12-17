import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroSemPermissao } from '../../../../shared/domain/erros';
import { EnviarParaExtracao } from './enviar-para-extracao';
import { StatusDoExtrator } from './status-do-extrator';

describe('StatusDoExtrator (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: StatusDoExtrator;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(StatusDoExtrator);
  });
  afterAll(() => amb.fechar());

  const digitador = async () => {
    const db = await amb.fx.usuarioNoBanco({ papel: 'DIGITADOR' });
    return amb.fx.usuario(['guia.cadastrar'], { id: db.id, nome: db.nome });
  };
  /** Batimento relativo ao relógio do banco (o extrator grava com now()). */
  const batimento = (segundosAtras: number | null) =>
    amb.ctx.db.execute(
      segundosAtras === null
        ? sql`UPDATE extrator_estado SET visto_em = NULL, modelo = NULL WHERE id = 1`
        : sql`UPDATE extrator_estado SET visto_em = now() - make_interval(secs => ${segundosAtras}), modelo = 'gemma-3-27b' WHERE id = 1`,
    );

  it('online com batimento recente (< 90 s)', () =>
    amb.isolado(async () => {
      await batimento(30);
      expect(await caso.executar(await digitador())).toMatchObject({ online: true, modelo: 'gemma-3-27b', vistoEm: expect.any(Date) });
    }));

  it('offline com batimento velho (> 90 s) ou sem batimento', () =>
    amb.isolado(async () => {
      const u = await digitador();
      await batimento(120);
      expect(await caso.executar(u)).toMatchObject({ online: false, modelo: 'gemma-3-27b' });
      await batimento(null);
      expect(await caso.executar(u)).toMatchObject({ online: false, vistoEm: null, modelo: null });
    }));

  it('conta pendentes, lendo e a revisar (EXTRAIDO + FALHA)', () =>
    amb.isolado(async () => {
      const u = await digitador();
      const antes = await caso.executar(u);
      const novo = async (status: string) => {
        const r = await amb.get(EnviarParaExtracao).executar(u, { arquivo: { mime: 'image/png', bytes: new Uint8Array([1]) } });
        await amb.ctx.db.execute(sql`UPDATE guia_rascunho SET status = ${status} WHERE id = ${r.id}`);
      };
      for (const s of ['PENDENTE', 'PENDENTE', 'PROCESSANDO', 'EXTRAIDO', 'FALHA', 'FALHA', 'CONFIRMADO', 'DESCARTADO']) await novo(s);
      const depois = await caso.executar(u);
      expect({ p: depois.pendentes - antes.pendentes, l: depois.lendo - antes.lendo, r: depois.aRevisar - antes.aRevisar }).toEqual({
        p: 2, l: 1, r: 3,
      });
    }));

  it('sem a linha de estado: objeto padrão offline', () =>
    amb.isolado(async () => {
      await amb.ctx.db.execute(sql`DELETE FROM extrator_estado`);
      expect(await caso.executar(await digitador())).toEqual({ vistoEm: null, modelo: null, online: false, pendentes: 0, lendo: 0, aRevisar: 0 });
    }));

  it('exige guia.cadastrar', () =>
    amb.isolado(async () => {
      await expect(caso.executar(amb.fx.usuario(['fila.ver']))).rejects.toBeInstanceOf(ErroSemPermissao);
    }));
});
