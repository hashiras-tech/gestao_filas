import { ErroConflito, ErroNaoEncontrado } from '../../../shared/domain/erros';
import { DadosDoEnvio, podeTransitar, Rascunho, rotuloDeTreino, StatusRascunho, statusDoFiltro } from './rascunho';

const rascunho = (status: StatusRascunho) => new Rascunho('r1', status, 'a1.png', 'CX-1', 'foto.png');

describe('Rascunho (guia lida por IA) — máquina de estados', () => {
  it('extrator: PENDENTE -> PROCESSANDO -> EXTRAIDO/FALHA', () => {
    expect(podeTransitar('PENDENTE', 'PROCESSANDO')).toBe(true);
    expect(podeTransitar('PROCESSANDO', 'EXTRAIDO')).toBe(true);
    expect(podeTransitar('PROCESSANDO', 'FALHA')).toBe(true);
    expect(podeTransitar('EXTRAIDO', 'PROCESSANDO')).toBe(false);
  });

  it('CONFIRMADO e DESCARTADO são finais', () => {
    for (const de of ['CONFIRMADO', 'DESCARTADO'] as const) {
      for (const para of ['PENDENTE', 'PROCESSANDO', 'EXTRAIDO', 'FALHA', 'CONFIRMADO', 'DESCARTADO'] as const) {
        expect(podeTransitar(de, para)).toBe(false);
      }
    }
  });

  describe('confirmar', () => {
    it.each(['PENDENTE', 'PROCESSANDO', 'EXTRAIDO', 'FALHA'] as const)('a partir de %s registra guia e quem confirmou', (s) => {
      const r = rascunho(s);
      r.confirmar('g1', 7);
      expect(r.status).toBe('CONFIRMADO');
      expect(r.mudanca).toEqual({ tipo: 'CONFIRMAR', guiaId: 'g1', confirmadoPor: 7, dadosConfirmados: {} });
    });

    it('já confirmado ou descartado: 409 com a mensagem do status', () => {
      expect(() => rascunho('CONFIRMADO').garantirConfirmavel()).toThrow(new ErroConflito('Rascunho já confirmado'));
      expect(() => rascunho('DESCARTADO').confirmar('g1', 1)).toThrow(new ErroConflito('Rascunho já descartado'));
    });

    it('erro não muda nada', () => {
      const r = rascunho('DESCARTADO');
      expect(() => r.confirmar('g1', 1)).toThrow(ErroConflito);
      expect(r.status).toBe('DESCARTADO');
      expect(r.mudanca).toBeNull();
    });
  });

  describe('descartar', () => {
    it('em aberto: guarda o motivo aparado e limitado a 300', () => {
      const r = rascunho('FALHA');
      r.descartar(`  ${'x'.repeat(400)}  `);
      expect(r.status).toBe('DESCARTADO');
      expect(r.mudanca).toEqual({ tipo: 'DESCARTAR', motivo: 'x'.repeat(300) });
    });

    it('motivo vazio vira null', () => {
      const r = rascunho('PENDENTE');
      r.descartar('   ');
      expect(r.mudanca).toEqual({ tipo: 'DESCARTAR', motivo: null });
    });

    it.each(['CONFIRMADO', 'DESCARTADO'] as const)('%s: 409', (s) => {
      expect(() => rascunho(s).descartar(null)).toThrow(new ErroConflito('Rascunho não está mais em aberto'));
    });
  });

  describe('reprocessar (reler)', () => {
    it.each(['EXTRAIDO', 'FALHA'] as const)('%s volta para PENDENTE', (s) => {
      const r = rascunho(s);
      r.reprocessar();
      expect(r.status).toBe('PENDENTE');
      expect(r.mudanca).toEqual({ tipo: 'RELER' });
    });

    it.each(['PENDENTE', 'PROCESSANDO', 'CONFIRMADO', 'DESCARTADO'] as const)('%s: 409', (s) => {
      expect(() => rascunho(s).reprocessar()).toThrow(new ErroConflito('Só dá para reler guias já lidas ou com falha'));
    });
  });
});

describe('DadosDoEnvio', () => {
  it('normaliza caixa (30) e nome do arquivo (200); vazio vira null', () => {
    const d = DadosDoEnvio.criar({ caixa: `  ${'C'.repeat(40)} `, nomeArquivo: 'n'.repeat(250) });
    expect(d).toEqual({ loteId: null, caixa: 'C'.repeat(30), nomeArquivo: 'n'.repeat(200) });
    expect(DadosDoEnvio.criar({ caixa: '  ', nomeArquivo: '' })).toEqual({ loteId: null, caixa: null, nomeArquivo: null });
  });

  it('lote precisa ser uuid', () => {
    expect(() => DadosDoEnvio.criar({ loteId: 'abc' })).toThrow(new ErroNaoEncontrado('Lote inválido'));
    const id = '7f1c1b8e-2a3d-4c5e-8f90-123456789abc';
    expect(DadosDoEnvio.criar({ loteId: id }).loteId).toBe(id);
  });
});

describe('statusDoFiltro', () => {
  it('aceita lista separada por vírgula e ignora status desconhecidos', () => {
    expect(statusDoFiltro('EXTRAIDO,FALHA,XPTO')).toEqual(['EXTRAIDO', 'FALHA']);
    expect(statusDoFiltro('XPTO')).toEqual([]);
    expect(statusDoFiltro(undefined)).toEqual([]);
  });
});

describe('rotuloDeTreino', () => {
  it('guarda só campos conhecidos, como texto aparado, sem vazios nem objetos', () => {
    expect(rotuloDeTreino({ nome: ' Ana ', cns: 702648139057318, cid: '', links: [{ url: 'x' }], senha: 'x', procedimentoId: 7 })).toEqual({
      nome: 'Ana',
      cns: '702648139057318',
      procedimentoId: '7',
    });
  });
});
