import { ErroNaoAutenticado } from '../../../shared/domain/erros';
import { agenteDe, exigirSid, expiraEm, inatividadeMinDe, precisaRenovar, situacaoDaSessao } from './sessao';

const t0 = new Date('2026-12-14T15:00:00Z');
const mais = (min: number, seg = 0) => new Date(t0.getTime() + min * 60_000 + seg * 1000);
const aberta = { ultimoUso: t0, expiraEm: expiraEm(t0), encerradaEm: null };

describe('Sessão (domínio)', () => {
  it('sid ausente ou que não é uuid: sessão inválida', () => {
    for (const sid of [undefined, null, 1, '', 'abc', '123e4567-e89b-12d3-a456-42661417400']) {
      expect(() => exigirSid(sid)).toThrow(new ErroNaoAutenticado('Sessão inválida: entre novamente'));
    }
    expect(exigirSid('123e4567-e89b-12d3-a456-426614174000')).toBe('123e4567-e89b-12d3-a456-426614174000');
  });

  it('inatividade: parâmetro do sistema, padrão 15', () => {
    expect(inatividadeMinDe({ sessao_inatividade_min: '30' })).toBe(30);
    expect(inatividadeMinDe({})).toBe(15);
    expect(inatividadeMinDe({ sessao_inatividade_min: 'x' })).toBe(15);
    expect(inatividadeMinDe({ sessao_inatividade_min: '0' })).toBe(15);
  });

  it('limite absoluto de 8 h', () => {
    expect(expiraEm(t0).toISOString()).toBe('2026-12-14T23:00:00.000Z');
    expect(situacaoDaSessao(aberta, mais(8 * 60 - 1), 24 * 60)).toBe('ATIVA');
    expect(situacaoDaSessao(aberta, mais(8 * 60), 24 * 60)).toBe('VENCIDA');
  });

  it('parada além do limite: inativa; encerrada vence tudo', () => {
    expect(situacaoDaSessao(aberta, mais(14, 59), 15)).toBe('ATIVA');
    expect(situacaoDaSessao(aberta, mais(15), 15)).toBe('INATIVA');
    expect(situacaoDaSessao({ ...aberta, encerradaEm: t0 }, t0, 15)).toBe('ENCERRADA');
  });

  it('renova no máximo uma vez por minuto', () => {
    expect(precisaRenovar(aberta, mais(1))).toBe(false);
    expect(precisaRenovar(aberta, mais(1, 1))).toBe(true);
  });

  it('User-Agent cortado em 300; vazio vira null', () => {
    expect(agenteDe('x'.repeat(400))).toHaveLength(300);
    expect(agenteDe('')).toBeNull();
    expect(agenteDe(undefined)).toBeNull();
  });
});
