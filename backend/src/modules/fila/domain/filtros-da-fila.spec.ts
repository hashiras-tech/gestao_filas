import { ErroValidacao } from '../../../shared/domain/erros';
import { UsuarioAutenticado } from '../../../shared/domain/usuario-autenticado';
import { FiltrosDaFila } from './filtros-da-fila';

const usuario = (permissoes: string[], unidadeId: number | null = null) =>
  new UsuarioAutenticado({ id: 1, nome: 'U', papel: 'X', papelNome: 'X', permissoes: permissoes as never, unidadeId });

describe('FiltrosDaFila', () => {
  it('sem nada: nenhum critério', () => {
    expect(FiltrosDaFila.de({}).criterios).toEqual({});
    expect(FiltrosDaFila.de(undefined).criterios).toEqual({});
  });

  it('busca livre: apara; dígitos só a partir de 3', () => {
    expect(FiltrosDaFila.de({ q: '  Maria ' }).criterios).toEqual({ q: 'Maria' });
    expect(FiltrosDaFila.de({ q: '12' }).criterios).toEqual({ q: '12' });
    expect(FiltrosDaFila.de({ q: '123.4' }).criterios).toEqual({ q: '123.4', digitos: '1234' });
    expect(FiltrosDaFila.de({ q: '   ' }).criterios).toEqual({});
  });

  it('ids: zero e lixo são ignorados (exceto unidade, que aceita qualquer inteiro)', () => {
    expect(FiltrosDaFila.de({ procedimentoId: '0', especialidadeId: 'x', regiaoId: '3', prestadorId: '7.9' }).criterios).toEqual({
      regiaoId: 3,
      prestadorId: 7,
    });
    expect(FiltrosDaFila.de({ unidadeId: '0' }).criterios).toEqual({ unidadeId: 0 });
    expect(FiltrosDaFila.de({ unidadeId: '' }).criterios).toEqual({});
  });

  it('prioridade: "sem" ou número', () => {
    expect(FiltrosDaFila.de({ prioridade: 'sem' }).criterios).toEqual({ prioridade: 'sem' });
    expect(FiltrosDaFila.de({ prioridade: '2' }).criterios).toEqual({ prioridade: 2 });
    expect(FiltrosDaFila.de({ prioridade: '0' }).criterios).toEqual({});
  });

  it('CID normalizado como no SIGTAP ("h25.9" -> "H259")', () => {
    expect(FiltrosDaFila.de({ cid: 'h25.9' }).criterios).toEqual({ cid: 'H259' });
  });

  it('status: lista, ABERTOS ou inválido', () => {
    expect(FiltrosDaFila.de({ status: 'AGENDADO,ENCERRADO' }).criterios.status).toEqual(['AGENDADO', 'ENCERRADO']);
    expect(FiltrosDaFila.de({ status: 'ABERTOS' }).criterios.status).toEqual(['AGUARDANDO_ANALISE', 'AGUARDANDO_VAGA', 'DEVOLVIDO']);
    expect(() => FiltrosDaFila.de({ status: 'AGENDADO,SUMIU' })).toThrow(new ErroValidacao('Status inválido'));
  });

  it('datas AAAA-MM-DD; data inválida é 400 (e não erro do banco)', () => {
    expect(FiltrosDaFila.de({ de: '2026-01-01', ate: '2026-02-01' }).criterios).toEqual({ de: '2026-01-01', ate: '2026-02-01' });
    expect(() => FiltrosDaFila.de({ de: '2026-02-30' })).toThrow('Data inválida');
    expect(() => FiltrosDaFila.de({ ate: 'ontem' })).toThrow('Data inválida');
  });

  it('textos, idade (aceita 0), espera e janela em dias', () => {
    expect(
      FiltrosDaFila.de({ tipo: 'EXAME', instrumento: 'BPA', origem: 'ACERVO', caixa: ' cx 1 ', idadeMin: '0', idadeMax: '60', esperaMin: '30', dias: '0' })
        .criterios,
    ).toEqual({ tipo: 'EXAME', instrumento: 'BPA', origem: 'ACERVO', caixa: 'cx 1', idadeMin: 0, idadeMax: 60, esperaMin: 30 });
  });

  it('parâmetro repetido na URL vale o primeiro', () => {
    expect(FiltrosDaFila.de({ tipo: ['EXAME', 'CIRURGIA'] }).criterios).toEqual({ tipo: 'EXAME' });
  });

  describe('escopo', () => {
    it('sem escopo.unidade: mantém o filtro escolhido', () => {
      expect(FiltrosDaFila.de({ unidadeId: '5' }).noEscopoDe(usuario(['fila.ver'], 9)).criterios.unidadeId).toBe(5);
    });

    it('com escopo.unidade: força a unidade do usuário, ignorando a pedida', () => {
      expect(FiltrosDaFila.de({ unidadeId: '5' }).noEscopoDe(usuario(['escopo.unidade'], 9)).criterios.unidadeId).toBe(9);
    });

    it('com escopo.unidade e sem unidade: -1 (não vê nada)', () => {
      expect(FiltrosDaFila.de({}).noEscopoDe(usuario(['escopo.unidade'], null)).criterios.unidadeId).toBe(-1);
    });
  });

  it('painel: só especialidade, tipo, região e janela em dias', () => {
    const f = FiltrosDaFila.paraPainel({ especialidadeId: '1', tipo: 'EXAME', regiaoId: '2', dias: '30', unidadeId: '4', q: 'x', status: 'SUMIU' });
    expect(f.criterios).toEqual({ especialidadeId: 1, tipo: 'EXAME', regiaoId: 2, dias: 30 });
    expect(f.comStatus(['AGENDADO']).criterios.status).toEqual(['AGENDADO']);
  });
});
