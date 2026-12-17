import { ErroConflito, ErroValidacao } from '../../../shared/domain/erros';
import { Guia } from './guia';
import { DecisaoDeRegulacao } from './regulacao';

const decisao = (acao: string, extra: { prioridade?: unknown; justificativa?: string } = {}) => DecisaoDeRegulacao.criar({ acao, ...extra });

describe('Agregado Guia — regulação', () => {
  it('classificação inicial dispensa justificativa e registra "Classificação inicial"', () => {
    const g = new Guia('g1', 'AGUARDANDO_ANALISE', null);
    g.regular(decisao('PRIORIDADE', { prioridade: 2 }), 'Dra. Ana');
    expect(g.prioridade).toBe(2);
    expect(g.status).toBe('AGUARDANDO_ANALISE');
    expect(g.regulador).toBe('Dra. Ana');
    expect(g.eventos).toEqual([expect.objectContaining({ tipo: 'PRIORIDADE', prioridade: 2, justificativa: 'Classificação inicial' })]);
  });

  it('reclassificar exige justificativa', () => {
    const g = new Guia('g1', 'AGUARDANDO_ANALISE', 3);
    expect(() => g.regular(decisao('PRIORIDADE', { prioridade: 1 }), 'R')).toThrow(new ErroValidacao('Justificativa obrigatória para reclassificar'));
    expect(g.prioridade).toBe(3);
    expect(g.eventos).toHaveLength(0);
  });

  it('PRIORIDADE sem mudar o valor é erro', () => {
    const g = new Guia('g1', 'AGUARDANDO_ANALISE', 2);
    expect(() => g.regular(decisao('PRIORIDADE', { prioridade: 2 }), 'R')).toThrow('Informe a nova prioridade');
  });

  it('aprovar exige prioridade definida', () => {
    const g = new Guia('g1', 'AGUARDANDO_ANALISE', null);
    expect(() => g.regular(decisao('APROVAR'), 'R')).toThrow('Defina a prioridade antes de aprovar');
  });

  it('aprovar com classificação na mesma decisão gera dois eventos e vai para AGUARDANDO_VAGA', () => {
    const g = new Guia('g1', 'AGUARDANDO_ANALISE', null);
    g.regular(decisao('APROVAR', { prioridade: 1 }), 'R');
    expect(g.status).toBe('AGUARDANDO_VAGA');
    expect(g.statusMudou).toBe(true);
    expect(g.eventos.map((e) => e.tipo)).toEqual(['PRIORIDADE', 'STATUS']);
  });

  it('só aprova guia em análise', () => {
    const g = new Guia('g1', 'DEVOLVIDO', 2);
    expect(() => g.regular(decisao('APROVAR'), 'R')).toThrow(new ErroConflito('Só guias em análise podem ser aprovadas'));
  });

  it.each(['DEVOLVER', 'INDEFERIR'])('%s exige motivo', (acao) => {
    const g = new Guia('g1', 'AGUARDANDO_ANALISE', 2);
    expect(() => g.regular(decisao(acao), 'R')).toThrow('Motivo obrigatório');
  });

  it('devolver mantém a guia aberta (não perde o lugar na fila)', () => {
    const g = new Guia('g1', 'AGUARDANDO_ANALISE', 2);
    g.regular(decisao('DEVOLVER', { justificativa: 'Falta exame' }), 'R');
    expect(g.status).toBe('DEVOLVIDO');
    expect(g.eventos[0]).toMatchObject({ tipo: 'STATUS', status: 'DEVOLVIDO', observacao: 'Falta exame' });
  });

  it('devolver o que já está devolvido é conflito', () => {
    const g = new Guia('g1', 'DEVOLVIDO', 2);
    expect(() => g.regular(decisao('DEVOLVER', { justificativa: 'x' }), 'R')).toThrow('Guia já está nessa situação');
  });

  it.each(['AGENDADO', 'ENCERRADO', 'INDEFERIDO'] as const)('guia %s já saiu da fila de regulação', (st) => {
    const g = new Guia('g1', st, 2);
    expect(() => g.regular(decisao('PRIORIDADE', { prioridade: 1, justificativa: 'x' }), 'R')).toThrow('Guia já saiu da fila de regulação');
  });

  it('falha no meio não altera nada (atomicidade do agregado)', () => {
    const g = new Guia('g1', 'AGUARDANDO_ANALISE', 3);
    expect(() => g.regular(decisao('INDEFERIR', { prioridade: 1 }), 'R')).toThrow('Justificativa obrigatória para reclassificar');
    const h = new Guia('g2', 'AGUARDANDO_ANALISE', null);
    expect(() => h.regular(decisao('DEVOLVER', { prioridade: 1 }), 'R')).toThrow('Motivo obrigatório');
    expect([h.prioridade, h.eventos.length, h.regulador]).toEqual([null, 0, null]);
  });
});

describe('DecisaoDeRegulacao', () => {
  it('rejeita ação desconhecida', () => {
    expect(() => decisao('APAGAR')).toThrow('Ação inválida');
  });
  it.each([0, 5, 'x', 2.5 + 3])('rejeita prioridade fora de 1..4: %p', (p) => {
    expect(() => decisao('PRIORIDADE', { prioridade: p })).toThrow('Prioridade inválida');
  });
  it('aceita prioridade como texto de formulário', () => {
    expect(decisao('PRIORIDADE', { prioridade: '3' }).prioridade).toBe(3);
  });
});

describe('Agregado Guia — transições manuais', () => {
  it.each([
    ['DEVOLVIDO', 'AGUARDANDO_ANALISE', 'guia.reenviar'],
    ['AGUARDANDO_VAGA', 'AGENDADO', 'guia.agendar'],
    ['AGENDADO', 'AGUARDANDO_VAGA', 'guia.agendar'],
    ['AGENDADO', 'ENCERRADO', 'guia.agendar'],
  ] as const)('%s -> %s exige %s', (de, para, perm) => {
    expect(new Guia('g', de, 1).permissaoParaMudarPara(para)).toBe(perm);
  });

  it('mesmo status: nada a fazer', () => {
    expect(new Guia('g', 'AGENDADO', 1).permissaoParaMudarPara('AGENDADO')).toBeNull();
  });

  it('transição fora da tabela orienta a usar a regulação', () => {
    expect(() => new Guia('g', 'AGUARDANDO_ANALISE', 1).permissaoParaMudarPara('AGUARDANDO_VAGA')).toThrow(
      'Mudança de AGUARDANDO_ANALISE para AGUARDANDO_VAGA não permitida (use o módulo de regulação)',
    );
  });
});
