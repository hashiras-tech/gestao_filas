import { ErroValidacao } from '../../../shared/domain/erros';
import {
  ehResultadoSincrono, enviar, falhaNoEnvio, interpretarResultado, leituraAtiva, MSG_ERRO_PADRAO, MSG_SEM_RETORNO, semRetorno, SituacaoDaLeitura,
  tokenBearer,
} from './leitura';

const s = (status: SituacaoDaLeitura['status'], tentativas = 0, erro: string | null = null): SituacaoDaLeitura => ({ status, tentativas, erro });

describe('máquina de estados da leitura', () => {
  it('enviar: só PENDENTE vira ENVIADA, gastando uma tentativa', () => {
    expect(enviar(s('PENDENTE', 1, 'antes'))).toEqual(s('ENVIADA', 2, 'antes'));
    for (const st of ['ENVIADA', 'CONCLUIDA', 'ERRO'] as const) expect(enviar(s(st, 1))).toBeNull();
  });

  it('falha no envio: volta a PENDENTE com o erro; na 3ª tentativa vira ERRO', () => {
    expect(falhaNoEnvio(s('ENVIADA', 1), 'IA respondeu HTTP 500')).toEqual(s('PENDENTE', 1, 'IA respondeu HTTP 500'));
    expect(falhaNoEnvio(s('ENVIADA', 2), 'x')).toEqual(s('PENDENTE', 2, 'x'));
    expect(falhaNoEnvio(s('ENVIADA', 3), 'x')).toEqual(s('ERRO', 3, 'x'));
  });

  it('falha no envio: ignora se o retorno já chegou (não está mais ENVIADA)', () => {
    expect(falhaNoEnvio(s('CONCLUIDA', 1), 'x')).toBeNull();
    expect(falhaNoEnvio(s('PENDENTE', 1), 'x')).toBeNull();
  });

  it('erro limitado a 300 caracteres', () => {
    expect(falhaNoEnvio(s('ENVIADA', 1), 'e'.repeat(500))!.erro).toHaveLength(300);
  });

  it('sem retorno em 10 min: PENDENTE ou ERRO, mantendo o erro anterior', () => {
    expect(semRetorno(s('ENVIADA', 1))).toEqual(s('PENDENTE', 1, MSG_SEM_RETORNO));
    expect(semRetorno(s('ENVIADA', 3))).toEqual(s('ERRO', 3, MSG_SEM_RETORNO));
    expect(semRetorno(s('ENVIADA', 2, 'timeout'))).toEqual(s('PENDENTE', 2, 'timeout'));
    expect(semRetorno(s('PENDENTE', 1))).toBeNull();
  });
});

describe('interpretarResultado', () => {
  it('CONCLUIDA com campos e modelo (até 100 caracteres)', () => {
    expect(interpretarResultado({ status: 'CONCLUIDA', modelo: 'm'.repeat(150), campos: { cpf: '1' } })).toEqual({
      tipo: 'CONCLUIDA',
      campos: { cpf: '1' },
      modelo: 'm'.repeat(100),
    });
    expect(interpretarResultado({ campos: {} })).toEqual({ tipo: 'CONCLUIDA', campos: {}, modelo: null });
  });

  it('ERRO com mensagem (padrão quando ausente)', () => {
    expect(interpretarResultado({ status: 'ERRO', erro: 'Imagem desfocada', modelo: 'x' })).toEqual({ tipo: 'ERRO', erro: 'Imagem desfocada', modelo: 'x' });
    expect(interpretarResultado({ status: 'ERRO' })).toEqual({ tipo: 'ERRO', erro: MSG_ERRO_PADRAO, modelo: null });
  });

  it('sem "campos" (ou campos que não são objeto): 400', () => {
    for (const c of [{}, { campos: null }, { campos: 'x' }, { campos: [1] }, null, 'texto']) {
      expect(() => interpretarResultado(c)).toThrow(new ErroValidacao('Resultado sem "campos"'));
    }
  });

  it('JSON grande demais: 400', () => {
    expect(() => interpretarResultado({ campos: { observacoes: 'x'.repeat(70 * 1024) } })).toThrow('Resultado grande demais');
  });

  it('resposta 200 do push: síncrona só com campos ou status ERRO', () => {
    expect(ehResultadoSincrono({ campos: {} })).toBe(true);
    expect(ehResultadoSincrono({ status: 'ERRO' })).toBe(true);
    expect(ehResultadoSincrono({ aceito: true })).toBe(false);
    expect(ehResultadoSincrono(null)).toBe(false);
  });
});

describe('tokenBearer', () => {
  it('lê "Bearer <token>"; o resto é null', () => {
    expect(tokenBearer('Bearer abc')).toBe('abc');
    expect(tokenBearer('bearer abc')).toBeNull();
    expect(tokenBearer('Bearer ')).toBeNull();
    expect(tokenBearer('abc')).toBeNull();
    expect(tokenBearer(undefined)).toBeNull();
  });
});

describe('leituraAtiva', () => {
  it("ligada por padrão; só '1' liga", () => {
    expect(leituraAtiva({})).toBe(true);
    expect(leituraAtiva({ ia_leitura_ativa: '1' })).toBe(true);
    expect(leituraAtiva({ ia_leitura_ativa: '0' })).toBe(false);
    expect(leituraAtiva({ ia_leitura_ativa: 'sim' })).toBe(false);
  });
});
