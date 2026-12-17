import { CAMPOS_GUIA, montarPedido } from './pedido';

describe('montarPedido', () => {
  it('monta o pedido do contrato: imagem assinada (1 h), campos esperados e callback com o token', () => {
    const p = montarPedido({
      extracaoId: 'e1',
      urlPublica: 'https://sistema.exemplo/',
      caminhoDaImagem: '/api/anexos/123.abc/a.jpg',
      mime: 'image/jpeg',
      tamanho: 8167736,
      tokenDeRetorno: 'tk',
    });
    expect(p).toEqual({
      extracaoId: 'e1',
      tipoDocumento: 'GUIA_ENCAMINHAMENTO_SUS',
      imagem: { url: 'https://sistema.exemplo/api/anexos/123.abc/a.jpg', mime: 'image/jpeg', tamanho: 8167736, validaPorSegundos: 3600 },
      camposEsperados: CAMPOS_GUIA,
      callback: { url: 'https://sistema.exemplo/api/ia/extracoes/e1/resultado', token: 'tk' },
    });
    expect(CAMPOS_GUIA).toHaveLength(14);
  });
});
