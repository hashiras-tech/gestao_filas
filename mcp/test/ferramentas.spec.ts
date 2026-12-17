import { CatalogoDeFerramentas, ErroDeFerramenta } from '../src/application/ferramentas';
import { ErroDaApi } from '../src/application/portas/api-do-sistema';
import { ApiFalsa, GUIA, sessao } from './api-falsa';

const nomes = (c: CatalogoDeFerramentas, ...p: string[]) => c.disponiveis(sessao(...p)).map((f) => f.nome).sort();

describe('CatalogoDeFerramentas', () => {
  it('SEM_PII: nunca oferece ferramenta com dado pessoal', () => {
    expect(nomes(new CatalogoDeFerramentas('SEM_PII'), 'fila.ver', 'paciente.ver', 'painel.ver', 'guia.cadastrar')).toEqual([
      'buscar_cid', 'buscar_procedimento_sigtap', 'catalogo_do_municipio', 'resumo_da_fila', 'status_do_leitor_ia', 'validar_documento',
    ]);
  });

  it('COMPLETO: oferece conforme as permissões do usuário', () => {
    const c = new CatalogoDeFerramentas('COMPLETO');
    expect(nomes(c, 'fila.ver')).toContain('listar_fila');
    expect(nomes(c, 'fila.ver')).not.toContain('detalhe_da_guia');
    expect(nomes(c)).not.toContain('resumo_da_fila');
  });

  it('chama o backend com os parâmetros mapeados e audita só os nomes dos argumentos', async () => {
    const api = new ApiFalsa(sessao(), { cid: [{ codigo: 'H25', nome: 'Catarata senil', compativel: true }] });
    const r = await new CatalogoDeFerramentas('SEM_PII').chamar(api, api.sessaoAtual, 'buscar_cid', { texto: ' catarata ', procedimentoId: '3' }, 'claude');
    expect(r).toEqual([{ codigo: 'H25', nome: 'Catarata senil', compativel: true }]);
    expect(api.chamadas).toEqual([{ caminho: 'cid', query: { q: 'catarata', procedimentoId: 3 } }]);
    expect(api.usos).toEqual([{ ferramenta: 'buscar_cid', argumentos: ['procedimentoId', 'texto'], perfil: 'SEM_PII', dadosPessoais: false, sucesso: true, cliente: 'claude' }]);
  });

  it('listar_fila e detalhe_da_guia: minimizam (sem CPF, CNS, telefone, mãe, anexo, URL de exame)', async () => {
    const api = new ApiFalsa(sessao('fila.ver', 'paciente.ver'), { guias: { total: 1, page: 1, size: 20, items: [GUIA] }, [`guias/${GUIA.id}`]: GUIA });
    const c = new CatalogoDeFerramentas('COMPLETO');
    const lista = await c.chamar(api, api.sessaoAtual, 'listar_fila', { busca: '12345678909' }, null);
    const det = await c.chamar(api, api.sessaoAtual, 'detalhe_da_guia', { id: GUIA.id }, null);
    expect(lista).toMatchObject({ total: 1, guias: [{ paciente: 'Maria Teste', posicaoNaFila: 2, prioridade: 'Vermelho' }] });
    expect(api.chamadas[0].query).toMatchObject({ q: '12345678909', status: 'ABERTOS', page: 1, size: 20 });
    expect(det).toMatchObject({ exames: ['Hemograma'], historico: [{ prioridade: 'Vermelho' }] });
    const saida = JSON.stringify([lista, det]);
    for (const segredo of ['12345678909', '702648139057318', '31999990001', 'Joana', '/api/anexos', 'token=segredo']) expect(saida).not.toContain(segredo);
    expect(JSON.stringify(api.usos)).not.toContain('12345678909');
    expect(api.usos.map((u) => u.dadosPessoais)).toEqual([true, true]);
  });

  it('ferramenta de PII não é executável no perfil SEM_PII, mesmo chamando pelo nome', async () => {
    const api = new ApiFalsa(sessao('fila.ver'), { guias: { items: [] } });
    await expect(new CatalogoDeFerramentas('SEM_PII').chamar(api, api.sessaoAtual, 'listar_fila', {}, null)).rejects.toThrow('Ferramenta indisponível: listar_fila');
    expect(api.chamadas).toHaveLength(0);
  });

  it('argumentos inválidos não chegam ao backend', async () => {
    const api = new ApiFalsa(sessao());
    await expect(new CatalogoDeFerramentas('SEM_PII').chamar(api, api.sessaoAtual, 'validar_documento', { tipo: 'rg', numero: '1' }, null)).rejects.toBeInstanceOf(ErroDeFerramenta);
    expect(api.usos).toHaveLength(0);
  });

  it('erro do backend vira erro da ferramenta (mensagem dele) e é auditado como falha', async () => {
    const api = new ApiFalsa(sessao('paciente.ver'), { [`guias/${GUIA.id}`]: new ErroDaApi(404, 'Guia não encontrada') });
    await expect(new CatalogoDeFerramentas('COMPLETO').chamar(api, api.sessaoAtual, 'detalhe_da_guia', { id: GUIA.id }, null)).rejects.toThrow('Guia não encontrada');
    expect(api.usos[0]).toMatchObject({ ferramenta: 'detalhe_da_guia', sucesso: false });
  });

  it('sem auditoria, sem dado: se o registro falhar, o resultado não é entregue', async () => {
    const api = new ApiFalsa(sessao('fila.ver'), { guias: { total: 1, page: 1, size: 20, items: [GUIA] } });
    api.falharAuditoria = true;
    await expect(new CatalogoDeFerramentas('COMPLETO').chamar(api, api.sessaoAtual, 'listar_fila', {}, null)).rejects.toThrow('indisponível');
  });
});
