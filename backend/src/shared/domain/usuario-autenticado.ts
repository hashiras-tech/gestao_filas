import { ErroSemPermissao } from './erros';
import { Permissao } from './permissoes';

/** Quem praticou a ação (para auditoria e histórico). `id` 0 = rotina do sistema. */
export interface Ator {
  readonly id: number;
  readonly nome: string;
  readonly ip: string | null;
}

export interface DadosUsuarioAutenticado {
  id: number;
  nome: string;
  papel: string;
  papelNome: string;
  permissoes: readonly Permissao[];
  unidadeId: number | null;
  ip?: string | null;
  /** Sessão no servidor (`sid` do JWT). null para token de integração ou usuário montado fora de requisição. */
  sid?: string | null;
  /** Minutos de inatividade que derrubam a sessão (parâmetro `sessao_inatividade_min`), para o front avisar antes. */
  inatividadeMin?: number | null;
}

/**
 * Usuário da requisição. O token só identifica; papel e permissões vêm do banco a cada requisição,
 * então desativar o usuário ou mudar o papel vale na hora.
 */
export class UsuarioAutenticado implements Ator {
  readonly id: number;
  readonly nome: string;
  readonly papel: string;
  readonly papelNome: string;
  readonly unidadeId: number | null;
  readonly ip: string | null;
  readonly sid: string | null;
  readonly inatividadeMin: number | null;
  private readonly permissoes: ReadonlySet<Permissao>;

  constructor(d: DadosUsuarioAutenticado) {
    this.id = d.id;
    this.nome = d.nome;
    this.papel = d.papel;
    this.papelNome = d.papelNome;
    this.unidadeId = d.unidadeId;
    this.ip = d.ip ?? null;
    this.sid = d.sid ?? null;
    this.inatividadeMin = d.inatividadeMin ?? null;
    this.permissoes = new Set(d.permissoes);
  }

  pode(p: Permissao): boolean {
    return this.permissoes.has(p);
  }

  /** Exige ao menos uma das permissões. */
  exigir(...perms: Permissao[]): void {
    if (!perms.some((p) => this.pode(p))) throw new ErroSemPermissao();
  }

  /** Papéis com `escopo.unidade` (ex.: UBS) só enxergam dados da própria unidade. */
  get restritoAUnidade(): boolean {
    return this.pode('escopo.unidade');
  }

  listaDePermissoes(): Permissao[] {
    return [...this.permissoes].sort();
  }

  /** Dados que o front usa para montar menus (o backend confere de novo em cada ação). */
  sessao() {
    return {
      nome: this.nome,
      perfil: this.papel,
      papel: this.papel,
      papelNome: this.papelNome,
      permissoes: this.listaDePermissoes(),
      unidadeId: this.unidadeId,
      inatividadeMin: this.inatividadeMin,
    };
  }
}

export const ROTINA_DO_SISTEMA = (nome: string): Ator => ({ id: 0, nome, ip: null });
