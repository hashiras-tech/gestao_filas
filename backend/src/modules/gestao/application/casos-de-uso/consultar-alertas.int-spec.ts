import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { ErroSemPermissao } from '../../../../shared/domain/erros';
import { CadastrarGuia } from '../../../guias/application/casos-de-uso/cadastrar-guia';
import { ConsultarAlertas } from './consultar-alertas';

describe('ConsultarAlertas (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: ConsultarAlertas;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(ConsultarAlertas);
  });
  afterAll(() => amb.fechar());

  const gerente = () => amb.fx.usuario(['alertas.ver']);
  const DIA = 86_400_000;
  /** Instante relativo ao relógio fixo do teste. */
  const diasAtras = (d: number) => new Date(amb.relogio.agora().getTime() - d * DIA);

  /** Guia numa situação, parada desde `desde`. */
  async function guiaParada(status: string, desde: Date) {
    const { id } = await amb.get(CadastrarGuia).executar(amb.fx.usuario(['guia.cadastrar']), { campos: await amb.fx.camposDeGuia() });
    await amb.ctx.db.execute(sql`UPDATE guia SET status = ${status}, status_em = ${desde.toISOString()}::timestamptz WHERE id = ${id}`);
  }
  async function usuario(papel: string, ultimoAcesso: Date | null, ativo = true) {
    const u = await amb.fx.usuarioNoBanco({ papel, ativo });
    await amb.ctx.db.execute(
      sql`UPDATE usuario SET ultimo_acesso = ${ultimoAcesso ? ultimoAcesso.toISOString() : null}::timestamptz WHERE id = ${u.id}`,
    );
    return u;
  }
  const params = async (a: string, p: string, r: string) => {
    await amb.fx.parametro('alerta_analise_dias', a);
    await amb.fx.parametro('alerta_pendencia_dias', p);
    await amb.fx.parametro('alerta_regulador_dias', r);
  };

  it('conta análises e pendências paradas além do limite configurado', () =>
    amb.isolado(async () => {
      await params('10', '5', '7');
      const antes = await caso.executar(gerente());
      await guiaParada('AGUARDANDO_ANALISE', diasAtras(11)); // parada
      await guiaParada('AGUARDANDO_ANALISE', diasAtras(9)); // dentro do prazo
      await guiaParada('DEVOLVIDO', diasAtras(6)); // parada
      await guiaParada('DEVOLVIDO', diasAtras(4));
      await guiaParada('AGUARDANDO_VAGA', diasAtras(100)); // não conta
      const r = await caso.executar(gerente());
      expect(r.analise - antes.analise).toBe(1);
      expect(r.emAnalise - antes.emAnalise).toBe(2);
      expect(r.pendencias - antes.pendencias).toBe(1);
      expect(r.devolvidas - antes.devolvidas).toBe(2);
      expect(r.dias).toEqual({ analise: 10, pendencia: 5, regulador: 7 });
    }));

  it('usa 15/15/7 quando os parâmetros não existem', () =>
    amb.isolado(async () => {
      await amb.ctx.db.execute(sql`DELETE FROM parametro WHERE chave LIKE 'alerta_%'`);
      expect((await caso.executar(gerente())).dias).toEqual({ analise: 15, pendencia: 15, regulador: 7 });
    }));

  it('reguladores inativos: ativos com guia.regular, sem acesso há mais de N dias ou nunca (nunca primeiro)', () =>
    amb.isolado(async () => {
      await params('15', '15', '7');
      const nunca = await usuario('REGULADOR', null);
      const antigo = await usuario('REGULADOR', diasAtras(8));
      const recente = await usuario('REGULADOR', diasAtras(6));
      const desativado = await usuario('REGULADOR', null, false);
      const gestor = await usuario('GESTOR', null); // GESTOR não regula
      const r = await caso.executar(gerente());
      const ids = r.reguladoresInativos.map((x) => x.id);
      expect(ids).toEqual(expect.arrayContaining([nunca.id, antigo.id]));
      expect(ids).not.toContain(recente.id);
      expect(ids).not.toContain(desativado.id);
      expect(ids).not.toContain(gestor.id);
      expect(ids.indexOf(nunca.id)).toBeLessThan(ids.indexOf(antigo.id));
      expect(r.reguladoresInativos.find((x) => x.id === antigo.id)).toEqual({ id: antigo.id, nome: antigo.nome, ultimoAcesso: diasAtras(8) });
      expect(r.reguladoresInativos.find((x) => x.id === nunca.id)).toEqual({ id: nunca.id, nome: nunca.nome, ultimoAcesso: null });
      expect(JSON.stringify(r)).not.toContain('senha');
    }));

  it('exige alertas.ver', () =>
    amb.isolado(async () => {
      await expect(caso.executar(amb.fx.usuario(['parametro.gerenciar']))).rejects.toBeInstanceOf(ErroSemPermissao);
    }));
});
