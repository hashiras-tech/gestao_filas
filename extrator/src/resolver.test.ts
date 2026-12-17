import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cnsValido, cpfValido, dataIso } from '../../api/src/core/validacao';
import { LeituraGuia } from './prompt';
import { Catalogo, combinar, decidirCid, descricaoCombina, distancia1, interpretacoesCid, repararRepeticao, resolver, votarCaixinhas, votarProcedimento } from './resolver';

const vazio = { valor: null, confianca: 0 };
const leitura = (p: Partial<Record<keyof LeituraGuia, unknown>>): LeituraGuia => ({
  tipo_documento: 'aih', paciente_nome: vazio, paciente_cpf: { ...vazio, rotulo: null }, paciente_cns: { ...vazio, rotulo: null },
  data_nascimento: vazio, paciente_telefone: vazio, nome_mae: vazio, unidade_solicitante: vazio, cnes_solicitante: vazio,
  procedimento_descricao: vazio, procedimento_codigo: vazio, cid_principal: vazio, data_solicitacao: vazio, medico_solicitante: vazio,
  carater: vazio, documentos_profissionais: vazio, ...p,
} as LeituraGuia);
const cat: Catalogo = {
  unidades: [{ id: 3, nome: 'UBS Santa Rita' }, { id: 7, nome: 'Hospital São Judas Tadeu' }],
  procedimentos: [{ id: 12, nome: 'REVISAO DE ARTROPLASTIA DE QUADRIL', sigtapCodigo: '0408040076', especialidadeId: 2 }],
  cids: ['M169', 'H330', 'H331'],
};
const HOJE = '2026-12-04';

test('validações de documento e data', () => {
  assert.ok(cpfValido('52998224725'));
  assert.ok(!cpfValido('52998224724'));
  assert.ok(cnsValido('898001234567891')); // sintético: soma ponderada múltipla de 11
  assert.ok(!cnsValido('898001234567892'));
  assert.equal(dataIso('13/05/1942'), '1942-05-13');
  assert.equal(dataIso('27/10/52'), '1952-10-27');
  // Datas tabuladas (caixinhas ou células).
  for (const v of ['1/8/25', '1 | 8 | 25', '1|8|25', '1 8 25', '1 / 8 / 25', '01-08-2025']) assert.equal(dataIso(v), '2025-08-01', v);
  for (const v of ['1/8', '18/25', '1 8', '1//8/25']) assert.equal(dataIso(v), null, v);
  assert.equal(dataIso('1/8/25'), '2025-08-01');
  assert.equal(dataIso('31/02/2020'), null);
});

test('campos do paciente, procedimento por código e CID', () => {
  const r = resolver(leitura({
    paciente_nome: { valor: 'Valya Pereira Guimarães', confianca: 0.8 },
    paciente_cpf: { valor: '529.982.247-25', confianca: 0.9, rotulo: 'CPF' },
    data_nascimento: { valor: '27/10/52', confianca: 0.9 },
    unidade_solicitante: { valor: 'Santa Rita', confianca: 0.7 },
    procedimento_codigo: { valor: '04 08 04 00 76', confianca: 0.95 },
    cid_principal: { valor: 'M16.9', confianca: 0.9 },
    data_solicitacao: { valor: '27/04/26', confianca: 0.9 },
  }), cat, HOJE);
  assert.equal(r.campos.nome?.valor, 'VALYA PEREIRA GUIMARÃES');
  assert.equal(r.campos.cpf?.valor, '52998224725');
  assert.equal(r.campos.nascimento?.valor, '1952-10-27');
  assert.equal(r.campos.unidadeId?.valor, '3');
  assert.equal(r.campos.procedimentoId?.valor, '12');
  assert.equal(r.campos.especialidadeId?.valor, '2');
  assert.equal(r.campos.cid?.valor, 'M169');
  assert.equal(r.campos.dataSolicitacao?.valor, '2026-04-27');
  assert.deepEqual(r.invalidos, []);
});

test('CPF inválido fica com confiança 0; CNS inválido fica vazio; ambos pedem reserva', () => {
  const r = resolver(leitura({
    paciente_cpf: { valor: '52998224724', confianca: 0.9, rotulo: 'CPF' },
    paciente_cns: { valor: '898001234567892', confianca: 0.9, rotulo: 'CNS' },
  }), cat, HOJE);
  assert.equal(r.campos.cpf?.confianca, 0);
  assert.equal(r.campos.cns, undefined);
  assert.deepEqual(r.invalidos.sort(), ['paciente_cns', 'paciente_cpf']);
});

test('número trocado de campo e CPF do profissional', () => {
  const r = resolver(leitura({ paciente_cpf: { valor: '898001234567891', confianca: 0.9, rotulo: 'CNS' } }), cat, HOJE);
  assert.equal(r.campos.cns?.valor, '898001234567891');
  const r2 = resolver(leitura({ paciente_cpf: { valor: '52998224725', confianca: 0.9, rotulo: 'Nº documento do profissional solicitante' } }), cat, HOJE);
  assert.equal(r2.campos.cpf, undefined);
});

test('CID só com categoria pede a subcategoria ao revisor', () => {
  const r = resolver(leitura({ cid_principal: { valor: 'H33', confianca: 0.9 } }), cat, HOJE);
  assert.equal(r.campos.cid, undefined);
  assert.match(r.avisos.join(), /H330/);
});

test('procedimento pela descrição quando o código não bate; data futura descartada', () => {
  const r = resolver(leitura({
    procedimento_descricao: { valor: 'Revisão de artroplastia quadril', confianca: 0.8 },
    data_solicitacao: { valor: '01/01/2027', confianca: 0.9 },
  }), cat, HOJE);
  assert.equal(r.campos.procedimentoId?.valor, '12');
  assert.ok(r.campos.procedimentoId!.confianca < 0.8);
  assert.equal(r.campos.dataSolicitacao, undefined);
});

test('combinar: a leitura que valida vence', () => {
  const a = resolver(leitura({ paciente_cpf: { valor: '52998224724', confianca: 0.9, rotulo: 'CPF' } }), cat, HOJE);
  const b = resolver(leitura({ paciente_cpf: { valor: '52998224725', confianca: 0.7, rotulo: 'CPF' } }), cat, HOJE);
  const c = combinar(a, b);
  assert.equal(c.campos.cpf?.valor, '52998224725');
  assert.deepEqual(c.invalidos, []);
  assert.equal(c.avisos.length, 0);
});

test('código que não combina com a descrição fica com confiança baixa', () => {
  const r = resolver(leitura({
    procedimento_codigo: { valor: '0408040076', confianca: 0.95 },
    procedimento_descricao: { valor: 'Facectomia com implante de lente', confianca: 0.9 },
  }), cat, HOJE);
  assert.equal(r.campos.procedimentoId?.valor, '12');
  assert.ok(r.campos.procedimentoId!.confianca <= 0.4);
  assert.match(r.avisos.join(), /confira/);
});

test('código com um dígito a mais/trocado sugere o único código próximo do catálogo', () => {
  assert.ok(distancia1('04080400761', '0408040076'));
  assert.ok(distancia1('0408040176', '0408040076'));
  assert.ok(!distancia1('0401010076', '0408040076'));
  const r = resolver(leitura({ procedimento_codigo: { valor: '04080400761', confianca: 0.9 } }), cat, HOJE);
  assert.equal(r.campos.procedimentoId?.valor, '12');
  assert.ok(r.campos.procedimentoId!.confianca <= 0.5);
  assert.match(r.avisos.join(), /mais próximo/);
  assert.deepEqual(r.invalidos, []);
});

test('telefone nunca passa de 70% e formato estranho gera aviso', () => {
  const ok = resolver(leitura({ paciente_telefone: { valor: '(31) 97305-2442', confianca: 0.95 } }), cat, HOJE);
  assert.equal(ok.campos.telefone?.valor, '31973052442');
  assert.equal(ok.campos.telefone?.confianca, 0.7);
  const ruim = resolver(leitura({ paciente_telefone: { valor: '3117305244', confianca: 0.95 } }), cat, HOJE);
  assert.ok(ruim.campos.telefone!.confianca <= 0.35);
  assert.match(ruim.avisos.join(), /Telefone/);
});

test('votação das caixinhas: verificador, profissional, inventados e confirmação do telefone', () => {
  const base = resolver(leitura({
    paciente_cns: { valor: '70264813905731', confianca: 0.9, rotulo: 'CNS' }, // 14 dígitos: inválido
    paciente_telefone: { valor: '31973015214', confianca: 0.95 },             // divisória lida como 1
  }), cat, HOJE);
  assert.equal(base.campos.cns, undefined);
  const r = votarCaixinhas(base, {
    cns: [
      { valor: '702648139057318', rotulo: 'Cartão Nacional de Saúde (CNS)' },
      { valor: '702648139057318', rotulo: 'CNS' },
      { valor: '123456789012345', rotulo: 'CNS' },                         // inventado
      { valor: '700000000000000', rotulo: 'CNS' },                         // inventado
    ],
    cpf: [{ valor: '52998224725', rotulo: 'Nº documento (CNS/CPF) do profissional solicitante' }], // do médico
    telefone: [
      { valor: '31973052442', rotulo: 'Telefone de contato' },
      { valor: '31973052442', rotulo: 'Telefone' },
      { valor: '11999999999', rotulo: 'Telefone' },                        // inventado
      { valor: '973052442', rotulo: 'Telefone' },                          // cortado (sem DDD)
    ],
  });
  assert.equal(r.campos.cns?.valor, '702648139057318');
  assert.equal(r.campos.cns?.confianca, 0.95);
  assert.equal(r.campos.cpf, undefined);
  assert.equal(r.campos.telefone?.valor, '31973052442');
  assert.equal(r.campos.telefone?.confianca, 0.7);
  assert.ok(!r.avisos.some((a) => /^CNS|^Telefone/.test(a)));
});

test('telefone lido uma vez só fica com confiança baixa e aviso', () => {
  const base = resolver(leitura({}), cat, HOJE);
  const r = votarCaixinhas(base, { cns: [], cpf: [], telefone: [{ valor: '31973052442', rotulo: 'Telefone' }] });
  assert.equal(r.campos.telefone?.confianca, 0.4);
  assert.match(r.avisos.join(), /sem confirmação/);
});

test('CNS do médico nos recortes não vence o do paciente (exclusão + âncora + conflito)', () => {
  const PAC = '702648139057318', MED = '809153726405821';
  // Página inteira: CNS do paciente com um dígito perdido; documentos do médico listados.
  const base = resolver(leitura({
    paciente_cns: { valor: '70264813957318', confianca: 0.9, rotulo: 'CNS' },
    documentos_profissionais: { valor: `${MED}; 078.128.056-00`, confianca: 0.9 },
  }), cat, HOJE);
  // Recortes: o do médico aparece 3 vezes (rótulo cortado: só "CNS"), o do paciente 1 vez.
  const r = votarCaixinhas(base, {
    cns: [{ valor: MED, rotulo: 'CNS' }, { valor: MED, rotulo: 'CNS' }, { valor: MED, rotulo: 'CNS' }, { valor: PAC, rotulo: 'CNS' }],
    cpf: [], telefone: [],
  });
  assert.equal(r.campos.cns?.valor, PAC);
  // Sem a lista do médico: a âncora ainda escolhe o do paciente, mas com confiança baixa e aviso.
  const base2 = resolver(leitura({ paciente_cns: { valor: '70264813957318', confianca: 0.9, rotulo: 'CNS' } }), cat, HOJE);
  const r2 = votarCaixinhas(base2, {
    cns: [{ valor: MED, rotulo: 'CNS' }, { valor: MED, rotulo: 'CNS' }, { valor: PAC, rotulo: 'CNS' }], cpf: [], telefone: [],
  });
  assert.equal(r2.campos.cns?.valor, PAC);
  assert.equal(r2.campos.cns?.confianca, 0.4);
  assert.match(r2.avisos.join(), /leituras diferentes/);
  // Só o do médico nos recortes e longe da âncora: não ganha confiança alta.
  const r3 = votarCaixinhas(base2, { cns: [{ valor: MED, rotulo: 'CNS' }, { valor: MED, rotulo: 'CNS' }], cpf: [], telefone: [] });
  assert.equal(r3.campos.cns?.confianca, 0.4);
});

test('reparo de dígito repetido nas caixinhas (CNS)', () => {
  // "0|0|0|0" lido com um zero a mais → só remover um zero da sequência dá um CNS válido.
  const certo = '702648139057318';
  const comZeroExtra = '7026481390057318';
  assert.equal(repararRepeticao(comZeroExtra, 15, cnsValido), certo);
  const base = resolver(leitura({}), cat, HOJE);
  const r = votarCaixinhas(base, { cns: [{ valor: comZeroExtra, rotulo: 'CNS' }], cpf: [], telefone: [] });
  assert.equal(r.campos.cns?.valor, certo);
  assert.ok(r.campos.cns!.confianca >= 0.8);
  assert.equal(r.avisos.length, 0);
});

test('leitura da página com tamanho absurdo não derruba um CNS válido de 15 dígitos', () => {
  const base = resolver(leitura({ paciente_cns: { valor: '70101010111812916141917014', confianca: 0.9, rotulo: 'CNS' } }), cat, HOJE);
  const r = votarCaixinhas(base, { cns: [{ valor: '702648139057318', rotulo: 'CNS' }], cpf: [], telefone: [] });
  assert.equal(r.campos.cns?.valor, '702648139057318');
  assert.ok(r.campos.cns!.confianca >= 0.8);
  assert.ok(!r.avisos.some((a) => /^CNS/.test(a)));
});

test('CNS tabulado (grupos com espaço, tab, ponto, traço ou um dígito por célula) vira um número só', () => {
  for (const f of ['702 6481 3905 7318', '702\t6481\t3905\t7318', '702.6481.3905.7318', '702-6481-3905-7318', '7 0 2 6 4 8 1 3 9 0 5 7 3 1 8']) {
    const r = resolver(leitura({ paciente_cns: { valor: f, confianca: 0.9, rotulo: 'CNS' } }), cat, HOJE);
    assert.equal(r.campos.cns?.valor, '702648139057318', f);
  }
});

const SIG = new Map([['0405030169', 'VITRECTOMIA POSTERIOR COM INFUSAO DE PERFLUOCARBONO E ENDOLASER'], ['0408040076', 'REVISAO DE ARTROPLASTIA DE QUADRIL'],
  ['0405030177', 'VITRECTOMIA POSTERIOR']]);
const CIDS = new Set(['H33', 'H330', 'H332', 'H334', 'H335', 'I733', 'L73', 'M169', 'T33']);
const catRef: Catalogo = { ...cat, sigtap: SIG, cidsTodos: CIDS };

test('procedimento: tabulado, dígito a mais e fora do catálogo do município', () => {
  // Página leu errado; recortes leem "04.05.03.016-9" (tabulado) e "04050301069" (dígito a mais) → 0405030169.
  const base = resolver(leitura({ procedimento_codigo: { valor: '04050301069', confianca: 0.9 } }), cat, HOJE);
  const r = votarProcedimento(base, [{ valor: '0405030169', rotulo: 'Código' }, { valor: '04050301069', rotulo: 'Código' }], catRef, 'vitrectomia');
  assert.equal(r.procedimentoSigtap?.codigo, '0405030169');
  assert.ok(r.procedimentoSigtap!.confianca >= 0.9);
  assert.equal(r.campos.procedimentoId, undefined); // não está no catálogo do município (cat só tem 0408040076)
  assert.match(r.avisos.join(), /não está no catálogo do município/);
  // No catálogo do município: preenche o select.
  const r2 = votarProcedimento(resolver(leitura({}), cat, HOJE), [{ valor: '0408040076', rotulo: 'Código' }], catRef, 'revisão de artroplastia de quadril');
  assert.equal(r2.campos.procedimentoId?.valor, '12');
});

test('CID manuscrito: "1733" vira H33 quando compatível com o procedimento', () => {
  assert.ok(interpretacoesCid('1733').some((i) => i.codigo === 'H33'));
  const base = resolver(leitura({ cid_principal: { valor: '1733', confianca: 0.8 } }), cat, HOJE);
  const compat = new Set(['H330', 'H332', 'H334', 'H335']);
  const r = decidirCid(base, ['1733', 'H33'], catRef, compat);
  assert.equal(r.campos.cid?.valor, 'H33');
  assert.ok(r.campos.cid!.confianca >= 0.85);
  // Sem procedimento conhecido: escolhe, mas pede conferência.
  const r2 = decidirCid(base, ['1733'], catRef, new Set());
  assert.ok(['H33', 'I733', 'T33'].includes(r2.campos.cid!.valor));
  assert.ok(r2.campos.cid!.confianca <= 0.6);
  // CID exato e compatível: confiança alta, sem aviso.
  const r3 = decidirCid(resolver(leitura({ cid_principal: { valor: 'H33', confianca: 0.9 } }), cat, HOJE), [], catRef, compat);
  assert.equal(r3.campos.cid?.valor, 'H33');
  assert.equal(r3.campos.cid?.confianca, 0.95);
  assert.ok(!r3.avisos.some((a) => /^CID/.test(a)));
});

test('descrição abreviada combina com o nome SIGTAP; código certo não cai por causa da página', () => {
  assert.ok(descricaoCombina('FACO (P)', 'FACOEMULSIFICAÇÃO COM IMPLANTE DE LENTE INTRA-OCULAR DOBRAVEL'));
  assert.ok(descricaoCombina('Revisão de artroplastia', 'ARTROPLASTIA DE REVISÃO OU RECONSTRUÇÃO DO QUADRIL'));
  assert.ok(!descricaoCombina('Facectomia', 'REVISAO DE ARTROPLASTIA DE QUADRIL'));
  // Página leu outro código; recortes leem o certo 2x e a descrição confirma → confiança alta.
  const base = resolver(leitura({ procedimento_codigo: { valor: '0405030169', confianca: 0.9 } }), cat, HOJE);
  const r = votarProcedimento(base, [{ valor: '0408040076', rotulo: 'Código' }, { valor: '0408040076', rotulo: 'Código' }], catRef, 'revisão de artroplastia');
  assert.equal(r.procedimentoSigtap?.codigo, '0408040076');
  assert.equal(r.procedimentoSigtap?.confianca, 0.95);
});
