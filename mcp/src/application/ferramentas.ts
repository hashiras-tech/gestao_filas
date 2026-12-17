import { z } from 'zod';
import { cnpjValido, cnsValido, cpfValido, soDigitos } from '../domain/documentos';
import { detalheParaAgente, guiaParaAgente } from '../domain/minimizacao';
import { argumentosParaAuditoria, ferramentaDisponivel, PerfilDoMcp, RegraDaFerramenta } from '../domain/politica';
import { ApiDoSistema, ErroDaApi, Sessao } from './portas/api-do-sistema';

export interface Ferramenta<S extends z.ZodObject = z.ZodObject> extends RegraDaFerramenta {
  titulo: string;
  descricao: string;
  entrada: S;
  executar(api: ApiDoSistema, args: z.infer<S>): Promise<unknown>;
}

const definir = <S extends z.ZodObject>(f: Ferramenta<S>) => f as unknown as Ferramenta;
const texto = (max = 120) => z.string().trim().max(max);
const id = z.coerce.number().int().positive();

/**
 * Ferramentas oferecidas aos agentes. Todas são só leitura e cada uma é UMA chamada à API do backend com o token
 * do usuário: RBAC, escopo por unidade e auditoria de visualização acontecem lá. Aqui ficam só a escolha do que
 * oferecer (perfil + permissões) e a minimização do que volta para o modelo.
 */
export const FERRAMENTAS: readonly Ferramenta[] = [
  definir({
    nome: 'buscar_procedimento_sigtap',
    titulo: 'Buscar procedimento no SIGTAP',
    descricao:
      'Procura procedimentos na tabela SIGTAP do SUS por código (prefixo numérico) ou parte do nome. Devolve código, nome, ' +
      'valor de referência, instrumentos (AIH/APAC/BPA) e se está no catálogo do município (noCatalogo).',
    contemDadoPessoal: false,
    permissoes: [],
    entrada: z.object({
      texto: texto().describe('código (ex.: 0405) ou parte do nome (ex.: catarata)'),
      grupo: z.string().regex(/^\d{2}$/).optional().describe('grupo SIGTAP de 2 dígitos, ex.: 04 = cirúrgicos'),
      instrumento: z.enum(['AIH', 'APAC', 'BPA']).optional(),
    }),
    executar: async (api, a) => (await api.consultar<unknown[]>('sigtap', { q: a.texto, grupo: a.grupo, instrumento: a.instrumento })).slice(0, 25),
  }),
  definir({
    nome: 'buscar_cid',
    titulo: 'Buscar CID-10',
    descricao:
      'Procura CID-10 por código ou descrição. Com procedimentoId (catálogo do município), os CIDs compatíveis com o ' +
      'procedimento segundo a SIGTAP vêm primeiro (campo compativel).',
    contemDadoPessoal: false,
    permissoes: [],
    entrada: z.object({ texto: texto(), procedimentoId: id.optional() }),
    executar: (api, a) => api.consultar('cid', { q: a.texto, procedimentoId: a.procedimentoId }),
  }),
  definir({
    nome: 'validar_documento',
    titulo: 'Validar CPF, CNS ou CNPJ',
    descricao: 'Confere o dígito verificador de um CPF, CNS (Cartão Nacional de Saúde) ou CNPJ. Não consulta cadastro.',
    contemDadoPessoal: false,
    permissoes: [],
    entrada: z.object({ tipo: z.enum(['cpf', 'cns', 'cnpj']), numero: texto(30) }),
    executar: async (_api, a) => {
      const d = soDigitos(a.numero);
      return { tipo: a.tipo, digitos: d.length, valido: a.tipo === 'cpf' ? cpfValido(d) : a.tipo === 'cns' ? cnsValido(d) : cnpjValido(d) };
    },
  }),
  definir({
    nome: 'catalogo_do_municipio',
    titulo: 'Catálogo do município',
    descricao: 'Procedimentos regulados pelo município (id, nome, tipo, código SIGTAP, valor), unidades, especialidades, regiões e a escala de prioridade.',
    contemDadoPessoal: false,
    permissoes: [],
    entrada: z.object({}),
    executar: async (api) => {
      const m = await api.consultar<Record<string, unknown>>('meta');
      return { procedimentos: m.procedimentos, unidades: m.unidades, especialidades: m.especialidades, regioes: m.regioes, prioridadeMax: m.prioridadeMax };
    },
  }),
  definir({
    nome: 'resumo_da_fila',
    titulo: 'Resumo da fila (indicadores)',
    descricao:
      'Indicadores agregados da fila aberta: total, cirurgias, sem classificação, espera média (dias), custo estimado, ' +
      'por procedimento, tipo, situação, região, CIDs mais frequentes e série de 12 meses. Sem dados de pacientes.',
    contemDadoPessoal: false,
    permissoes: ['painel.ver'],
    entrada: z.object({
      especialidadeId: id.optional(),
      tipo: z.enum(['CIRURGIA', 'CONSULTA', 'EXAME', 'OUTRO']).optional(),
      regiaoId: id.optional(),
      dias: z.coerce.number().int().min(1).max(3650).optional().describe('só guias que entraram nos últimos N dias'),
    }),
    executar: (api, a) => api.consultar('dashboard', a),
  }),
  definir({
    nome: 'status_do_leitor_ia',
    titulo: 'Status do leitor de guias por IA',
    descricao: 'Se o extrator (Gemma na DGX) está online, o modelo e quantas guias aguardam leitura e revisão.',
    contemDadoPessoal: false,
    permissoes: ['guia.cadastrar'],
    entrada: z.object({}),
    executar: (api) => api.consultar('extrator/status'),
  }),
  definir({
    nome: 'listar_fila',
    titulo: 'Listar guias da fila',
    descricao:
      'Guias com posição na fila do procedimento (prioridade primeiro, depois data de entrada) e nome do paciente ' +
      '(sem CPF/CNS/telefone). Cada consulta fica auditada (LGPD).',
    contemDadoPessoal: true,
    permissoes: ['fila.ver', 'paciente.ver'],
    entrada: z.object({
      busca: texto().optional().describe('nome do paciente ou número da guia'),
      procedimentoId: id.optional(),
      status: texto(200).optional().describe('ABERTOS (padrão) ou lista: AGUARDANDO_ANALISE,AGUARDANDO_VAGA,AGENDADO,ENCERRADO,DEVOLVIDO,INDEFERIDO'),
      prioridade: z.union([z.literal('sem'), z.coerce.number().int().min(1).max(4)]).optional(),
      unidadeId: id.optional(),
      pagina: z.coerce.number().int().min(1).max(1000).default(1),
      tamanho: z.coerce.number().int().min(1).max(50).default(20),
    }),
    executar: async (api, a) => {
      const r = await api.consultar<{ total: number; page: number; size: number; items: Record<string, unknown>[] }>('guias', {
        q: a.busca, procedimentoId: a.procedimentoId, status: a.status ?? 'ABERTOS', prioridade: a.prioridade,
        unidadeId: a.unidadeId, page: a.pagina, size: a.tamanho,
      });
      return { total: r.total, pagina: r.page, tamanho: r.size, guias: r.items.map(guiaParaAgente) };
    },
  }),
  definir({
    nome: 'detalhe_da_guia',
    titulo: 'Detalhe de uma guia',
    descricao: 'Situação, posição, CID, regulador e histórico de uma guia (id vindo de listar_fila). Sem documentos nem imagem. Acesso auditado.',
    contemDadoPessoal: true,
    permissoes: ['paciente.ver', 'guia.regular'],
    entrada: z.object({ id: z.string().uuid() }),
    executar: async (api, a) => detalheParaAgente(await api.consultar<Record<string, unknown>>(`guias/${a.id}`)),
  }),
];

export class ErroDeFerramenta extends Error {}

/** Escolhe as ferramentas do usuário e executa uma chamada, sempre auditada no backend. */
export class CatalogoDeFerramentas {
  constructor(
    readonly perfil: PerfilDoMcp,
    private readonly todas: readonly Ferramenta[] = FERRAMENTAS,
  ) {}

  disponiveis(s: Sessao): Ferramenta[] {
    return this.todas.filter((f) => ferramentaDisponivel(f, this.perfil, s.permissoes));
  }

  /**
   * Executa e registra o uso. Se a auditoria falhar, o resultado NÃO é entregue ao agente (LGPD: sem trilha, sem dado).
   */
  async chamar(api: ApiDoSistema, s: Sessao, nome: string, args: unknown, cliente: string | null): Promise<unknown> {
    const f = this.disponiveis(s).find((x) => x.nome === nome);
    if (!f) throw new ErroDeFerramenta(`Ferramenta indisponível: ${nome}`);
    const p = f.entrada.safeParse(args ?? {});
    if (!p.success) {
      const i = p.error.issues[0];
      throw new ErroDeFerramenta(`${i.path.join('.') || 'argumentos'}: ${i.message}`);
    }
    let resultado: unknown;
    let erro: unknown;
    try {
      resultado = await f.executar(api, p.data);
    } catch (e) {
      erro = e;
    }
    await api.registrarUso({
      ferramenta: f.nome,
      argumentos: argumentosParaAuditoria(args),
      perfil: this.perfil,
      dadosPessoais: f.contemDadoPessoal,
      sucesso: erro === undefined,
      cliente,
    });
    if (erro !== undefined) throw erro instanceof ErroDaApi ? new ErroDeFerramenta(erro.message) : erro;
    return resultado;
  }
}
