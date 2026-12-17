import { celulaCsv, LinhaDoRelatorio, relatorioCsv } from './csv';

const linha = (o: Partial<LinhaDoRelatorio> = {}): LinhaDoRelatorio => ({
  posicao: 1, numero: 'G2026-100001', pacienteNome: 'Maria', cpf: '12345678909', procedimento: 'Catarata', sigtapCodigo: '0405050372',
  cid: 'H259', unidade: 'UBS Centro', regiao: 'Norte', prestador: null, prioridade: 2, dataEntrada: '2026-12-01', dias: 13,
  status: 'AGUARDANDO_VAGA', regulador: 'Dr. X', origem: 'DIGITAL', caixa: null, ...o,
});

describe('CSV do relatório', () => {
  it('escapa ; aspas e quebras de linha; nulo vira vazio', () => {
    expect(celulaCsv('simples')).toBe('simples');
    expect(celulaCsv('a;b')).toBe('"a;b"');
    expect(celulaCsv('diz "oi"')).toBe('"diz ""oi"""');
    expect(celulaCsv('a\nb')).toBe('"a\nb"');
    expect(celulaCsv('a\rb')).toBe('"a\rb"');
    expect(celulaCsv(null)).toBe('');
    expect(celulaCsv(undefined)).toBe('');
    expect(celulaCsv(0)).toBe('0');
  });

  it('BOM, cabeçalho, ";" e CRLF; prioridade pelo nome', () => {
    const csv = relatorioCsv([linha(), linha({ prioridade: null, pacienteNome: 'José; "Zé"', posicao: null })]);
    expect(csv.startsWith('﻿')).toBe(true);
    const [cab, l1, l2, ...resto] = csv.slice(1).split('\r\n');
    expect(resto).toEqual([]);
    expect(cab).toBe(
      'Posição;Nº guia;Paciente;CPF;Procedimento;SIGTAP;CID;Unidade solicitante;Região;Prestador;Prioridade;Entrada;Dias;Status;Regulador;Origem;Caixa',
    );
    expect(l1).toBe('1;G2026-100001;Maria;12345678909;Catarata;0405050372;H259;UBS Centro;Norte;;Amarelo;2026-12-01;13;AGUARDANDO_VAGA;Dr. X;DIGITAL;');
    expect(l2.split(';').slice(0, 4)).toEqual(['', 'G2026-100001', '"José', ' ""Zé"""']);
    expect(l2).toContain(';Sem classificação;');
  });

  it('paciente identificado só pelo CNS: célula de CPF vazia', () => {
    const [, l1] = relatorioCsv([linha({ cpf: null })]).slice(1).split('\r\n');
    expect(l1.split(';').slice(0, 5)).toEqual(['1', 'G2026-100001', 'Maria', '', 'Catarata']);
  });

  it('sem linhas: só o cabeçalho', () => {
    expect(relatorioCsv([]).split('\r\n')).toHaveLength(1);
  });
});

describe('celulaCsv — injeção de fórmula', () => {
  it.each(['=HYPERLINK("http://x")', '+1+1', '-2+3', '@SUM(A1)', '\tx'])('neutraliza %p com apóstrofo', (v) => {
    expect(celulaCsv(v).replace(/^"/, '').startsWith("'")).toBe(true);
  });
  it('não altera números negativos nem texto comum', () => {
    expect(celulaCsv(-3)).toBe('-3');
    expect(celulaCsv('Maria')).toBe('Maria');
  });
});
