import { ErroValidacao } from '../../../shared/domain/erros';
import { Cnpj } from '../../../shared/domain/valores/documentos';
import { inteiro, textoOuNulo } from '../../../shared/domain/valores/texto';

/** Escala de prioridade (1 = maior risco) informada ao front em /meta. */
export { PRIORIDADE_MAX } from '../../../shared/domain/situacao-da-guia';

export const TIPOS_DE_UNIDADE = ['UBS', 'UPA', 'HOSPITAL', 'PSF'] as const;
export type TipoDeUnidade = (typeof TIPOS_DE_UNIDADE)[number];
export const ehTipoDeUnidade = (v: unknown): v is TipoDeUnidade => TIPOS_DE_UNIDADE.includes(v as TipoDeUnidade);

/** Todo cadastro tem nome; aparado. */
export function nomeObrigatorio(v: unknown): string {
  const nome = textoOuNulo(v);
  if (!nome) throw new ErroValidacao('Nome obrigatório');
  return nome;
}

export interface DadosDeUnidade {
  nome: string;
  tipo: TipoDeUnidade;
  regiaoId: number | null;
}

export function dadosDeUnidade(b: Record<string, unknown>): DadosDeUnidade {
  const nome = nomeObrigatorio(b.nome);
  if (!ehTipoDeUnidade(b.tipo)) throw new ErroValidacao('Tipo inválido');
  return { nome, tipo: b.tipo, regiaoId: inteiro(b.regiaoId) ?? null };
}

export interface DadosDeRegiao {
  nome: string;
}

export const dadosDeRegiao = (b: Record<string, unknown>): DadosDeRegiao => ({ nome: nomeObrigatorio(b.nome) });

export interface DadosDePrestador {
  nome: string;
  razaoSocial: string | null;
  cnpj: string | null;
  servicos: string | null;
}

export function dadosDePrestador(b: Record<string, unknown>): DadosDePrestador {
  const nome = nomeObrigatorio(b.nome);
  const cnpj = Cnpj.criarOpcional(b.cnpj)?.valor ?? null;
  return { nome, razaoSocial: textoOuNulo(b.razaoSocial), cnpj, servicos: textoOuNulo(b.servicos) };
}

export interface DadosDeEspecialidade {
  nome: string;
}

export const dadosDeEspecialidade = (b: Record<string, unknown>): DadosDeEspecialidade => ({ nome: nomeObrigatorio(b.nome) });

/** Cadastros excluíveis por `DELETE /<recurso>/:id` e o nome da entidade usado em mensagens e auditoria. */
export const RECURSOS_DE_CADASTRO = {
  unidades: 'unidade',
  regioes: 'região',
  prestadores: 'prestador',
  especialidades: 'especialidade',
} as const;
export type RecursoDeCadastro = keyof typeof RECURSOS_DE_CADASTRO;
export const ehRecursoDeCadastro = (v: unknown): v is RecursoDeCadastro =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(RECURSOS_DE_CADASTRO, v);

export const mensagemNaoEncontrado = (entidade: string) => `${entidade} não encontrado(a)`;
export const mensagemEmUso = (entidade: string) =>
  `Não é possível excluir: ${entidade} está em uso. Desative ou altere os registros ligados a ele.`;
