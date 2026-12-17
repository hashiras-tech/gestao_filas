/**
 * Perfil do servidor MCP:
 * - SEM_PII: só ferramentas sem dado pessoal (SIGTAP, CID, agregados, status). Seguro para clientes ligados a modelos em nuvem.
 * - COMPLETO: inclui ferramentas com dados de pacientes. Só para modelos locais (ex.: Gemma na DGX).
 */
export const PERFIS_DO_MCP = ['SEM_PII', 'COMPLETO'] as const;
export type PerfilDoMcp = (typeof PERFIS_DO_MCP)[number];

export interface RegraDaFerramenta {
  nome: string;
  /** Devolve dado pessoal de paciente? */
  contemDadoPessoal: boolean;
  /** Basta uma. Vazio = só autenticação. (O backend confere de novo: aqui é para não oferecer o que vai falhar.) */
  permissoes: readonly string[];
}

/** Permissão do sistema que libera o uso de agentes (migration 011 do backend). */
export const PERMISSAO_MCP = 'mcp.usar';

export function ferramentaDisponivel(regra: RegraDaFerramenta, perfil: PerfilDoMcp, permissoes: readonly string[]): boolean {
  if (regra.contemDadoPessoal && perfil !== 'COMPLETO') return false;
  return regra.permissoes.length === 0 || regra.permissoes.some((p) => permissoes.includes(p));
}

/** Para a auditoria vão só os NOMES dos argumentos: o valor pode ser CPF ou nome de paciente. */
export const argumentosParaAuditoria = (args: unknown): string[] =>
  args && typeof args === 'object' && !Array.isArray(args) ? Object.keys(args).sort() : [];
