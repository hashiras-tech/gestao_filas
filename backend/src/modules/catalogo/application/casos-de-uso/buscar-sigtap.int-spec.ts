import { sql } from 'drizzle-orm';
import { AmbienteDeTeste, criarAmbiente } from '../../../../../test/support/app-de-teste';
import { BuscarSigtap } from './buscar-sigtap';
import { ListarGruposSigtap } from './listar-grupos-sigtap';

describe('BuscarSigtap / ListarGruposSigtap (integração)', () => {
  let amb: AmbienteDeTeste;
  let caso: BuscarSigtap;
  beforeAll(async () => {
    amb = await criarAmbiente();
    caso = amb.get(BuscarSigtap);
  });
  afterAll(() => amb.fechar());

  // Qualquer usuário autenticado consulta a tabela (como no Worker): nenhuma permissão exigida.
  const semPermissao = () => amb.fx.usuario([]);

  const grupo = (codigo: string, nome: string) =>
    amb.ctx.db.execute(sql`INSERT INTO sigtap_grupo (codigo, nome) VALUES (${codigo}, ${nome}) ON CONFLICT (codigo) DO UPDATE SET nome = EXCLUDED.nome`);
  const subgrupo = (codigo: string, nome: string) =>
    amb.ctx.db.execute(
      sql`INSERT INTO sigtap_subgrupo (codigo, grupo, nome) VALUES (${codigo}, ${codigo.slice(0, 2)}, ${nome}) ON CONFLICT (codigo) DO UPDATE SET nome = EXCLUDED.nome`,
    );

  it('busca por nome sem acento e devolve os campos do contrato (com nomes de grupo/subgrupo e noCatalogo)', () =>
    amb.isolado(async () => {
      await grupo('04', 'Procedimentos cirúrgicos');
      await subgrupo('0405', 'Cirurgia do aparelho da visão');
      await amb.fx.sigtap({
        codigo: '0405990001',
        nome: 'FACECTOMIA ÚNICA DE TESTE',
        valor: 321.5,
        valorAmbulatorial: 321.5,
        valorHospitalar: 10.25,
        instrumentos: ['BPA', 'APAC'],
        competencia: '202612',
      });
      await amb.fx.procedimento({ sigtapCodigo: '0405990001' });
      await amb.fx.procedimento({ sigtapCodigo: '0405990001' }); // dois no catálogo não duplicam a linha

      const r = await caso.executar(semPermissao(), { q: 'facectomia unica de' });
      expect(r).toEqual([
        {
          codigo: '0405990001',
          nome: 'FACECTOMIA ÚNICA DE TESTE',
          valor: 321.5,
          valorAmbulatorial: 321.5,
          valorHospitalar: 10.25,
          instrumentos: ['BPA', 'APAC'],
          competencia: '202612',
          grupo: 'Procedimentos cirúrgicos',
          subgrupo: 'Cirurgia do aparelho da visão',
          noCatalogo: true,
        },
      ]);
    }));

  it('texto só com dígitos busca pelo início do código', () =>
    amb.isolado(async () => {
      await amb.fx.sigtap({ codigo: '0409990001', nome: 'PROC A' });
      await amb.fx.sigtap({ codigo: '0409990002', nome: 'PROC B' });
      await amb.fx.sigtap({ codigo: '0408990001', nome: 'PROC C' });
      const r = await caso.executar(semPermissao(), { q: '040999' });
      expect(r.map((x) => x.codigo)).toEqual(['0409990001', '0409990002']);
      expect(r[0]).toMatchObject({ noCatalogo: false });
    }));

  it('exames de laboratório (subgrupo 0202) ficam fora', () =>
    amb.isolado(async () => {
      await amb.fx.sigtap({ codigo: '0202990001', nome: 'HEMOGRAMA XYZTESTE' });
      await amb.fx.sigtap({ codigo: '0205990001', nome: 'ULTRASSOM XYZTESTE' });
      const r = await caso.executar(semPermissao(), { q: 'xyzteste' });
      expect(r.map((x) => x.codigo)).toEqual(['0205990001']);
    }));

  it('filtra por grupo e por instrumento de registro', () =>
    amb.isolado(async () => {
      await amb.fx.sigtap({ codigo: '0303990001', nome: 'FILTRO QWTESTE 1', instrumentos: ['BPA'] });
      await amb.fx.sigtap({ codigo: '0303990002', nome: 'FILTRO QWTESTE 2', instrumentos: ['AIH'] });
      await amb.fx.sigtap({ codigo: '0405990003', nome: 'FILTRO QWTESTE 3', instrumentos: ['AIH'] });
      expect((await caso.executar(semPermissao(), { q: 'qwteste', grupo: '03' })).map((x) => x.codigo)).toEqual(['0303990001', '0303990002']);
      expect((await caso.executar(semPermissao(), { q: 'qwteste', instrumento: 'AIH' })).map((x) => x.codigo)).toEqual([
        '0303990002',
        '0405990003',
      ]);
    }));

  it('curingas do LIKE no texto são tratados como literais', () =>
    amb.isolado(async () => {
      await amb.fx.sigtap({ codigo: '0303990005', nome: 'CURINGA WZTESTE' });
      expect(await caso.executar(semPermissao(), { q: 'wzteste%' })).toEqual([]);
      expect(await caso.executar(semPermissao(), { q: '_ZTESTE' })).toEqual([]);
    }));

  it('limita a 100 resultados, ordenados por nome', () =>
    amb.isolado(async () => {
      for (let i = 0; i < 105; i++) await amb.fx.sigtap({ codigo: `0304${String(i).padStart(6, '0')}`, nome: `LIMITE KLTESTE ${String(i).padStart(3, '0')}` });
      const r = await caso.executar(semPermissao(), { q: 'klteste' });
      expect(r).toHaveLength(100);
      expect(r[0].nome).toBe('LIMITE KLTESTE 000');
    }));

  it('grupos: ordenados por código, sem 01 e 08', () =>
    amb.isolado(async () => {
      await grupo('01', 'Ações de promoção');
      await grupo('02', 'Diagnóstico');
      await grupo('04', 'Cirúrgicos');
      await grupo('08', 'Ações complementares');
      const r = await amb.get(ListarGruposSigtap).executar(semPermissao());
      expect(r.map((g) => g.codigo)).toEqual(expect.arrayContaining(['02', '04']));
      expect(r.map((g) => g.codigo)).not.toContain('01');
      expect(r.map((g) => g.codigo)).not.toContain('08');
      expect(r.find((g) => g.codigo === '02')).toEqual({ codigo: '02', nome: 'Diagnóstico' });
      expect([...r.map((g) => g.codigo)].sort()).toEqual(r.map((g) => g.codigo));
    }));

  it('busca pelo código com a pontuação da guia ("04.08.04.007-6") e por prefixo', () =>
    amb.isolado(async () => {
      await grupo('04', 'Procedimentos cirúrgicos');
      await subgrupo('0408', 'Cirurgia do sistema osteomuscular');
      await amb.fx.sigtap({ codigo: '0408990076', nome: 'ARTROPLASTIA DE TESTE', valor: 1, valorAmbulatorial: 0, valorHospitalar: 1, instrumentos: ['AIH'], competencia: '202612' });
      for (const q of ['0408990076', '04.08.99.007-6', '04 08 99 007 6', '04.08.99']) {
        expect((await caso.executar(semPermissao(), { q })).map((x) => x.codigo)).toContain('0408990076');
      }
    }));
});
