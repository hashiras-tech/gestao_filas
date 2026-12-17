import { montarPainel } from './painel';

describe('montarPainel', () => {
  const kpis = { total: 20, cirurgias: 8, semClassificacao: 3, esperaMedia: 10, custo: 1500.5 };

  it('top 4 sem OUTRO, ordenado por tipo e quantidade, + "Outros procedimentos" com o resto', () => {
    const r = montarPainel(kpis, [
      { id: 1, nome: 'Exame A', tipo: 'EXAME', qtd: 6 },
      { id: 2, nome: 'Outro B', tipo: 'OUTRO', qtd: 5 },
      { id: 3, nome: 'Cirurgia C', tipo: 'CIRURGIA', qtd: 4 },
      { id: 4, nome: 'Consulta D', tipo: 'CONSULTA', qtd: 2 },
      { id: 5, nome: 'Cirurgia E', tipo: 'CIRURGIA', qtd: 2 },
      { id: 6, nome: 'Exame F', tipo: 'EXAME', qtd: 1 },
    ], []);
    expect(r.porProcedimento).toEqual([
      { id: 3, nome: 'Cirurgia C', qtd: 4, pct: 20 },
      { id: 5, nome: 'Cirurgia E', qtd: 2, pct: 10 },
      { id: 4, nome: 'Consulta D', qtd: 2, pct: 10 },
      { id: 1, nome: 'Exame A', qtd: 6, pct: 30 },
      { id: null, nome: 'Outros procedimentos', qtd: 6, pct: 30 },
    ]);
    expect(r).toMatchObject(kpis);
  });

  it('sem resto, sem "Outros"', () => {
    const r = montarPainel({ ...kpis, total: 3 }, [{ id: 1, nome: 'A', tipo: 'EXAME', qtd: 3 }], []);
    expect(r.porProcedimento).toEqual([{ id: 1, nome: 'A', qtd: 3, pct: 100 }]);
  });

  it('porTipo: sempre os 4 tipos, na ordem, com % de uma casa', () => {
    const r = montarPainel({ ...kpis, total: 3 }, [], [{ tipo: 'EXAME', qtd: 2 }, { tipo: 'CIRURGIA', qtd: 1 }]);
    expect(r.porTipo).toEqual([
      { tipo: 'CIRURGIA', qtd: 1, pct: 33.3 },
      { tipo: 'CONSULTA', qtd: 0, pct: 0 },
      { tipo: 'EXAME', qtd: 2, pct: 66.7 },
      { tipo: 'OUTRO', qtd: 0, pct: 0 },
    ]);
  });

  it('fila vazia: percentuais 0, sem divisão por zero', () => {
    const r = montarPainel({ total: 0, cirurgias: 0, semClassificacao: 0, esperaMedia: 0, custo: 0 }, [], []);
    expect(r.porProcedimento).toEqual([]);
    expect(r.porTipo.every((t) => t.pct === 0)).toBe(true);
  });
});
