import { FiltroDeAuditoria } from '../../domain/filtro-de-auditoria';

/** Registro da trilha como a API devolve. */
export interface RegistroConsultado {
  id: number;
  em: Date;
  usuarioId: number | null;
  usuarioNome: string | null;
  acao: string;
  entidade: string;
  entidadeId: string | null;
  resumo: string | null;
  antes: unknown;
  depois: unknown;
  ip: string | null;
}

/** Leitura da trilha de auditoria (a gravação é a porta transversal `Auditoria`). */
export abstract class ConsultaDeAuditoria {
  /** Página pedida (mais recentes primeiro) e o total de registros que atendem aos filtros. */
  abstract consultar(f: FiltroDeAuditoria): Promise<{ items: RegistroConsultado[]; total: number }>;
}
