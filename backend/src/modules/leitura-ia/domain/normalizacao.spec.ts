import { camposLidos, chavesDeBusca, EncontradosNoCadastro, lerData, montarSugestao } from './normalizacao';

const nada: EncontradosNoCadastro = { paciente: null, cid: null, procedimento: null, unidade: null };
const HOJE = '2026-12-14';

describe('lerData', () => {
  it.each([
    ['2026-12-01', '2026-12-01'],
    ['2026-12-01T10:00:00Z', '2026-12-01'],
    ['14/03/1961', '1961-03-14'],
    ['14-03-1961', '1961-03-14'],
    ['4.3.1961', '1961-03-04'],
    ['14/03/61', '1961-03-14'],
    ['14/03/26', '2026-03-14'],
    [' 01/12/2026 ', '2026-12-01'],
  ])('%s -> %s', (e, s) => expect(lerData(e)).toBe(s));

  it.each(['31/02/2026', '2026-02-30', '14/13/2026', 'ontem', '', null, undefined, { a: 1 }])('ilegível: %p', (e) =>
    expect(lerData(e)).toBeNull(),
  );
});

describe('chavesDeBusca', () => {
  it('só busca CPF válido, CID normalizado, código SIGTAP de 10 dígitos e unidade sem prefixo', () => {
    expect(
      chavesDeBusca({
        cpf: { valor: '529.982.247-25' },
        cid: 'h25.9',
        codigoSigtap: '04.05.05.037-2',
        procedimento: { valor: ' Cirurgia de catarata ' },
        unidadeSolicitante: 'UBS Maria Helena',
      }),
    ).toEqual({ cpf: '52998224725', cns: null, cid: 'H259', codigoSigtap: '0405050372', procedimentoNome: 'Cirurgia de catarata', unidadeNome: 'Maria Helena' });
    expect(chavesDeBusca({ cpf: '529.982.247-24', codigoSigtap: '0405', unidadeSolicitante: 'psf  Centro' })).toEqual({
      cpf: null, cns: null, cid: null, codigoSigtap: null, procedimentoNome: null, unidadeNome: 'Centro',
    });
  });

  it('CNS com 15 dígitos também é chave (paciente sem CPF)', () => {
    expect(chavesDeBusca({ cns: { valor: '702 6481 3905 7318' } })).toMatchObject({ cpf: null, cns: '702648139057318' });
    expect(chavesDeBusca({ cns: '7026' }).cns).toBeNull();
  });
});

describe('montarSugestao', () => {
  it('textos: aparados e com espaços simples; valor direto (sem objeto) aceito', () => {
    const s = montarSugestao({ pacienteNome: { valor: '  Maria   da  Silva ', confianca: 0.97 }, medico: 'Dra. Cláudia' }, HOJE, nada);
    expect(s.pacienteNome).toEqual({ valor: 'Maria da Silva', confianca: 0.97, valido: true });
    expect(s.medico).toEqual({ valor: 'Dra. Cláudia', confianca: null, valido: true });
    expect(s.nomeMae).toEqual({ valor: null, confianca: null, valido: false });
  });

  it('confiança fora de 0..1 ou não numérica vira null', () => {
    for (const confianca of [1.2, -0.1, '0.9', null]) {
      expect(montarSugestao({ crm: { valor: 'CRM 1', confianca } }, HOJE, nada).crm).toMatchObject({ confianca: null });
    }
    expect(montarSugestao({ crm: { valor: 'CRM 1', confianca: 0 } }, HOJE, nada).crm).toMatchObject({ confianca: 0 });
  });

  it('objeto no lugar de texto não vira "[object Object]"', () => {
    expect(montarSugestao({ pacienteNome: { valor: { x: 1 } } }, HOJE, nada).pacienteNome).toEqual({ valor: null, confianca: null, valido: false });
  });

  it('telefone: só dígitos, 10 ou 11', () => {
    expect(montarSugestao({ telefone: '(31) 98888-1234' }, HOJE, nada).telefone).toEqual({ valor: '31988881234', confianca: null, valido: true });
    expect(montarSugestao({ telefone: '9888-1234' }, HOJE, nada).telefone).toMatchObject({ valor: '98881234', valido: false });
  });

  it('CPF: DV conferido; inválido com motivo; paciente existente só com CPF válido', () => {
    const pac = { ...nada, paciente: { id: 'p1', nome: 'Maria' } };
    const ok = montarSugestao({ cpf: { valor: '529.982.247-25', confianca: 0.88 } }, HOJE, pac);
    expect(ok.cpf).toEqual({ valor: '52998224725', confianca: 0.88, valido: true });
    expect(ok.pacienteExistente).toEqual({ id: 'p1', nome: 'Maria' });
    const ruim = montarSugestao({ cpf: '529.982.247-24' }, HOJE, pac);
    expect(ruim.cpf).toEqual({ valor: '52998224724', confianca: null, valido: false, motivo: 'CPF inválido ou ilegível' });
    expect(ruim.pacienteExistente).toBeUndefined();
    expect(montarSugestao({}, HOJE, nada).cpf).toEqual({ valor: null, confianca: null, valido: false, motivo: 'CPF inválido ou ilegível' });
  });

  it('CNS: 15 dígitos, com a mensagem do legado', () => {
    expect(montarSugestao({ cns: '700 0000 0000 0005' }, HOJE, nada).cns).toEqual({ valor: '700000000000005', confianca: null, valido: true });
    expect(montarSugestao({ cns: '7000' }, HOJE, nada).cns).toEqual({ valor: '7000', confianca: null, valido: false, motivo: 'CNS deve ter 15 dígitos' });
    expect(montarSugestao({}, HOJE, nada).cns).toEqual({ valor: null, confianca: null, valido: false });
  });

  it('paciente existente achado pelo CNS (sem CPF válido)', () => {
    const pac = { ...nada, paciente: { id: 'p1', nome: 'Maria' } };
    expect(montarSugestao({ cns: '702648139057318' }, HOJE, pac).pacienteExistente).toEqual({ id: 'p1', nome: 'Maria' });
    expect(montarSugestao({ cpf: '529.982.247-24', cns: '7026' }, HOJE, pac).pacienteExistente).toBeUndefined();
  });

  it('datas: normalizadas; futura inválida (pelo "hoje" do relógio); ilegível com motivo', () => {
    const s = montarSugestao({ nascimento: '14/03/1961', dataSolicitacao: '2026-12-15' }, HOJE, nada);
    expect(s.nascimento).toEqual({ valor: '1961-03-14', confianca: null, valido: true });
    expect(s.dataSolicitacao).toEqual({ valor: '2026-12-15', confianca: null, valido: false });
    expect(montarSugestao({ dataSolicitacao: '2026-12-14' }, HOJE, nada).dataSolicitacao).toMatchObject({ valido: true });
    expect(montarSugestao({ nascimento: '31/02/1961' }, HOJE, nada).nascimento).toEqual({
      valor: null, confianca: null, valido: false, motivo: 'Data ilegível: 31/02/1961',
    });
  });

  it('CID: válido só se existe no SIGTAP (devolve o nome)', () => {
    const achou = { ...nada, cid: { codigo: 'H259', nome: 'Catarata senil' } };
    expect(montarSugestao({ cid: 'H25.9' }, HOJE, achou).cid).toEqual({ valor: 'H259', confianca: null, valido: true, nome: 'Catarata senil' });
    expect(montarSugestao({ cid: 'Z99.9' }, HOJE, nada).cid).toEqual({ valor: 'Z999', confianca: null, valido: false, motivo: 'CID não encontrado no SIGTAP' });
    expect(montarSugestao({}, HOJE, nada).cid).toEqual({ valor: null, confianca: null, valido: false });
  });

  it('procedimento: casado vira nome do catálogo com id; senão motivo; confiança do código quando não veio o nome', () => {
    const achou = { ...nada, procedimento: { id: 7, nome: 'FACECTOMIA' } };
    const s = montarSugestao({ codigoSigtap: { valor: '04.05.05.037-2', confianca: 0.7 }, procedimento: 'catarata' }, HOJE, achou);
    expect(s.codigoSigtap).toEqual({ valor: '0405050372', confianca: 0.7, valido: true });
    expect(s.procedimento).toEqual({ valor: 'FACECTOMIA', confianca: null, valido: true, id: 7 });
    expect(montarSugestao({ codigoSigtap: { valor: '0405050372', confianca: 0.7 } }, HOJE, achou).procedimento).toMatchObject({ confianca: 0.7 });
    expect(montarSugestao({ procedimento: 'Algo raro' }, HOJE, nada).procedimento).toEqual({
      valor: 'Algo raro', confianca: null, valido: false, motivo: 'Procedimento fora do catálogo: escolha manualmente',
    });
  });

  it('unidade: casada pelo cadastro; senão motivo (só se veio o nome)', () => {
    const achou = { ...nada, unidade: { id: 3, nome: 'UBS Maria Helena' } };
    expect(montarSugestao({ unidadeSolicitante: 'PSF Maria Helena' }, HOJE, achou).unidadeSolicitante).toEqual({
      valor: 'UBS Maria Helena', confianca: null, valido: true, id: 3,
    });
    expect(montarSugestao({ unidadeSolicitante: 'UBS X' }, HOJE, nada).unidadeSolicitante).toMatchObject({
      valido: false, motivo: 'Unidade não cadastrada: escolha manualmente',
    });
    expect(montarSugestao({}, HOJE, nada).unidadeSolicitante).toEqual({ valor: null, confianca: null, valido: false });
  });

  it('camposLidos conta só os campos com valor', () => {
    const s = montarSugestao({ pacienteNome: 'Ana', cpf: '52998224725', cid: 'H259' }, HOJE, { ...nada, paciente: { id: 'p', nome: 'Ana' } });
    expect(camposLidos(s)).toBe(3);
  });
});
