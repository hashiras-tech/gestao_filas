import { DadosUsuarioAutenticado } from '../../../../shared/domain/usuario-autenticado';
import { EstadoDaSessao, MotivoDeEncerramento } from '../../domain/sessao';

export interface NovaSessao {
  usuarioId: number;
  /** Instante do Relogio: vira `criada_em` e `ultimo_uso`. */
  agora: Date;
  expiraEm: Date;
  ip: string | null;
  agente: string | null;
}

export interface SessaoGravada extends EstadoDaSessao {
  id: string;
  usuarioId: number;
  /** Nome do dono, para a auditoria da queda por inatividade (o usuário pode já estar desativado). */
  usuarioNome: string;
}

/** Sessões no servidor (tabela `sessao`). Os tempos vêm sempre de quem chama (Relogio), nunca do `now()` do banco. */
export abstract class RepositorioDeSessoes {
  /** Grava a sessão e devolve o `sid`. */
  abstract abrir(s: NovaSessao): Promise<string>;
  /** Sessão do usuário (null se não existir ou for de outro usuário). */
  abstract buscar(sessaoId: string, usuarioId: number): Promise<SessaoGravada | null>;
  /** Regrava `ultimo_uso` (só sessão aberta). */
  abstract renovar(sessaoId: string, agora: Date): Promise<void>;
  /** Encerra se ainda aberta. true se foi esta chamada que encerrou (evita auditar duas vezes em requisições simultâneas). */
  abstract encerrar(sessaoId: string, motivo: MotivoDeEncerramento, agora: Date): Promise<boolean>;
  /** Encerra todas as sessões abertas do usuário. Devolve quantas. */
  abstract encerrarDoUsuario(usuarioId: number, motivo: MotivoDeEncerramento, agora: Date): Promise<number>;
}

/** Papel e permissões do usuário, relidos do banco a cada requisição (desativar ou trocar o papel vale na hora). */
export abstract class LeitorDeUsuarioAutenticado {
  /** null se o usuário não existir ou estiver inativo. */
  abstract ativo(usuarioId: number): Promise<Omit<DadosUsuarioAutenticado, 'ip' | 'sid' | 'inatividadeMin'> | null>;
}
