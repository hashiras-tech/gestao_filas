import { PaginacaoDaFila, TAMANHO_EXPORTACAO } from './paginacao';

describe('PaginacaoDaFila', () => {
  it('padrão: página 1, 25 itens, ordem da fila', () => {
    expect(PaginacaoDaFila.de({})).toEqual({ pagina: 1, tamanho: 25, ordem: 'fila', deslocamento: 0 });
  });

  it('limites: página >= 1; tamanho entre 1 e 200', () => {
    expect(PaginacaoDaFila.de({ page: '0', size: '500' })).toMatchObject({ pagina: 1, tamanho: 200 });
    expect(PaginacaoDaFila.de({ page: '3', size: '0' })).toMatchObject({ pagina: 3, tamanho: 1, deslocamento: 2 });
    expect(PaginacaoDaFila.de({ page: '2', size: '10' })).toMatchObject({ deslocamento: 10 });
  });

  it('ordens conhecidas; o resto vira a ordem da fila', () => {
    expect(PaginacaoDaFila.de({ ordem: 'recentes' }).ordem).toBe('recentes');
    expect(PaginacaoDaFila.de({ ordem: 'situacao' }).ordem).toBe('situacao');
    expect(PaginacaoDaFila.de({ ordem: 'g.id; DROP TABLE guia' }).ordem).toBe('fila');
  });

  it('exportação ignora o tamanho pedido', () => {
    expect(PaginacaoDaFila.paraExportar({ size: '10' }).tamanho).toBe(TAMANHO_EXPORTACAO);
  });
});
