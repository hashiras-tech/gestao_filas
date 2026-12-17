import { HttpClient, HttpEvent, HttpInterceptorFn, HttpParams } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, Observable, tap, throwError } from 'rxjs';

export type Tipo = 'CIRURGIA' | 'CONSULTA' | 'EXAME' | 'OUTRO';
export type Status = 'AGUARDANDO_ANALISE' | 'AGUARDANDO_VAGA' | 'AGENDADO' | 'ENCERRADO' | 'DEVOLVIDO' | 'INDEFERIDO';
export type TipoUnidade = 'UBS' | 'PSF' | 'UPA' | 'HOSPITAL';
export type Origem = 'ACERVO' | 'DIGITAL';
export type Instrumento = 'BPA' | 'APAC' | 'AIH';
export type AcaoRegulacao = 'APROVAR' | 'DEVOLVER' | 'INDEFERIR' | 'PRIORIDADE';

export interface Unidade { id: number; nome: string; tipo: TipoUnidade | string; regiaoId: number | null; }
export interface Especialidade { id: number; nome: string; }
export interface Procedimento {
  id: number; nome: string; tipo: Tipo; especialidadeId: number; sigtapCodigo: string | null; valor: number;
  valorManual?: boolean; sigtapSyncEm?: string | null; sigtapStatus?: 'OK' | 'NAO_ENCONTRADO' | null;
}
/** Procedimento como o SIGTAP oficial (web service SOAP) devolve. */
export interface SigtapOficial {
  codigo: string; nome: string; grupo: { codigo: string; nome: string } | null; subgrupo: { codigo: string; nome: string } | null;
  competenciaInicial: string | null; complexidade: string | null; financiamento: string | null; instrumentos: string[];
  valorSH: number; valorSA: number; valorSP: number; valorAmbulatorial: number; valorHospitalar: number; valor: number;
  cids: { codigo: string; nome: string }[];
}
export interface ConferenciaSigtap {
  local: { codigo: string; nome: string; valorAmbulatorial: number; valorHospitalar: number; instrumentos: string[]; competencia: string } | null;
  oficial: SigtapOficial | null; divergencias: string[]; consultadoEm: string;
}
export interface SincronizacaoSigtap {
  em?: string; origem?: string; verificados?: number; totalCatalogo?: number;
  alterados?: { procedimento: string; codigo: string; antes: number; depois: number }[]; naoEncontrados?: string[]; erros?: string[];
}
export interface Regiao { id: number; nome: string; }
export interface Prestador { id: number; nome: string; razaoSocial: string | null; cnpj: string | null; servicos: string | null; }
export interface Meta {
  unidades: Unidade[]; especialidades: Especialidade[]; procedimentos: Procedimento[];
  regioes: Regiao[]; prestadores: Prestador[]; prioridadeMax: number;
}
export interface Usuario {
  id: number; login: string; nome: string; perfil?: string; papel: string; papelId: number; papelNome: string;
  unidadeId: number | null; ativo: boolean; ultimoAcesso: string | null;
}
export interface UsuarioBody { login?: string; nome: string; papelId: number; unidadeId: number | null; senha?: string; ativo: boolean; }

/** Catálogo de permissões (RBAC). Ver docs/api-contrato.md. */
export type Permissao =
  | 'painel.ver' | 'alertas.ver' | 'fila.ver' | 'paciente.ver' | 'guia.cadastrar' | 'guia.anexar' | 'guia.reenviar'
  | 'guia.regular' | 'guia.agendar' | 'relatorio.exportar' | 'financeiro.ver' | 'financeiro.editar' | 'sigtap.ver'
  | 'catalogo.gerenciar' | 'cadastro.gerenciar' | 'parametro.gerenciar' | 'usuario.gerenciar' | 'papel.gerenciar'
  | 'auditoria.ver' | 'escopo.unidade';
/** Permissões que dão acesso a alguma aba de Configurações (rota, menu e abas). */
export const PERMS_CONFIG: Permissao[] = ['cadastro.gerenciar', 'usuario.gerenciar', 'parametro.gerenciar'];
export interface PermissaoInfo { codigo: string; nome: string; grupo: string; descricao: string | null; }
export interface Papel { id: number; codigo: string; nome: string; descricao: string | null; sistema: boolean; permissoes: string[]; usuarios: number; }
export interface PapelBody { nome: string; descricao?: string | null; codigo?: string; permissoes: string[]; }

export type AcaoAuditoria = 'CRIAR' | 'ALTERAR' | 'EXCLUIR' | 'LOGIN' | 'LOGIN_FALHA' | 'VISUALIZAR' | 'EXPORTAR' | 'REGULAR' | 'STATUS' | 'SINCRONIZAR';
export const ACOES_AUDITORIA: AcaoAuditoria[] = ['CRIAR', 'ALTERAR', 'EXCLUIR', 'LOGIN', 'LOGIN_FALHA', 'VISUALIZAR', 'EXPORTAR', 'REGULAR', 'STATUS', 'SINCRONIZAR'];
export const ACAO_AUDITORIA_LABEL: Record<string, string> = {
  CRIAR: 'Criação', ALTERAR: 'Alteração', EXCLUIR: 'Exclusão', LOGIN: 'Login', LOGIN_FALHA: 'Login falhou', VISUALIZAR: 'Visualização',
  EXPORTAR: 'Exportação', REGULAR: 'Regulação', STATUS: 'Mudança de situação', SINCRONIZAR: 'Sincronização',
};
export const ENTIDADES_AUDITORIA: { v: string; nome: string }[] = [
  { v: 'guia', nome: 'Guia' }, { v: 'paciente', nome: 'Paciente' }, { v: 'usuario', nome: 'Usuário' }, { v: 'papel', nome: 'Papel' },
  { v: 'unidade', nome: 'Unidade' }, { v: 'regiao', nome: 'Região' }, { v: 'prestador', nome: 'Prestador' },
  { v: 'especialidade', nome: 'Especialidade' }, { v: 'procedimento', nome: 'Procedimento' }, { v: 'orcamento', nome: 'Orçamento' },
  { v: 'parametro', nome: 'Parâmetro' }, { v: 'sessao', nome: 'Sessão' }, { v: 'guia_link', nome: 'Link da guia' },
];
export interface RegistroAuditoria {
  id: number | string; em: string; usuarioId: number | null; usuarioNome: string | null; acao: string;
  entidade: string | null; entidadeId: string | number | null; resumo: string | null;
  antes: Record<string, unknown> | null; depois: Record<string, unknown> | null; ip: string | null;
}
export interface Parametros {
  alerta_analise_dias: string; alerta_pendencia_dias: string; alerta_regulador_dias: string; corte_acervo: string;
  sessao_inatividade_min?: string; captura_validade_min?: string; anexo_max_mb?: string;
}
export interface Sigtap {
  codigo: string; nome: string; valor: number; valorAmbulatorial: number; valorHospitalar: number;
  instrumentos: string[]; competencia: string; grupo: string; subgrupo: string; noCatalogo: boolean;
}
export interface Cid { codigo: string; nome: string; compativel: boolean; }
export interface Alertas {
  analise: number; pendencias: number; emAnalise: number; devolvidas: number;
  reguladoresInativos: { id: number; nome: string; ultimoAcesso: string | null }[];
  dias: { analise: number; pendencia: number; regulador: number };
}

export interface Dashboard {
  total: number; cirurgias: number; semClassificacao: number; esperaMedia: number; custo: number;
  porProcedimento: { id: number | null; nome: string; qtd: number; pct: number }[];
  serie: { mes: string; entradas: number; saidas: number }[];
  porTipo: { tipo: Tipo; qtd: number; pct: number }[];
  porStatus: { status: Status; qtd: number }[];
  porRegiao: { regiao: string; qtd: number }[];
  topCid: { codigo: string; nome: string; qtd: number }[];
}

export interface GuiaResumo {
  id: string; numero: string; pacienteId: string; pacienteNome: string; cpf: string | null; nascimento: string;
  procedimento: string; tipo: Tipo; sigtapCodigo: string | null; unidade: string; regiao: string | null; prestador: string | null;
  prioridade: number | null; status: Status; cid: string | null; origem: Origem; regulador: string | null; duplicada: boolean;
  dataEntrada: string; dias: number; diasSituacao: number; posicao: number | null; totalFila: number | null; caixa: string | null;
}

export interface Paciente {
  id: string; nome: string; cpf: string | null; cns: string | null; nascimento: string; telefone: string | null; nomeMae: string | null;
}

export interface Historico {
  tipo: 'STATUS' | 'PRIORIDADE'; status: Status | null; prioridade: number | null; data: string; usuario: string;
  observacao: string | null; justificativa: string | null;
}
export interface Link { id: number | string; url: string; descricao: string | null; criadoEm: string; }

export interface Anexo {
  id: number | string; anexoId: number | string; descricao: string | null; origem: 'UPLOAD' | 'CELULAR' | string; usuario: string | null;
  criadoEm: string; mime: string; tamanho: number; nome: string | null; url: string;
}
/** Um campo lido pela IA, já normalizado e validado pelo backend (ver docs/ia-contrato.md). */
export interface CampoSugerido {
  valor: string | null; confianca: number | null; valido: boolean; motivo?: string | null;
  /** id no cadastro (unidadeSolicitante, procedimento, codigoSigtap) */ id?: number | string | null;
  /** nome oficial (cid) */ nome?: string | null;
}
export type ChaveSugestao = 'pacienteNome' | 'cpf' | 'cns' | 'nascimento' | 'nomeMae' | 'telefone' | 'unidadeSolicitante' | 'procedimento'
  | 'codigoSigtap' | 'cid' | 'dataSolicitacao' | 'medico' | 'crm' | 'observacoes';
export type SugestaoIa = Partial<Record<ChaveSugestao, CampoSugerido>> & { pacienteExistente?: { id: string; nome: string } | null };
export interface LeituraIa {
  id: number | string; status: 'PENDENTE' | 'ENVIADA' | 'CONCLUIDA' | 'ERRO'; erro: string | null; modelo: string | null; sugestao: SugestaoIa | null;
}
export interface ArquivoCaptura {
  anexoId: number | string; mime: string; tamanho: number; nome: string | null; criadoEm: string; url: string; leituraIa?: LeituraIa | null;
}
export interface CapturaNova { id: string; token: string; caminho: string; expiraEm: string; maxArquivos: number; }
export interface Captura {
  id: string; guiaId: string | null; expiraEm: string; encerradaEm: string | null; ativa: boolean; maxArquivos: number; arquivos: ArquivoCaptura[];
}
export interface CapturaPublica {
  ativa: boolean; expiraEm: string; enviadoPor: string; guiaNumero: string | null; recebidos: number; restantes: number; maxMb: number;
}

export interface GuiaDetalhe extends GuiaResumo {
  medico: string | null; dataSolicitacao: string; anexoUrl: string | null; duplicadaDe: string | null; especialidade: string;
  cidNome: string | null; reguladoEm: string | null; prestadorId: number | null; historico: Historico[]; links: Link[];
  anexos?: Anexo[];
}

export interface Page<T> { items: T[]; total: number; page: number; size: number; }

/**
 * Escala de prioridade (1 = maior risco). Ainda será definida pela regulação:
 * altere só aqui (rótulo curto, rótulo longo e classe de cor `p1..p4`).
 */
export const PRIORIDADES = [
  { v: 1, curto: 'Vermelho', nome: 'Vermelho — emergência' },
  { v: 2, curto: 'Amarelo', nome: 'Amarelo — urgência' },
  { v: 3, curto: 'Verde', nome: 'Verde — prioridade não urgente' },
  { v: 4, curto: 'Azul', nome: 'Azul — eletivo' },
];
export const SEM_CLASSIFICACAO = 'Sem classificação';
export function prioLabel(p: number | null | undefined, longo = false): string {
  const x = PRIORIDADES.find((i) => i.v === p);
  return x ? (longo ? x.nome : x.curto) : SEM_CLASSIFICACAO;
}
export function prioClasse(p: number | null | undefined): string { return p ? `p${p}` : 'p0'; }

export const STATUS: Status[] = ['AGUARDANDO_ANALISE', 'AGUARDANDO_VAGA', 'AGENDADO', 'ENCERRADO', 'DEVOLVIDO', 'INDEFERIDO'];
export const STATUS_ABERTOS: Status[] = ['AGUARDANDO_ANALISE', 'AGUARDANDO_VAGA', 'DEVOLVIDO'];
/** Leitura de guia por IA (extrator na DGX) aguardando revisão humana. */
export type StatusRascunho = 'PENDENTE' | 'PROCESSANDO' | 'EXTRAIDO' | 'FALHA' | 'CONFIRMADO' | 'DESCARTADO';
export const RASCUNHO_LABEL: Record<StatusRascunho, string> = {
  PENDENTE: 'Na fila de leitura', PROCESSANDO: 'Lendo com IA', EXTRAIDO: 'Pronta para revisão', FALHA: 'Não lida: digitar',
  CONFIRMADO: 'Cadastrada', DESCARTADO: 'Descartada',
};
export type CampoIa = 'cpf' | 'cns' | 'nome' | 'nascimento' | 'telefone' | 'nomeMae' | 'unidadeId' | 'especialidadeId'
  | 'procedimentoId' | 'cid' | 'dataSolicitacao' | 'medico';
export interface Rascunho {
  id: string; loteId: string | null; nomeArquivo: string | null; caixa: string | null; status: StatusRascunho; tentativas: number;
  erro: string | null; modelo: string | null; criadoEm: string; processadoEm: string | null; guiaId: string | null;
  guiaNumero: string | null; criadoPor: string | null; pacienteNome: string | null;
}
export interface RascunhoDetalhe extends Rascunho {
  dados: {
    campos: Partial<Record<CampoIa, { valor: string; confianca: number; lido?: string }>>;
    avisos: string[]; tipoDocumento: string | null; paginas: number; usouReserva: boolean;
    procedimentoSigtap?: { codigo: string; nome: string; confianca: number; noCatalogo: boolean };
  } | null;
  anexoUrl: string; mime: string; naFrente: number;
}
export interface StatusExtrator { online: boolean; vistoEm: string | null; modelo: string | null; pendentes: number; lendo: number; aRevisar: number; }

export const STATUS_LABEL: Record<Status, string> = {
  AGUARDANDO_ANALISE: 'Aguardando análise', AGUARDANDO_VAGA: 'Aguardando vaga', AGENDADO: 'Agendado',
  ENCERRADO: 'Encerrado', DEVOLVIDO: 'Devolvido', INDEFERIDO: 'Indeferido',
};
export const TIPO_LABEL: Record<Tipo, string> = { CIRURGIA: 'Cirurgias', CONSULTA: 'Consultas', EXAME: 'Exames', OUTRO: 'Outros' };
export const TIPOS_UNIDADE: TipoUnidade[] = ['UBS', 'PSF', 'UPA', 'HOSPITAL'];
export const INSTRUMENTOS: Instrumento[] = ['BPA', 'APAC', 'AIH'];
export const ORIGEM_LABEL: Record<Origem, string> = { ACERVO: 'Acervo (papel)', DIGITAL: 'Digital' };

/** Transições manuais de status (PATCH /guias/:id/status), por permissão. Regulação fica em /regulacao. */
const TRANSICOES: { de: Status; para: Status; perm: Permissao; rotulo: string }[] = [
  { de: 'DEVOLVIDO', para: 'AGUARDANDO_ANALISE', perm: 'guia.reenviar', rotulo: 'Reenviar para análise' },
  { de: 'AGUARDANDO_VAGA', para: 'AGENDADO', perm: 'guia.agendar', rotulo: 'Marcar como agendado' },
  { de: 'AGENDADO', para: 'AGUARDANDO_VAGA', perm: 'guia.agendar', rotulo: 'Voltar para aguardando vaga (remarcar)' },
  { de: 'AGENDADO', para: 'ENCERRADO', perm: 'guia.agendar', rotulo: 'Encerrar (atendido)' },
];
export function transicoes(de: Status, pode: (p: Permissao) => boolean) {
  return TRANSICOES.filter((t) => t.de === de && pode(t.perm));
}

export function params(obj: Record<string, unknown>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(obj)) if (v !== null && v !== undefined && v !== '') p = p.set(k, String(v));
  return p;
}

/** Mensagem de erro da API (`{ statusCode, message }`); message pode vir como lista. */
export function erroApi(e: unknown, padrao = 'Não foi possível concluir a operação.'): string {
  const m = (e as { error?: { message?: unknown } })?.error?.message;
  if (Array.isArray(m)) return m.join(' ');
  return typeof m === 'string' && m ? m : padrao;
}

export interface UsuarioLogado {
  inatividadeMin?: number;
  nome: string; papel: string; papelNome: string; perfil?: string; permissoes: string[]; unidadeId: number | null;
}

function lerUsuario(): UsuarioLogado | null {
  try {
    const u = JSON.parse(localStorage.getItem('user') ?? 'null');
    return u ? { ...u, permissoes: Array.isArray(u.permissoes) ? u.permissoes : [] } : null;
  } catch { return null; }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  user = signal<UsuarioLogado | null>(lerUsuario());
  private perms = computed(() => new Set(this.user()?.permissoes ?? []));
  get token() { return localStorage.getItem('token'); }
  /** O usuário logado tem a permissão? Reativo (lê o signal `user`). */
  pode(perm: Permissao) { return this.perms().has(perm); }
  /** Tem pelo menos uma das permissões? */
  podeAlgum(...perms: Permissao[]) { const s = this.perms(); return perms.some((p) => s.has(p)); }

  private guardar(u: UsuarioLogado) {
    const user = { ...u, permissoes: Array.isArray(u.permissoes) ? u.permissoes : [] };
    localStorage.setItem('user', JSON.stringify(user));
    this.user.set(user);
  }
  login(login: string, senha: string) {
    return this.http.post<{ token: string; user: UsuarioLogado }>('/api/auth/login', { login, senha }).pipe(
      tap((r) => {
        localStorage.setItem('token', r.token);
        this.guardar(r.user);
      }),
    );
  }
  /** Atualiza papel e permissões pelo servidor (GET /auth/eu). Um 401 cai no logout do interceptor. */
  atualizar() {
    if (!this.token) return;
    this.http.get<UsuarioLogado>('/api/auth/eu').subscribe({ next: (u) => this.guardar(u), error: () => { /* 401: interceptor */ } });
  }
  /** Encerra a sessão no servidor (best effort) e depois limpa a sessão local. */
  sair(): Promise<void> {
    const t = this.token;
    return new Promise((ok) => {
      if (!t) { this.logout(); ok(); return; }
      this.http.post('/api/auth/logout', {}).subscribe({
        next: () => { this.logout(); ok(); },
        error: () => { this.logout(); ok(); },
      });
    });
  }
  logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    this.user.set(null);
  }
}

/** Último contato bem-sucedido com o servidor (renova a sessão lá). Usado pelo keep-alive. */
export const sessaoInfo = { ultimoContato: Date.now() };

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  // Rotas públicas da captura pelo celular (`/api/captura/...`, sem "s"): sem token e sem redirecionar.
  if (/\/api\/captura\//.test(req.url)) return next(req);
  const t = auth.token;
  const r = t ? req.clone({ setHeaders: { Authorization: `Bearer ${t}` } }) : req;
  return next(r).pipe(
    tap({ next: (ev) => { if (t && (ev as { type?: number }).type === 4) sessaoInfo.ultimoContato = Date.now(); } }),
    catchError((e) => {
      if (e.status === 401 && !req.url.endsWith('/login') && !req.url.endsWith('/auth/logout')) {
        const inativo = erroApi(e, '') === 'Sessão expirada por inatividade';
        auth.logout();
        router.navigate(['/login'], { queryParams: { motivo: inativo ? 'inatividade' : 'sessao' } });
      }
      return throwError(() => e);
    }),
  );
};

export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.token ? true : inject(Router).parseUrl('/login');
};

/** Guard de permissão (basta uma): `canActivate: [permGuard('cadastro.gerenciar', 'usuario.gerenciar')]`. */
export function permGuard(...perms: Permissao[]): CanActivateFn {
  return () => (inject(AuthService).podeAlgum(...perms) ? true : inject(Router).parseUrl('/dashboard'));
}

@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);

  meta(): Observable<Meta> { return this.http.get<Meta>('/api/meta'); }
  dashboard(f: Record<string, unknown>) { return this.http.get<Dashboard>('/api/dashboard', { params: params(f) }); }
  alertas() { return this.http.get<Alertas>('/api/alertas'); }

  buscarPacientes(q: string) { return this.http.get<GuiaResumo[]>('/api/pacientes/search', { params: params({ q }) }); }
  paciente(id: string) { return this.http.get<{ paciente: Paciente; guias: GuiaResumo[] }>(`/api/pacientes/${id}`); }
  pacientePorDoc(doc: string) { return this.http.get<Paciente | null>('/api/pacientes/by-doc', { params: params({ doc }) }); }

  guia(id: string) { return this.http.get<GuiaDetalhe>(`/api/guias/${id}`); }
  criarGuia(fd: FormData) { return this.http.post<{ id: string; duplicada: boolean; dataEntrada: string }>('/api/guias', fd); }
  enviarRascunho(arquivo: File, extra: { loteId?: string; caixa?: string } = {}) {
    const fd = new FormData();
    fd.append('arquivo', arquivo);
    if (extra.loteId) fd.append('loteId', extra.loteId);
    if (extra.caixa) fd.append('caixa', extra.caixa);
    return this.http.post<{ id: string; loteId: string | null; status: StatusRascunho }>('/api/rascunhos', fd);
  }
  rascunhos(f: { loteId?: string; status?: string } = {}) { return this.http.get<Rascunho[]>('/api/rascunhos', { params: params(f) }); }
  rascunho(id: string) { return this.http.get<RascunhoDetalhe>(`/api/rascunhos/${id}`); }
  confirmarRascunho(id: string, body: Record<string, unknown>) {
    return this.http.post<{ id: string; duplicada: boolean; dataEntrada: string }>(`/api/rascunhos/${id}/confirmar`, body);
  }
  descartarRascunho(id: string, motivo = '') { return this.http.post<{ ok: boolean }>(`/api/rascunhos/${id}/descartar`, { motivo }); }
  reprocessarRascunho(id: string) { return this.http.post<{ ok: boolean }>(`/api/rascunhos/${id}/reprocessar`, {}); }
  statusExtrator() { return this.http.get<StatusExtrator>('/api/extrator/status'); }
  mudarStatus(id: string, status: Status, observacao: string) {
    return this.http.patch<{ ok: boolean }>(`/api/guias/${id}/status`, { status, observacao });
  }
  regular(id: string, body: { acao: AcaoRegulacao; prioridade?: number | null; justificativa?: string }) {
    return this.http.post<{ ok: boolean; status: Status; prioridade: number | null }>(`/api/guias/${id}/regulacao`, body);
  }
  addLink(id: string, body: { url: string; descricao?: string }) { return this.http.post<Link>(`/api/guias/${id}/links`, body); }
  removerLink(id: string, linkId: number | string) { return this.http.delete<{ ok: boolean }>(`/api/guias/${id}/links/${linkId}`); }
  guias(f: Record<string, unknown>) { return this.http.get<Page<GuiaResumo>>('/api/guias', { params: params(f) }); }
  exportar(f: Record<string, unknown>) {
    return this.http.get('/api/guias/export', { params: params(f), responseType: 'blob' });
  }

  cid(q: string, procedimentoId?: string | number) { return this.http.get<Cid[]>('/api/cid', { params: params({ q, procedimentoId }) }); }
  sigtap(f: { q?: string; grupo?: string; instrumento?: string }) { return this.http.get<Sigtap[]>('/api/sigtap', { params: params(f) }); }
  sigtapGrupos() { return this.http.get<{ codigo: string; nome: string }[]>('/api/sigtap/grupos'); }
  sigtapOficial(codigo: string) { return this.http.get<ConferenciaSigtap>(`/api/sigtap/${codigo}/oficial`); }
  sigtapSincronizacao() { return this.http.get<SincronizacaoSigtap>('/api/sigtap/sincronizacao'); }
  sigtapSincronizar() { return this.http.post<SincronizacaoSigtap>('/api/sigtap/sincronizar', {}); }
  criarProcedimento(body: { sigtapCodigo: string; especialidadeId: number; tipo?: Tipo; nome?: string }) {
    return this.http.post<Procedimento>('/api/procedimentos', body);
  }
  atualizarProcedimento(id: number, body: Partial<Pick<Procedimento, 'nome' | 'especialidadeId' | 'tipo' | 'valor' | 'valorManual'>>) {
    return this.http.patch<Procedimento>(`/api/procedimentos/${id}`, body);
  }

  financeiro() { return this.http.get<{ orcamento: Orcamento; linhas: LinhaFin[] }>('/api/financeiro'); }
  salvarOrcamento(o: Orcamento) { return this.http.put('/api/financeiro', o); }

  criarUnidade(body: { nome: string; tipo: string; regiaoId?: number | null }) { return this.http.post<Unidade>('/api/unidades', body); }
  atualizarUnidade(id: number, body: { nome: string; tipo: string; regiaoId?: number | null }) { return this.http.put<Unidade>(`/api/unidades/${id}`, body); }
  criarRegiao(body: { nome: string }) { return this.http.post<Regiao>('/api/regioes', body); }
  atualizarRegiao(id: number, body: { nome: string }) { return this.http.put<Regiao>(`/api/regioes/${id}`, body); }
  criarPrestador(body: Omit<Prestador, 'id'>) { return this.http.post<Prestador>('/api/prestadores', body); }
  atualizarPrestador(id: number, body: Omit<Prestador, 'id'>) { return this.http.put<Prestador>(`/api/prestadores/${id}`, body); }
  criarEspecialidade(body: { nome: string }) { return this.http.post<Especialidade>('/api/especialidades', body); }
  atualizarEspecialidade(id: number, body: { nome: string }) { return this.http.put<Especialidade>(`/api/especialidades/${id}`, body); }
  excluirCadastro(tipo: 'unidades' | 'regioes' | 'prestadores' | 'especialidades', id: number) {
    return this.http.delete<{ ok: boolean }>(`/api/${tipo}/${id}`);
  }
  usuarios() { return this.http.get<Usuario[]>('/api/usuarios'); }
  criarUsuario(body: UsuarioBody) { return this.http.post<Usuario>('/api/usuarios', body); }
  atualizarUsuario(id: number, body: UsuarioBody) { return this.http.put<Usuario>(`/api/usuarios/${id}`, body); }

  permissoes() { return this.http.get<PermissaoInfo[]>('/api/permissoes'); }
  papeis() { return this.http.get<Papel[]>('/api/papeis'); }
  criarPapel(body: PapelBody) { return this.http.post<Papel>('/api/papeis', body); }
  atualizarPapel(id: number, body: PapelBody) { return this.http.put<Papel>(`/api/papeis/${id}`, body); }
  excluirPapel(id: number) { return this.http.delete<{ ok: boolean }>(`/api/papeis/${id}`); }
  auditoria(f: Record<string, unknown>) { return this.http.get<Page<RegistroAuditoria>>('/api/auditoria', { params: params(f) }); }
  parametros() { return this.http.get<Parametros>('/api/parametros'); }
  salvarParametros(p: Parametros) { return this.http.put<Parametros>('/api/parametros', p); }

  // ---- Imagens da guia e captura pelo celular ----
  enviarAnexo(guiaId: string, arquivo: File, descricao?: string): Observable<HttpEvent<{ id: string; anexoId: string }>> {
    const fd = new FormData();
    fd.append('arquivo', arquivo, arquivo.name);
    if (descricao) fd.append('descricao', descricao);
    return this.http.post<{ id: string; anexoId: string }>(`/api/guias/${guiaId}/anexos`, fd, { reportProgress: true, observe: 'events' });
  }
  removerAnexo(guiaId: string, anexoId: number | string) { return this.http.delete<{ ok: boolean }>(`/api/guias/${guiaId}/anexos/${anexoId}`); }
  criarCaptura(guiaId?: string) { return this.http.post<CapturaNova>('/api/capturas', guiaId ? { guiaId } : {}); }
  captura(id: string) { return this.http.get<Captura>(`/api/capturas/${id}`); }
  /** Pede (de novo) a leitura de um anexo pela IA local. */
  pedirLeitura(anexoId: number | string) { return this.http.post<LeituraIa>('/api/leituras', { anexoId }); }
  encerrarCaptura(id: string) { return this.http.delete<{ ok: boolean }>(`/api/capturas/${id}`); }
  capturaPublica(token: string) { return this.http.get<CapturaPublica>(`/api/captura/${encodeURIComponent(token)}`); }
  enviarCapturaPublica(token: string, arquivo: File): Observable<HttpEvent<{ ok: boolean; recebidos: number; restantes: number }>> {
    const fd = new FormData();
    fd.append('arquivo', arquivo, arquivo.name);
    return this.http.post<{ ok: boolean; recebidos: number; restantes: number }>(`/api/captura/${encodeURIComponent(token)}/arquivo`, fd,
      { reportProgress: true, observe: 'events' });
  }
}

export interface Orcamento { tetoMac: number; atencaoEspecializada: number; faec: number; comprometido: number; }
export interface LinhaFin { procedimentoId: number; procedimento: string; sigtapCodigo: string | null; pacientes: number; valor: number; demanda: number; }

export function baixar(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = nome; a.click();
  URL.revokeObjectURL(url);
}

/** "H259" → "H25.9"; já formatado ou curto fica como está. */
export function cid(c: string | null | undefined): string {
  if (!c) return '—';
  const s = c.replace('.', '').toUpperCase();
  return s.length > 3 ? `${s.slice(0, 3)}.${s.slice(3)}` : s;
}

/** Data de hoje (AAAA-MM-DD) no fuso do navegador. `toISOString` usa UTC e, no Brasil, vira o dia às 21h. */
export function hojeLocal(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function mb(bytes: number): string {
  return ((bytes || 0) / (1024 * 1024)).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' MB';
}

export const fmt = {
  int: (n: number) => n.toLocaleString('pt-BR'),
  pct: (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%',
  brl: (n: number) => (n ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
  data: (s: string | null) => (s ? new Date(s.length === 10 ? s + 'T12:00:00' : s).toLocaleDateString('pt-BR') : '—'),
  dataHora: (s: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—'),
  cpf: (c: string | null | undefined) => (c && c.length === 11 ? `${c.slice(0, 3)}.***.***-${c.slice(9)}` : c || '—'),
  cid,
  sigtap: (c: string | null) => (c && c.length === 10 ? `${c.slice(0, 2)}.${c.slice(2, 4)}.${c.slice(4, 6)}.${c.slice(6, 9)}-${c.slice(9)}` : c ?? '—'),
};
