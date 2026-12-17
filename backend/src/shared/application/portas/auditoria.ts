import { Ator } from '../../domain/usuario-autenticado';

export type AcaoAuditada =
  | 'LOGIN' | 'LOGIN_FALHA' | 'LOGOUT' | 'CRIAR' | 'ALTERAR' | 'EXCLUIR' | 'VISUALIZAR' | 'EXPORTAR'
  | 'REGULAR' | 'STATUS' | 'SINCRONIZAR' | 'MCP';

export interface RegistroDeAuditoria {
  ator: Ator | null;
  acao: AcaoAuditada;
  entidade: string;
  entidadeId: string | number | null;
  resumo: string;
  antes?: unknown;
  depois?: unknown;
}

/** Trilha de auditoria (LGPD): só inserção. O adaptador remove campos sensíveis antes de gravar. */
export abstract class Auditoria {
  abstract registrar(r: RegistroDeAuditoria): Promise<void>;
}

/** Campos que nunca vão para a auditoria. */
export const CAMPOS_SENSIVEIS = ['senha', 'senha_hash', 'senhaHash', 'dados'] as const;

export function semCamposSensiveis(o: unknown): unknown {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return o ?? null;
  const c: Record<string, unknown> = { ...(o as Record<string, unknown>) };
  for (const k of CAMPOS_SENSIVEIS) delete c[k];
  return c;
}
