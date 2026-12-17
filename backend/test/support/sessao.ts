import { EmissorDeToken } from '../../src/shared/application/portas/sessao';
import { RepositorioDeSessoes } from '../../src/modules/identidade/application/portas/sessoes.repositorio';
import { expiraEm } from '../../src/modules/identidade/domain/sessao';
import { AmbienteDeTeste } from './app-de-teste';

/**
 * Token de sessão sem passar pelo login (o JWT agora exige `sid` de uma sessão aberta no servidor).
 * Abre a sessão no instante do relógio fixo. Dentro de `isolado` a sessão some com a transação, e o servidor HTTP
 * não a enxerga: para testes HTTP chame fora de `isolado` (ou faça login por POST /api/auth/login).
 */
export async function tokenComSessao(amb: AmbienteDeTeste, usuarioId: number): Promise<{ token: string; sid: string }> {
  const agora = amb.relogio.agora();
  const sid = await amb.get(RepositorioDeSessoes).abrir({ usuarioId, agora, expiraEm: expiraEm(agora), ip: null, agente: null });
  return { token: await amb.get(EmissorDeToken).emitir({ usuarioId, sessaoId: sid }), sid };
}

/** Corpo do JWT (sem conferir a assinatura): para ver o que o token carrega. */
export const payloadDoJwt = (token: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as Record<string, unknown>;
