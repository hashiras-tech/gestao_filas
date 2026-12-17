import { detalheParaAgente, guiaParaAgente } from './minimizacao';
import { argumentosParaAuditoria, ferramentaDisponivel } from './politica';

const pode = (...ps: string[]) => ps;

describe('política do MCP', () => {
  const pii = { nome: 'listar_fila', contemDadoPessoal: true, permissoes: ['fila.ver', 'paciente.ver'] };
  const publica = { nome: 'buscar_cid', contemDadoPessoal: false, permissoes: [] };

  it('ferramenta com dado pessoal só existe no perfil COMPLETO', () => {
    expect(ferramentaDisponivel(pii, 'SEM_PII', pode('fila.ver'))).toBe(false);
    expect(ferramentaDisponivel(pii, 'COMPLETO', pode('fila.ver'))).toBe(true);
  });
  it('respeita o RBAC do usuário (basta uma das permissões)', () => {
    expect(ferramentaDisponivel(pii, 'COMPLETO', pode('painel.ver'))).toBe(false);
    expect(ferramentaDisponivel(pii, 'COMPLETO', pode('paciente.ver'))).toBe(true);
    expect(ferramentaDisponivel(publica, 'SEM_PII', pode())).toBe(true);
  });
  it('auditoria guarda só os nomes dos argumentos', () => {
    expect(argumentosParaAuditoria({ q: '12345678909', status: 'ABERTOS' })).toEqual(['q', 'status']);
    expect(argumentosParaAuditoria(null)).toEqual([]);
  });
});

describe('minimização para o agente', () => {
  const guia = {
    id: 'g1', numero: 'G2026-000001', pacienteNome: 'Maria', cpf: '12345678909', cns: '702648139057318', telefone: '31999',
    procedimento: 'Vitrectomia', status: 'AGUARDANDO_VAGA', prioridade: 1, posicao: 3, totalFila: 10, dataEntrada: '2026-12-01',
    dias: 13, unidade: 'UBS Centro', anexoUrl: '/api/anexos/x/y.png', nomeMae: 'Joana',
    historico: [{ data: 'd', tipo: 'PRIORIDADE', status: 'AGUARDANDO_ANALISE', prioridade: 1, usuario: 'Dra' }],
    links: [{ url: 'https://lab/123?token=abc', descricao: 'Hemograma' }],
  };
  it('lista: nunca CPF, CNS, telefone, mãe ou anexo; prioridade por nome', () => {
    const g = guiaParaAgente(guia);
    expect(g).toMatchObject({ paciente: 'Maria', prioridade: 'Vermelho', posicaoNaFila: 3 });
    expect(JSON.stringify(g)).not.toMatch(/12345678909|702648139057318|31999|Joana|anexos/);
  });
  it('detalhe: histórico legível e exames só pela descrição (sem URL com token)', () => {
    const d = detalheParaAgente(guia);
    expect(d.exames).toEqual(['Hemograma']);
    expect(d.historico[0].prioridade).toBe('Vermelho');
    expect(JSON.stringify(d)).not.toMatch(/12345678909|token=abc|anexos/);
  });
});

import { cnpjValido, cnsValido, cpfValido } from './documentos';
describe('documentos', () => {
  it('validam pelo dígito verificador', () => {
    expect([cpfValido('52998224725'), cpfValido('52998224724')]).toEqual([true, false]);
    expect([cnsValido('702648139057318'), cnsValido('702648139057319')]).toEqual([true, false]);
    expect([cnpjValido('11222333000181'), cnpjValido('11222333000182')]).toEqual([true, false]);
  });
});
