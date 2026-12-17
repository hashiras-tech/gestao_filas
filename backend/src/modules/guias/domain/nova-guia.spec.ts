import { dataDeEntradaNaFila, origemDaGuia, SolicitacaoDeGuia, validarLinks } from './nova-guia';

const HOJE = '2026-12-14';
const base = { nome: ' Maria ', cpf: '529.982.247-25', nascimento: '1960-05-10', unidadeId: '1', procedimentoId: '2', dataSolicitacao: '2026-12-10' };

describe('SolicitacaoDeGuia', () => {
  it('normaliza CPF, nome e assume hoje como entrada', () => {
    const s = SolicitacaoDeGuia.criar(base, HOJE);
    expect(s.paciente).toMatchObject({ nome: 'Maria', cpf: '52998224725', cns: null });
    expect(s.dataEntradaInformada).toBe(HOJE);
  });

  it('basta o CNS: CPF fica nulo', () => {
    const s = SolicitacaoDeGuia.criar({ ...base, cpf: '', cns: '702 6481 3905 7318' }, HOJE);
    expect(s.paciente).toMatchObject({ cpf: null, cns: '702648139057318' });
  });

  it('sem CPF e sem CNS: pede um dos dois', () => {
    expect(() => SolicitacaoDeGuia.criar({ ...base, cpf: ' ' }, HOJE)).toThrow('Informe o CPF ou o CNS do paciente');
    expect(() => SolicitacaoDeGuia.criar({ ...base, cpf: undefined, cns: null }, HOJE)).toThrow('Informe o CPF ou o CNS do paciente');
  });

  it('CPF informado precisa ser válido mesmo com CNS válido', () => {
    expect(() => SolicitacaoDeGuia.criar({ ...base, cpf: '52998224724', cns: '702648139057318' }, HOJE)).toThrow('CPF inválido');
  });

  it('CPF com dígito errado', () => {
    expect(() => SolicitacaoDeGuia.criar({ ...base, cpf: '52998224724' }, HOJE)).toThrow('CPF inválido');
  });

  it('CNS com tamanho errado e com dígito verificador errado', () => {
    expect(() => SolicitacaoDeGuia.criar({ ...base, cns: '1234' }, HOJE)).toThrow('CNS deve ter 15 dígitos');
    expect(() => SolicitacaoDeGuia.criar({ ...base, cns: '702648139057319' }, HOJE)).toThrow('dígito verificador');
    expect(SolicitacaoDeGuia.criar({ ...base, cns: '702 6481 3905 7318' }, HOJE).paciente.cns).toBe('702648139057318');
  });

  it.each(['nome', 'nascimento', 'unidadeId', 'procedimentoId', 'dataSolicitacao'])('campo obrigatório: %s', (k) => {
    expect(() => SolicitacaoDeGuia.criar({ ...base, [k]: '  ' }, HOJE)).toThrow(`Campo obrigatório: ${k}`);
  });

  it('entrada no futuro ou malformada é inválida', () => {
    expect(() => SolicitacaoDeGuia.criar({ ...base, dataEntrada: '2026-12-15' }, HOJE)).toThrow('Data de entrada inválida');
    expect(() => SolicitacaoDeGuia.criar({ ...base, dataEntrada: '14/12/2026' }, HOJE)).toThrow('Data de entrada inválida');
  });

  it('nascimento impossível ou futuro é inválido', () => {
    expect(() => SolicitacaoDeGuia.criar({ ...base, nascimento: '2026-02-30' }, HOJE)).toThrow('Data de nascimento inválida');
    expect(() => SolicitacaoDeGuia.criar({ ...base, nascimento: '2030-01-01' }, HOJE)).toThrow('Data de nascimento inválida');
  });

  it('CID normalizado sem ponto', () => {
    expect(SolicitacaoDeGuia.criar({ ...base, cid: 'h25.9' }, HOJE).cid).toBe('H259');
  });
});

describe('validarLinks', () => {
  it('só https', () => {
    expect(() => validarLinks([{ url: 'http://x.com' }])).toThrow('Link deve começar com https://: http://x.com');
    expect(() => validarLinks([{ url: 'javascript:alert(1)' }])).toThrow('https://');
  });
  it('aceita JSON vindo de multipart', () => {
    expect(validarLinks('[{"url":"https://lab/x","descricao":" RX "}]')).toEqual([{ url: 'https://lab/x', descricao: 'RX' }]);
  });
  it('JSON quebrado', () => {
    expect(() => validarLinks('[{')).toThrow('Links inválidos');
  });
});

describe('regras de fila', () => {
  it('duplicidade mantém a data mais antiga', () => {
    expect(dataDeEntradaNaFila('2026-12-10', '2025-03-01')).toBe('2025-03-01');
    expect(dataDeEntradaNaFila('2025-01-01', '2025-03-01')).toBe('2025-01-01');
    expect(dataDeEntradaNaFila('2026-12-10', null)).toBe('2026-12-10');
  });
  it('acervo antes do corte, digital a partir dele', () => {
    expect(origemDaGuia('2026-11-30', '2026-12-01')).toBe('ACERVO');
    expect(origemDaGuia('2026-12-01', '2026-12-01')).toBe('DIGITAL');
  });
});
