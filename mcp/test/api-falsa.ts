import { ApiDoSistema, ErroDaApi, Sessao, UsoDeFerramenta } from '../src/application/portas/api-do-sistema';

/** Backend em memória: responde por caminho e guarda o que foi auditado. */
export class ApiFalsa implements ApiDoSistema {
  usos: UsoDeFerramenta[] = [];
  chamadas: { caminho: string; query?: Record<string, unknown> }[] = [];
  falharAuditoria = false;
  constructor(
    public sessaoAtual: Sessao,
    public respostas: Record<string, unknown> = {},
  ) {}
  async sessao() {
    return this.sessaoAtual;
  }
  async consultar<T>(caminho: string, query?: Record<string, unknown>): Promise<T> {
    this.chamadas.push({ caminho, query });
    const r = this.respostas[caminho];
    if (r instanceof ErroDaApi) throw r;
    if (r === undefined) throw new ErroDaApi(404, 'Não encontrado');
    return r as T;
  }
  async registrarUso(u: UsoDeFerramenta) {
    if (this.falharAuditoria) throw new ErroDaApi(502, 'Sistema de gestão da fila indisponível');
    this.usos.push(u);
  }
}

export const sessao = (...permissoes: string[]): Sessao => ({ nome: 'Dra. Teste', papel: 'REGULADOR', permissoes: ['mcp.usar', ...permissoes], unidadeId: null });

export const GUIA = {
  id: '6f1c1e4e-2b1a-4c55-9a3e-0d1d2b3c4d5e', numero: 'G2026-000123', pacienteNome: 'Maria Teste', cpf: '12345678909', cns: '702648139057318',
  telefone: '31999990001', nomeMae: 'Joana', procedimento: 'Vitrectomia', status: 'AGUARDANDO_VAGA', prioridade: 1, posicao: 2, totalFila: 9,
  dataEntrada: '2026-12-01', dias: 13, unidade: 'UBS Centro', anexoUrl: '/api/anexos/123.abc/x.png',
  historico: [{ data: '2026-12-02T10:00:00Z', tipo: 'PRIORIDADE', status: 'AGUARDANDO_ANALISE', prioridade: 1, usuario: 'Dra. Ana', justificativa: 'Classificação inicial' }],
  links: [{ url: 'https://lab.exemplo/r?token=segredo', descricao: 'Hemograma' }],
};
