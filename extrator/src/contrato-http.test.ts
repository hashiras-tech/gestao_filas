import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paraContrato } from './contrato-http';
import { Conclusao } from './processar';

const cat = {
  unidades: [{ id: 7, nome: 'UBS Maria Helena' }],
  procedimentos: [{ id: 3, nome: 'Facectomia com implante de LIO', sigtapCodigo: '0405050372', especialidadeId: 1 }],
};
const base = (campos: NonNullable<Conclusao['dados']>['campos'], extra: Partial<NonNullable<Conclusao['dados']>> = {}): Conclusao => ({
  status: 'EXTRAIDO', modelo: 'gemma4:26b-a4b',
  dados: { campos, avisos: [], tipoDocumento: null, paginas: 1, usouReserva: false, leituras: [], duracaoMs: 1, ...extra },
});

test('campos do formulário viram os campos do contrato (ids do catálogo viram nomes e código SIGTAP)', () => {
  const r = paraContrato(base({
    nome: { valor: 'Maria da Silva', confianca: 0.9 },
    cpf: { valor: '52998224725', confianca: 0.8 },
    unidadeId: { valor: '7', confianca: 0.7, lido: 'Maria Helena' },
    procedimentoId: { valor: '3', confianca: 0.6 },
    cid: { valor: 'H259', confianca: 0.5 },
  }), cat);
  assert.deepEqual(r, {
    status: 'CONCLUIDA', modelo: 'gemma4:26b-a4b',
    campos: {
      pacienteNome: { valor: 'Maria da Silva', confianca: 0.9 },
      cpf: { valor: '52998224725', confianca: 0.8 },
      cid: { valor: 'H259', confianca: 0.5 },
      unidadeSolicitante: { valor: 'UBS Maria Helena', confianca: 0.7 },
      procedimento: { valor: 'Facectomia com implante de LIO', confianca: 0.6 },
      codigoSigtap: { valor: '0405050372', confianca: 0.6 },
    },
  });
});

test('fora do catálogo: manda o texto lido e o código SIGTAP identificado', () => {
  const r = paraContrato(base({ unidadeId: { valor: '', confianca: 0.4, lido: 'PSF Veneza' } },
    { procedimentoSigtap: { codigo: '0405030045', nome: 'Vitrectomia', confianca: 0.7, noCatalogo: false } }), cat);
  assert.equal(r.status, 'CONCLUIDA');
  if (r.status === 'CONCLUIDA') {
    assert.deepEqual(r.campos.unidadeSolicitante, { valor: 'PSF Veneza', confianca: 0.4 });
    assert.deepEqual(r.campos.codigoSigtap, { valor: '0405030045', confianca: 0.7 });
  }
});

test('falha de leitura vira status ERRO', () => {
  assert.deepEqual(paraContrato({ status: 'FALHA', modelo: 'm', dados: null, erro: 'Página ilegível' }, cat),
    { status: 'ERRO', modelo: 'm', erro: 'Página ilegível' });
});
